/**
 * Plan du jeu de données de test : déterminisme, marquage, couverture de chaque état réel et
 * alimentation de chaque vue de l'administration. Fonction pure : aucune base contactée.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BookingStatus, ContactRequestStatus, ContentStatus, ReportReason, ReportStatus, TransactionMethod, TransactionStatus, UserStatus,
} from '@prisma/client';
import { NOTIFICATION_TYPES } from '../../src/modules/notifications/notifications.service';
import { ROLE_PRESETS } from '../../src/config/permissions';
import { createAnnouncementSchema, createFaqSchema, createPageSchema } from '../../src/modules/content/content.schemas';
import { SETTINGS_REGISTRY, isSettingKey, scopeSchema } from '../../src/modules/content/settings.registry';
import { PUBLIC_STATS_THRESHOLDS } from '../../src/modules/site/site.controller';
import { CATALOGUE_CHILDREN, CATALOGUE_PARENTS, CATALOGUE_SLUGS } from '../../scripts/test-data/catalogue';
import { PLAN_TABLES, type SeedPlan, TEAM_SIZE, buildPlan, localMidnight, planCounts } from '../../scripts/test-data/plan';
import { assertNoIdentityClash, assertPlanIsSafe } from '../../scripts/test-data/apply';
import { QA_TAG, REUSED_QA_ACCOUNT, isMarkedEmail, isMarkedText } from '../../scripts/test-data/marker';

const ANCHOR = new Date(2026, 11, 26, 0, 0, 0, 0); // minuit local
const REUSED = '0b9d0c2e-1111-4111-8111-111111111111';
const plan = buildPlan({ anchor: ANCHOR, reusedClientId: REUSED });
const DAY = 86_400_000;

const usersById = new Map(plan.users.map((u) => [u.id, u]));
const profileOf = new Map(plan.profiles.map((p) => [p.userId, p]));
const bookingsById = new Map(plan.bookings.map((b) => [b.id, b]));
const time = (d: unknown) => (d instanceof Date ? d.getTime() : NaN);

function allRows(p: SeedPlan): Array<Record<string, unknown>> {
  return PLAN_TABLES.flatMap((t) => p[t] as unknown as Array<Record<string, unknown>>);
}

describe('déterminisme et idempotence du plan', () => {
  it('même entrée = même plan (deux exécutions donnent le même état)', () => {
    expect(buildPlan({ anchor: new Date(ANCHOR), reusedClientId: REUSED })).toEqual(plan);
    expect(JSON.stringify(buildPlan({ anchor: new Date(ANCHOR), reusedClientId: REUSED }))).toBe(JSON.stringify(plan));
  });

  it('identifiants indépendants du jour d\'exécution (upsert des mêmes lignes)', () => {
    const later = buildPlan({ anchor: new Date(2027, 1, 3), reusedClientId: REUSED });
    for (const t of PLAN_TABLES) {
      const key = t === 'countries' ? 'code' : 'id';
      const ids = (rows: unknown[]) => (rows as Array<Record<string, unknown>>).map((r) => r[key]);
      expect(ids(later[t])).toEqual(ids(plan[t]));
    }
  });

  it('identifiants uniques dans tout le plan', () => {
    const ids = allRows(plan).map((r) => r.id ?? r.code);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('ancre = minuit local', () => {
    const a = localMidnight(new Date(2026, 11, 26, 15, 42, 7));
    expect([a.getHours(), a.getMinutes(), a.getSeconds(), a.getMilliseconds()]).toEqual([0, 0, 0, 0]);
  });

  it('volume attendu (environ 340 lignes)', () => {
    const total = Object.values(planCounts(plan)).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(300);
    expect(total).toBeLessThan(450);
  });
});

describe('marquage et sécurité', () => {
  it('toutes les adresses suivent qa.test.<rôle>.<nn>@example.com ; aucun super-administrateur', () => {
    for (const u of plan.users) {
      expect(u.email).toMatch(/^qa\.test\.(client|provider|admin)\.\d{2}@example\.com$/);
      expect(['client', 'provider', 'admin']).toContain(u.role);
      expect(u.mfaEnabled).toBe(false);
      expect(u.phone === null || String(u.phone).startsWith('+999')).toBe(true);
    }
    expect(plan.users.some((u) => u.email === REUSED_QA_ACCOUNT)).toBe(false);
    expect(JSON.stringify(plan)).not.toContain('super_admin');
  });

  it('le compte QA existant n\'est ni créé ni modifié (seulement référencé)', () => {
    expect(usersById.has(REUSED)).toBe(false);
    expect(profileOf.has(REUSED)).toBe(false);
    expect(plan.bookings.filter((b) => b.clientId === REUSED).length).toBe(4);
    const without = buildPlan({ anchor: ANCHOR });
    expect(JSON.stringify(without)).not.toContain(REUSED);
  });

  it('tout texte libre commence par [TEST QA]', () => {
    const texts: Array<[string, unknown]> = [];
    const push = (label: string, ...values: unknown[]) => values.forEach((v) => { if (v !== null && v !== undefined) texts.push([label, v]); });
    plan.profiles.forEach((p) => push('profil', p.firstName, p.bio, p.address));
    plan.users.filter((u) => u.role === 'admin').forEach((u) => push('titre équipe', u.adminTitle));
    plan.providerProfiles.forEach((p) => push('entreprise', p.businessName, p.bioPro));
    plan.services.forEach((s) => push('service', s.title, s.description));
    plan.bookings.forEach((b) => push('réservation', b.description, b.clientAddress, b.cancellationReason, b.notes));
    plan.payouts.forEach((p) => push('retrait', p.note, p.destination));
    plan.transactions.forEach((t) => push('transaction', (t.metadata as { note: string }).note));
    plan.reviews.forEach((r) => push('avis', r.comment, r.response, r.flagReason));
    plan.reports.forEach((r) => push('signalement', r.description));
    plan.notifications.forEach((n) => push('notification', n.title, n.body));
    plan.contactRequests.forEach((c) => push('contact', c.firstName, c.subject, c.message, c.adminResponse));
    plan.auditLogs.forEach((a) => push('journal', a.userAgent));
    plan.sessions.forEach((s) => push('session', s.deviceInfo));
    plan.contentPages.forEach((p) => push('page', p.title, p.summary, p.body));
    plan.faqItems.forEach((f) => push('faq', f.question, f.answer, f.category));
    plan.announcements.forEach((a) => push('annonce', a.message, a.linkLabel));
    plan.countries.forEach((c) => push('pays', c.name));
    plan.mediaAssets.forEach((m) => push('média', m.alt));
    expect(texts.length).toBeGreaterThan(300);
    expect(texts.filter(([, v]) => !isMarkedText(v))).toEqual([]);
    for (const c of plan.categories) expect(isMarkedText(c.name) || isMarkedText(c.description)).toBe(true);
    for (const c of plan.contactRequests) expect(isMarkedEmail(c.email)).toBe(true);
  });

  it('aucun envoi de fichier : références factices sur example.com, jamais Cloudinary', () => {
    const json = JSON.stringify(plan);
    expect(json.toLowerCase()).not.toContain('cloudinary');
    const urls = [...plan.profiles.map((p) => p.idCardUrl), ...plan.profiles.map((p) => p.avatarUrl), ...plan.mediaAssets.map((m) => m.url)]
      .filter((u): u is string => typeof u === 'string');
    expect(urls.length).toBeGreaterThan(10);
    for (const u of urls) expect(u.startsWith('https://example.com/qa-test/')).toBe(true);
    for (const m of plan.mediaAssets) expect(String(m.publicId).startsWith('qa-test/')).toBe(true);
  });

  it('aucun mot de passe ni empreinte dans le plan ; sessions inutilisables', () => {
    const json = JSON.stringify(plan);
    expect(json).not.toMatch(/passwordHash|motDePasse|mfaSecret":"/);
    for (const s of plan.sessions) expect(s.refreshHash).toMatch(/^qa-test-inutilisable-/);
    for (const t of plan.transactions) expect((t.metadata as { provider: string }).provider).toBe('qa-test');
  });

  it('les contrôles d\'écriture refusent un plan dangereux', () => {
    const clone = (): SeedPlan => buildPlan({ anchor: ANCHOR, reusedClientId: REUSED });
    expect(() => assertPlanIsSafe(clone())).not.toThrow();
    const unmarked = clone();
    unmarked.users[0].email = 'proprietaire@blalinker.com';
    expect(() => assertPlanIsSafe(unmarked)).toThrow(/non marqué/);
    const superAdmin = clone();
    (superAdmin.users[0] as { role: string }).role = 'super_admin';
    expect(() => assertPlanIsSafe(superAdmin)).toThrow(/super-administrateur/);
    const reused = clone();
    reused.users[0].email = REUSED_QA_ACCOUNT;
    expect(() => assertPlanIsSafe(reused)).toThrow(/compte QA existant/);
    const clash = new Map([[plan.users[0].email, { id: 'autre-id', role: 'client' }]]);
    expect(() => assertNoIdentityClash(plan, clash)).toThrow(/autre identifiant/);
    expect(() => assertNoIdentityClash(plan, new Map([[plan.users[0].email, { id: plan.users[0].id, role: 'client' }]]))).not.toThrow();
  });
});

describe('cohérence référentielle', () => {
  const userIds = new Set([...plan.users.map((u) => u.id), REUSED]);
  const serviceIds = new Set(plan.services.map((s) => s.id));
  const categoryIds = new Set(plan.categories.map((c) => c.id));

  it('chaque référence désigne une ligne du plan', () => {
    const refs: Array<[unknown, Set<string>]> = [
      ...plan.profiles.map((p) => [p.userId, userIds] as [unknown, Set<string>]),
      ...plan.providerProfiles.map((p) => [p.userId, userIds] as [unknown, Set<string>]),
      ...plan.services.flatMap((s) => [[s.providerId, userIds], [s.categoryId, categoryIds]] as Array<[unknown, Set<string>]>),
      ...plan.bookings.flatMap((b) => [[b.clientId, userIds], [b.providerId, userIds], [b.serviceId, serviceIds]] as Array<[unknown, Set<string>]>),
      ...plan.transactions.flatMap((t) => [[t.bookingId, new Set(bookingsById.keys())], [t.payerId, userIds], [t.payeeId, userIds]] as Array<[unknown, Set<string>]>),
      ...plan.reviews.flatMap((r) => [[r.bookingId, new Set(bookingsById.keys())], [r.reviewerId, userIds], [r.reviewedId, userIds]] as Array<[unknown, Set<string>]>),
      ...plan.reports.flatMap((r) => [[r.reporterId, userIds], [r.reportedId, userIds]] as Array<[unknown, Set<string>]>),
      ...plan.notifications.map((n) => [n.userId, userIds] as [unknown, Set<string>]),
      ...plan.auditLogs.map((a) => [a.userId, userIds] as [unknown, Set<string>]),
      ...plan.sessions.map((s) => [s.userId, userIds] as [unknown, Set<string>]),
      ...plan.payouts.map((p) => [p.providerId, userIds] as [unknown, Set<string>]),
      ...plan.locations.map((l) => [l.userId, userIds] as [unknown, Set<string>]),
    ];
    const missing = refs.filter(([v, set]) => typeof v !== 'string' || !set.has(v));
    expect(missing).toEqual([]);
    for (const c of plan.categories) if (c.parentId) expect(categoryIds.has(c.parentId)).toBe(true);
    for (const r of plan.reports) if (r.bookingId) expect(bookingsById.has(r.bookingId)).toBe(true);
    for (const t of plan.transactions) if (t.payoutId) expect(plan.payouts.some((p) => p.id === t.payoutId)).toBe(true);
  });

  it('contraintes d\'unicité du schéma respectées', () => {
    const uniq = (values: unknown[]) => new Set(values).size === values.length;
    expect(uniq(plan.services.map((s) => `${s.providerId}/${s.categoryId}`))).toBe(true);
    expect(uniq(plan.transactions.map((t) => t.bookingId))).toBe(true);
    expect(uniq(plan.reviews.map((r) => r.bookingId))).toBe(true);
    expect(uniq(plan.contentPages.map((p) => `${p.slug}/${p.locale}`))).toBe(true);
    expect(uniq(plan.siteSettings.map((s) => `${s.key}/${s.scope}`))).toBe(true);
    expect(uniq(plan.categories.map((c) => c.slug))).toBe(true);
    expect(uniq(plan.users.map((u) => u.phone).filter(Boolean))).toBe(true);
  });

  it('aucune date de création dans le futur ; « aujourd\'hui » juste après minuit', () => {
    const created = allRows(plan).map((r) => time(r.createdAt)).filter((t) => !Number.isNaN(t));
    expect(created.length).toBeGreaterThan(250);
    for (const t of created) expect(t).toBeLessThanOrEqual(ANCHOR.getTime() + 60_000);
  });
});

describe('comptes : chaque état réel', () => {
  const statusesOf = (role: string) => new Set(plan.users.filter((u) => u.role === role).map((u) => u.status));

  it('clients et prestataires : actif, en attente, suspendu, banni, supprimé, verrouillé', () => {
    for (const role of ['client', 'provider']) expect([...statusesOf(role)].sort()).toEqual(Object.values(UserStatus).sort());
    for (const role of ['client', 'provider']) expect(plan.users.some((u) => u.role === role && u.deletedAt)).toBe(true);
    expect(plan.users.some((u) => u.loginAttempts === 5 && time(u.lockedUntil) > ANCHOR.getTime())).toBe(true);
  });

  it('KYC : vérifié, en attente, refusé (notifié), sans pièce, client avec pièce', () => {
    const providers = plan.users.filter((u) => u.role === 'provider').map((u) => profileOf.get(u.id)!);
    expect(providers.some((p) => p.idVerified && p.idCardUrl)).toBe(true);
    expect(providers.some((p) => !p.idVerified && p.idCardUrl)).toBe(true);
    expect(providers.some((p) => !p.idVerified && !p.idCardUrl)).toBe(true);
    const rejected = plan.notifications.find((n) => n.type === 'kyc.rejected')!;
    expect(profileOf.get(rejected.userId)!.idVerified).toBe(false);
    expect(profileOf.get(rejected.userId)!.idCardUrl).toBeTruthy();
    expect(plan.users.some((u) => u.role === 'client' && profileOf.get(u.id)!.idCardUrl)).toBe(true);
  });

  it('équipe de test : 12 rôles prédéfinis + personnalisé + sans permission + retiré + suspendu, rôle admin seulement', () => {
    const team = plan.users.filter((u) => u.role === 'admin');
    expect(team.length).toBe(TEAM_SIZE);
    for (const preset of Object.keys(ROLE_PRESETS)) {
      expect(team.some((u) => JSON.stringify(u.permissions) === JSON.stringify(ROLE_PRESETS[preset]))).toBe(true);
    }
    expect(team.some((u) => Array.isArray(u.permissions) && u.permissions.length === 0)).toBe(true);
    expect(team.some((u) => u.deletedAt)).toBe(true);
    expect(team.some((u) => u.status === 'suspended' && !u.deletedAt)).toBe(true);
  });

  it('comptes connectables = actifs, non supprimés, non verrouillés', () => {
    for (const a of plan.accounts) {
      const u = plan.users.find((x) => x.email === a.email)!;
      expect(a.canLogin).toBe(u.status === 'active' && !u.deletedAt && !u.lockedUntil);
    }
    expect(plan.accounts.length).toBe(plan.users.length);
  });
});

describe('catalogue et services', () => {
  it('catalogue identique à prisma/seed.ts (slugs)', () => {
    const seed = fs.readFileSync(path.resolve(__dirname, '..', '..', 'prisma', 'seed.ts'), 'utf8');
    const slugs = [...seed.matchAll(/slug:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(new Set(slugs)).toEqual(new Set(CATALOGUE_SLUGS));
    expect(CATALOGUE_PARENTS.length).toBe(8);
    expect(CATALOGUE_CHILDREN.length).toBe(42);
  });

  it('chaque sous-catégorie réelle a au moins un service actif d\'un prestataire visible', () => {
    const slugOf = new Map(plan.categories.map((c) => [c.id, c.slug]));
    const visible = new Set(plan.users.filter((u) => u.role === 'provider' && u.status === 'active' && !u.deletedAt).map((u) => u.id));
    const covered = new Set(plan.services.filter((s) => s.isActive && s.price && visible.has(s.providerId)).map((s) => slugOf.get(s.categoryId)));
    expect(CATALOGUE_CHILDREN.filter((c) => !covered.has(c.slug)).map((c) => c.slug)).toEqual([]);
  });

  it('tarifs (horaire, forfait, journée), service inactif, service sans prix, catégorie inactive et vide', () => {
    expect(new Set(plan.services.map((s) => s.priceType))).toEqual(new Set(['hourly', 'fixed', 'daily']));
    expect(plan.services.some((s) => !s.isActive)).toBe(true);
    expect(plan.services.some((s) => s.price === null)).toBe(true);
    const inactive = plan.categories.find((c) => !c.isActive)!;
    expect(plan.services.some((s) => s.categoryId === inactive.id)).toBe(true);
    const empty = plan.categories.find((c) => c.slug === 'qa-test-categorie-vide')!;
    expect(plan.services.some((s) => s.categoryId === empty.id)).toBe(false);
  });

  it('catégories déjà présentes : réutilisées, jamais recréées ni modifiées', () => {
    const existing = Object.fromEntries(CATALOGUE_SLUGS.map((s, i) => [s, `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`]));
    const p = buildPlan({ anchor: ANCHOR, existingCategoryIds: existing });
    expect(p.categories.map((c) => c.slug).sort()).toEqual(['qa-test-categorie-inactive', 'qa-test-categorie-vide']);
    const used = new Set(p.services.map((s) => s.categoryId));
    expect(used.has(existing.plomberie)).toBe(true);
  });

  it('disponibilités et localisations : disponible / indisponible, carte (rayon 12 km), autre ville, sans coordonnées', () => {
    const center = { lat: 5.35995, lng: -4.00826 };
    const km = (lat: number, lng: number) => {
      const r = Math.PI / 180;
      const a = Math.sin(((lat - center.lat) * r) / 2) ** 2 + Math.cos(center.lat * r) * Math.cos(lat * r) * Math.sin(((lng - center.lng) * r) / 2) ** 2;
      return 6371 * 2 * Math.asin(Math.sqrt(a));
    };
    const onMap = plan.providerProfiles.filter((pp) => {
      const u = usersById.get(pp.userId)!;
      const pr = profileOf.get(pp.userId)!;
      return u.status === 'active' && !u.deletedAt && pr.idVerified && pp.isAvailable && pr.latitude !== null
        && km(Number(pr.latitude), Number(pr.longitude)) <= 12;
    });
    expect(onMap.length).toBeGreaterThanOrEqual(3);
    expect(plan.providerProfiles.some((pp) => pp.isAvailable === false)).toBe(true);
    expect(plan.profiles.some((p) => p.latitude !== null && km(Number(p.latitude), Number(p.longitude)) > 300)).toBe(true);
    expect(plan.users.some((u) => u.role === 'provider' && u.status === 'active' && profileOf.get(u.id)!.idVerified && profileOf.get(u.id)!.latitude === null)).toBe(true);
    expect(plan.providerProfiles.some((pp) => pp.isPremium)).toBe(true);
  });
});

describe('réservations, paiements, retraits', () => {
  it('chaque statut réel de réservation est présent', () => {
    expect([...new Set(plan.bookings.map((b) => b.status))].sort()).toEqual(Object.values(BookingStatus).sort());
  });

  it('transitions significatives : horodatages cohérents et motifs d\'annulation', () => {
    for (const b of plan.bookings) {
      if (['in_progress', 'completed', 'validated', 'disputed'].includes(b.status)) expect(b.startedAt).toBeInstanceOf(Date);
      if (['completed', 'validated'].includes(b.status)) expect(b.completedAt).toBeInstanceOf(Date);
      if (b.status === 'validated') expect(time(b.validatedAt)).toBeGreaterThanOrEqual(time(b.completedAt));
      if (b.status === 'cancelled') expect(isMarkedText(b.cancellationReason)).toBe(true);
    }
    const reasons = plan.bookings.filter((b) => b.status === 'cancelled').map((b) => String(b.cancellationReason));
    expect(reasons.some((r) => r.startsWith(`${QA_TAG} Litige :`))).toBe(true);
    expect(reasons).toContain(`${QA_TAG} Remboursement`);
    expect(plan.bookings.some((b) => b.status === 'pending' && time(b.scheduledAt) < ANCHOR.getTime())).toBe(true);
    expect(plan.bookings.filter((b) => b.status === 'pending' && time(b.scheduledAt) > ANCHOR.getTime()).length).toBeGreaterThanOrEqual(2);
    const suspended = new Set(plan.users.filter((u) => u.status === 'suspended').map((u) => u.id));
    expect(plan.bookings.some((b) => b.status === 'pending' && suspended.has(b.providerId))).toBe(true);
  });

  it('litiges : un ouvert (arbitrage possible), un arbitré vers validée, un vers annulée', () => {
    const open = plan.bookings.find((b) => b.status === 'disputed')!;
    expect(plan.reports.some((r) => r.bookingId === open.id && r.status === 'pending')).toBe(true);
    const resolved = plan.reports.filter((r) => r.status === 'resolved' && r.bookingId).map((r) => bookingsById.get(r.bookingId as string)!.status);
    expect(resolved.sort()).toEqual(['cancelled', 'validated']);
  });

  it('transactions : 5 statuts, 6 moyens, libérée ou non, parties et montants cohérents', () => {
    expect([...new Set(plan.transactions.map((t) => t.status))].sort()).toEqual(Object.values(TransactionStatus).sort());
    expect([...new Set(plan.transactions.map((t) => t.method))].sort()).toEqual(Object.values(TransactionMethod).sort());
    expect(plan.transactions.some((t) => t.status === 'completed' && t.releasedAt)).toBe(true);
    expect(plan.transactions.some((t) => t.status === 'completed' && !t.releasedAt)).toBe(true);
    for (const t of plan.transactions) {
      const b = bookingsById.get(t.bookingId)!;
      expect([t.payerId, t.payeeId, Number(t.amount)]).toEqual([b.clientId, b.providerId, Number(b.amount)]);
      expect(Number(t.netAmount)).toBeCloseTo(Number(t.amount) - Number(t.commission), 2);
      if (t.releasedAt) expect(b.status).toBe('validated');
    }
    const cancelled = new Set(plan.bookings.filter((b) => b.status === 'cancelled').map((b) => b.id));
    for (const t of plan.transactions.filter((x) => cancelled.has(x.bookingId))) expect(['failed', 'refunded']).toContain(t.status);
  });

  it('retraits : 4 statuts, rattachés à des paiements libérés du même prestataire', () => {
    expect(new Set(plan.payouts.map((p) => p.status))).toEqual(new Set(['pending', 'approved', 'paid', 'rejected']));
    for (const p of plan.payouts) {
      const txs = plan.transactions.filter((t) => t.payoutId === p.id);
      if (p.status === 'rejected') { expect(txs).toEqual([]); continue; }
      expect(txs.length).toBeGreaterThan(0);
      for (const t of txs) expect([t.status, Boolean(t.releasedAt), t.payeeId]).toEqual(['completed', true, p.providerId]);
      expect(Number(p.amount)).toBeCloseTo(txs.reduce((s, t) => s + Number(t.netAmount), 0), 2);
    }
    expect(plan.transactions.some((t) => t.status === 'completed' && t.releasedAt && !t.payoutId)).toBe(true);
  });
});

describe('avis, signalements, notifications, contacts', () => {
  it('avis : en attente, publié (avec et sans réponse), refusé ; notes 1 à 5 ; mission terminée', () => {
    const state = (r: SeedPlan['reviews'][number]) => (r.isFlagged ? 'rejected' : r.isApproved ? 'published' : 'pending');
    expect(new Set(plan.reviews.map(state))).toEqual(new Set(['pending', 'published', 'rejected']));
    expect([...new Set(plan.reviews.map((r) => r.rating))].sort()).toEqual([1, 2, 3, 4, 5]);
    expect(plan.reviews.some((r) => r.isApproved && r.response)).toBe(true);
    expect(plan.reviews.some((r) => r.isApproved && !r.response)).toBe(true);
    for (const r of plan.reviews) {
      const b = bookingsById.get(r.bookingId)!;
      expect(['completed', 'validated']).toContain(b.status);
      expect([r.reviewerId, r.reviewedId]).toEqual([b.clientId, b.providerId]);
      if (r.isFlagged) expect(isMarkedText(r.flagReason)).toBe(true);
    }
    const eligible = (r: SeedPlan['reviews'][number]) => r.isApproved && r.rating >= 4 && String(r.comment).length >= 20 && String(r.comment).length <= 300;
    expect(plan.reviews.some(eligible)).toBe(true);
    expect(plan.reviews.some((r) => r.isApproved && !eligible(r))).toBe(true);
    expect(plan.bookings.some((b) => b.status === 'validated' && !plan.reviews.some((r) => r.bookingId === b.id))).toBe(true);
  });

  it('note moyenne, nombre d\'avis et missions recalculés comme le serveur', () => {
    for (const pp of plan.providerProfiles) {
      const published = plan.reviews.filter((r) => r.reviewedId === pp.userId && r.isApproved);
      expect(pp.ratingCount).toBe(published.length);
      const avg = published.length ? published.reduce((s, r) => s + r.rating, 0) / published.length : 0;
      expect(Number(pp.ratingAverage)).toBeCloseTo(avg, 2);
      expect(pp.completedJobs).toBe(plan.bookings.filter((b) => b.providerId === pp.userId && b.status === 'validated').length);
    }
  });

  it('signalements : 4 statuts, 6 motifs, avec et sans réservation, parties cohérentes', () => {
    expect([...new Set(plan.reports.map((r) => r.status))].sort()).toEqual(Object.values(ReportStatus).sort());
    expect([...new Set(plan.reports.map((r) => r.reason))].sort()).toEqual(Object.values(ReportReason).sort());
    expect(plan.reports.some((r) => r.bookingId)).toBe(true);
    expect(plan.reports.some((r) => !r.bookingId)).toBe(true);
    for (const r of plan.reports.filter((x) => x.bookingId)) {
      const b = bookingsById.get(r.bookingId as string)!;
      expect(new Set([r.reporterId, r.reportedId])).toEqual(new Set([b.clientId, b.providerId]));
    }
  });

  it('notifications : les 16 types du serveur, lues et non lues, liens internes', () => {
    expect([...new Set(plan.notifications.map((n) => n.type))].sort()).toEqual([...NOTIFICATION_TYPES].sort());
    expect(plan.notifications.some((n) => n.isRead)).toBe(true);
    expect(plan.notifications.some((n) => !n.isRead)).toBe(true);
    for (const n of plan.notifications) {
      const link = (n.data as { link: string }).link;
      expect(link.startsWith('/') && !link.startsWith('//')).toBe(true);
      expect(n.isRead ? n.readAt : null).toEqual(n.isRead ? expect.any(Date) : null);
    }
    const team = new Set(plan.users.filter((u) => u.role === 'admin').map((u) => u.id));
    expect(plan.notifications.some((n) => team.has(n.userId) && n.type === 'report.created')).toBe(true);
  });

  it('contacts : 5 statuts, visiteur et connecté, réponse de l\'équipe', () => {
    expect([...new Set(plan.contactRequests.map((c) => c.status))].sort()).toEqual(Object.values(ContactRequestStatus).sort());
    expect(plan.contactRequests.some((c) => c.userId === null)).toBe(true);
    expect(plan.contactRequests.some((c) => c.userId !== null)).toBe(true);
    expect(plan.contactRequests.some((c) => c.adminResponse)).toBe(true);
    for (const c of plan.contactRequests) if (c.status === 'closed') expect(c.closedAt).toBeInstanceOf(Date);
  });

  it('historique : connexions réussies et échouées, actions d\'administration, sessions actives et expirée', () => {
    const actions = new Set(plan.auditLogs.map((a) => a.action));
    for (const a of ['auth.login.success', 'auth.login.failed', 'admin.user.verify_id', 'admin.user.status', 'admin.review.approve',
      'admin.review.reject', 'admin.report.status', 'admin.booking.resolve_dispute', 'admin.contact.status', 'admin.export']) {
      expect(actions.has(a)).toBe(true);
    }
    const team = new Set(plan.users.filter((u) => u.role === 'admin').map((u) => u.id));
    for (const a of plan.auditLogs.filter((x) => x.action.startsWith('admin.'))) expect(team.has(a.userId as string)).toBe(true);
    expect(plan.sessions.some((s) => time(s.expiresAt) > ANCHOR.getTime())).toBe(true);
    expect(plan.sessions.some((s) => time(s.expiresAt) < ANCHOR.getTime())).toBe(true);
  });
});

describe('contenus, pays, paramètres (validés par les schémas réels du serveur)', () => {
  it('pages et FAQ : 3 statuts x 2 langues, conformes aux schémas de l\'administration', () => {
    expect(plan.contentPages.length).toBe(6);
    for (const p of plan.contentPages) {
      expect(createPageSchema.safeParse({ slug: p.slug, locale: p.locale, title: p.title, summary: p.summary, body: p.body, status: p.status }).success).toBe(true);
    }
    for (const f of plan.faqItems) {
      expect(createFaqSchema.safeParse({ locale: f.locale, category: f.category, question: f.question, answer: f.answer, status: f.status, sortOrder: f.sortOrder }).success).toBe(true);
    }
    const combos = (rows: Array<{ status?: unknown; locale?: unknown }>) => new Set(rows.map((r) => `${r.status}/${r.locale}`));
    const expected = new Set(Object.values(ContentStatus).flatMap((s) => [`${s}/fr`, `${s}/en`]));
    expect(combos(plan.contentPages)).toEqual(expected);
    expect(combos(plan.faqItems)).toEqual(expected);
  });

  it('annonces : 3 niveaux, fenêtres passée / en cours / future, conformes au schéma', () => {
    expect(new Set(plan.announcements.map((a) => a.level))).toEqual(new Set(['info', 'warning', 'success']));
    const now = ANCHOR.getTime();
    const published = plan.announcements.filter((a) => a.status === 'published');
    expect(published.some((a) => time(a.startsAt) <= now && time(a.endsAt) > now)).toBe(true);
    expect(published.some((a) => time(a.startsAt) > now)).toBe(true);
    expect(published.some((a) => time(a.endsAt) < now)).toBe(true);
    for (const a of plan.announcements) {
      const input = {
        message: a.message, linkUrl: a.linkUrl, linkLabel: a.linkLabel, level: a.level, locale: a.locale, countryCode: a.countryCode, status: a.status,
        startsAt: a.startsAt instanceof Date ? a.startsAt.toISOString() : a.startsAt, endsAt: a.endsAt instanceof Date ? a.endsAt.toISOString() : a.endsAt,
        sortOrder: a.sortOrder,
      };
      expect(createAnnouncementSchema.safeParse(input).success).toBe(true);
    }
  });

  it('pays fictifs (actif, inactif) et paramètres limités au pays fictif, jamais « global »', () => {
    expect(plan.countries.map((c) => [c.code, c.isActive])).toEqual([['XA', true], ['XB', false]]);
    for (const s of plan.siteSettings) {
      expect(s.scope).toBe('XA');
      expect(scopeSchema.safeParse(s.scope).success).toBe(true);
      expect(isSettingKey(s.key)).toBe(true);
      expect(SETTINGS_REGISTRY[s.key as keyof typeof SETTINGS_REGISTRY].schema.safeParse(s.value).success).toBe(true);
      expect(JSON.stringify(s.value)).toContain(QA_TAG);
    }
    expect(plan.mediaAssets.some((m) => m.deletedAt)).toBe(true);
    expect(plan.mediaAssets.some((m) => !m.deletedAt)).toBe(true);
  });
});

describe('administration : chaque vue et compteur alimenté (§4 du rapport)', () => {
  const now = ANCHOR.getTime();

  it('tableau de bord : nouveaux de la semaine, réservations du jour / en cours / terminées, KYC, signalements, avis, contacts, revenus', () => {
    const weekAgo = now - 7 * DAY;
    expect(plan.users.filter((u) => !u.deletedAt && time(u.createdAt) >= weekAgo).length).toBeGreaterThanOrEqual(3);
    expect(plan.users.some((u) => u.role === 'provider' && u.status === 'pending' && !u.deletedAt)).toBe(true);
    expect(plan.bookings.some((b) => time(b.createdAt) >= now)).toBe(true);
    expect(plan.bookings.filter((b) => ['pending', 'accepted', 'in_progress'].includes(b.status)).length).toBeGreaterThanOrEqual(3);
    expect(plan.profiles.filter((p) => !p.idVerified && p.idCardUrl).length).toBeGreaterThanOrEqual(3);
    expect(plan.reports.filter((r) => r.status === 'pending').length).toBeGreaterThanOrEqual(2);
    expect(plan.reviews.filter((r) => !r.isApproved && !r.isFlagged).length).toBeGreaterThanOrEqual(2);
    expect(plan.contactRequests.filter((c) => ['new', 'read', 'answered', 'done'].includes(String(c.status))).length).toBeGreaterThanOrEqual(3);
    const startOfMonth = new Date(ANCHOR.getFullYear(), ANCHOR.getMonth(), 1).getTime();
    expect(plan.transactions.some((t) => t.status === 'completed' && time(t.createdAt) >= startOfMonth)).toBe(true);
  });

  it('tendances : données étalées sur le mois précédent et les 30 derniers jours', () => {
    const days = new Set(plan.bookings.map((b) => Math.floor((now - time(b.createdAt)) / DAY)));
    expect(days.size).toBeGreaterThanOrEqual(15);
    expect(Math.max(...plan.bookings.map((b) => now - time(b.createdAt)))).toBeGreaterThan(45 * DAY);
    const signups = new Set(plan.users.filter((u) => u.role !== 'admin').map((u) => Math.floor((now - time(u.createdAt)) / DAY)));
    expect(signups.size).toBeGreaterThanOrEqual(15);
  });

  it('statistiques publiques de l\'accueil au-dessus des seuils d\'affichage', () => {
    const verifiedActive = plan.users.filter((u) => u.role === 'provider' && u.status === 'active' && !u.deletedAt && profileOf.get(u.id)!.idVerified);
    expect(verifiedActive.length).toBeGreaterThanOrEqual(PUBLIC_STATS_THRESHOLDS.verifiedProviders);
    const withoutReused = buildPlan({ anchor: ANCHOR });
    expect(withoutReused.bookings.filter((b) => ['completed', 'validated'].includes(b.status)).length).toBeGreaterThanOrEqual(PUBLIC_STATS_THRESHOLDS.completedMissions);
    expect(withoutReused.reviews.filter((r) => r.isApproved).length).toBeGreaterThanOrEqual(PUBLIC_STATS_THRESHOLDS.ratedReviews);
  });
});
