/**
 * Plan du jeu de données de test : fonction PURE (aucun accès à la base, aucun mot de passe).
 *
 * Entrées : l'ancre (minuit local du jour d'exécution), l'identifiant du compte existant
 * `qa.test.blalinker@example.com` s'il existe, et les identifiants des catégories déjà en base.
 * Même entrée = même plan (identifiants UUID v5, dates relatives à l'ancre) : deux exécutions
 * le même jour donnent exactement le même état.
 *
 * Couverture : voir `.claude/audit-agents/rapports/jeux-de-donnees.md` §3 et §4 (local).
 */
import type { Prisma } from '@prisma/client';
import { ROLE_LABELS, ROLE_PRESETS, type Permission } from '../../src/config/permissions';
import { CATALOGUE_CHILDREN, CATALOGUE_PARENTS } from './catalogue';
import { qaId } from './ids';
import { QA_PUBLIC_ID_PREFIX, QA_SLUG_PREFIX, qaEmail, tag } from './marker';

type WithId<T> = T & { id: string };

export type PlannedUser = WithId<Omit<Prisma.UserCreateManyInput, 'passwordHash'>> & { email: string; role: UserRoleValue };
type UserRoleValue = 'client' | 'provider' | 'admin';
type UserStatusValue = 'pending' | 'active' | 'suspended' | 'banned';
type BookingStatusValue = 'pending' | 'accepted' | 'rejected' | 'in_progress' | 'completed' | 'validated' | 'cancelled' | 'disputed';

export interface AccountInfo {
  email: string;
  role: UserRoleValue;
  status: UserStatusValue;
  variant: string;
  /** Connexion possible (actif, non supprimé, non verrouillé). Les autres servent à tester les refus. */
  canLogin: boolean;
}

export interface SeedPlan {
  anchor: string;
  accounts: AccountInfo[];
  categories: Array<WithId<Prisma.CategoryCreateManyInput> & { slug: string }>;
  users: PlannedUser[];
  profiles: Array<WithId<Prisma.ProfileCreateManyInput>>;
  providerProfiles: Array<WithId<Prisma.ProviderProfileCreateManyInput>>;
  services: Array<WithId<Prisma.ProviderServiceCreateManyInput>>;
  bookings: Array<WithId<Prisma.BookingCreateManyInput> & { status: BookingStatusValue }>;
  payouts: Array<WithId<Prisma.PayoutCreateManyInput>>;
  transactions: Array<WithId<Prisma.TransactionCreateManyInput>>;
  reviews: Array<WithId<Prisma.ReviewCreateManyInput>>;
  reports: Array<WithId<Prisma.ReportCreateManyInput>>;
  locations: Array<WithId<Prisma.LocationCreateManyInput>>;
  notifications: Array<WithId<Prisma.NotificationCreateManyInput>>;
  contactRequests: Array<WithId<Prisma.ContactRequestCreateManyInput>>;
  auditLogs: Array<WithId<Prisma.AuditLogCreateManyInput>>;
  sessions: Array<WithId<Prisma.UserSessionCreateManyInput>>;
  contentPages: Array<WithId<Prisma.ContentPageCreateManyInput>>;
  faqItems: Array<WithId<Prisma.FaqItemCreateManyInput>>;
  announcements: Array<WithId<Prisma.AnnouncementCreateManyInput>>;
  countries: Array<Prisma.CountryCreateManyInput>;
  siteSettings: Array<WithId<Prisma.SiteSettingCreateManyInput>>;
  mediaAssets: Array<WithId<Prisma.MediaAssetCreateManyInput>>;
}

export interface PlanInput {
  /** Minuit local du jour d'exécution (voir `localMidnight`). */
  anchor: Date;
  /** Identifiant de `qa.test.blalinker@example.com` s'il existe ; sinon ses lignes ne sont pas planifiées. */
  reusedClientId?: string | null;
  /** slug -> identifiant des catégories DÉJÀ présentes (réutilisées telles quelles, jamais modifiées). */
  existingCategoryIds?: Readonly<Record<string, string>>;
}

/** Tables du plan, dans l'ordre d'écriture (dépendances des clés étrangères). */
export const PLAN_TABLES = [
  'categories', 'users', 'profiles', 'providerProfiles', 'services', 'bookings', 'payouts', 'transactions',
  'reviews', 'reports', 'locations', 'notifications', 'contactRequests', 'auditLogs', 'sessions',
  'contentPages', 'faqItems', 'announcements', 'countries', 'siteSettings', 'mediaAssets',
] as const;
export type PlanTable = (typeof PLAN_TABLES)[number];

export function localMidnight(now: Date): Date {
  const d = new Date(now.getTime());
  d.setHours(0, 0, 0, 0);
  return d;
}

const DAY = 86_400_000;
const HOUR = 3_600_000;
const COMMISSION_RATE = 5;
/** Pays fictifs (codes ISO 3166 « réservés à l'utilisateur », jamais attribués). */
export const QA_COUNTRY_ACTIVE = 'XA';
export const QA_COUNTRY_INACTIVE = 'XB';
const FAKE_FILE_BASE = 'https://example.com/qa-test';
const nn = (n: number) => String(n).padStart(2, '0');
/** Adresses IP de documentation (RFC 5737), jamais routées. */
const ip = (n: number) => `192.0.2.${n}`;

// ─── Comptes ────────────────────────────────────────────────────────────────

interface PersonSpec {
  n: number;
  status: UserStatusValue;
  variant: string;
  createdDays: number;
  deleted?: boolean;
  locked?: boolean;
  phone?: string;
  city?: string | null;
  country?: string;
  lat?: number;
  lng?: number;
  address?: boolean;
  idCard?: boolean;
  verified?: boolean;
  lastLoginDays?: number;
}

interface ProviderSpec extends PersonSpec {
  business: string;
  available?: boolean;
  premium?: boolean;
  years: number;
  hourlyRate?: number;
  dailyRate?: number;
  radiusKm?: number;
}

const CLIENTS: readonly PersonSpec[] = [
  { n: 1, status: 'active', variant: 'Actif complet', createdDays: -58, phone: '+99900000101', city: 'Abidjan', country: 'CI', lat: 5.3237, lng: -4.0179, address: true, lastLoginDays: -1 },
  { n: 2, status: 'active', variant: 'Actif minimal', createdDays: -45, city: null, lastLoginDays: -3 },
  { n: 3, status: 'pending', variant: 'Code non validé', createdDays: -2 },
  { n: 4, status: 'suspended', variant: 'Suspendu', createdDays: -40, city: 'Abidjan', country: 'CI' },
  { n: 5, status: 'banned', variant: 'Banni', createdDays: -35, city: 'Abidjan', country: 'CI' },
  { n: 6, status: 'active', variant: 'Supprimé', createdDays: -50, deleted: true, city: 'Abidjan', country: 'CI' },
  { n: 7, status: 'active', variant: 'Verrouillé (5 échecs)', createdDays: -30, locked: true, city: 'Abidjan', country: 'CI' },
  { n: 8, status: 'active', variant: 'Pièce déposée (KYC)', createdDays: -3, idCard: true, city: 'Abidjan', country: 'CI' },
];

const PROVIDERS: readonly ProviderSpec[] = [
  { n: 1, status: 'active', variant: 'Vérifié disponible', business: 'Bâtiment express', createdDays: -57, city: 'Abidjan', country: 'CI', lat: 5.357, lng: -4.023, idCard: true, verified: true, years: 9, hourlyRate: 7500, dailyRate: 45000, radiusKm: 15, lastLoginDays: -1, address: true },
  { n: 2, status: 'active', variant: 'Vérifié indisponible', business: 'Jardins et espaces verts', createdDays: -52, city: 'Abidjan', country: 'CI', lat: 5.3599, lng: -3.981, idCard: true, verified: true, available: false, years: 4, hourlyRate: 4000 },
  { n: 3, status: 'active', variant: 'KYC en attente', business: 'Freelance multiservice', createdDays: -6, city: 'Abidjan', country: 'CI', lat: 5.3237, lng: -4.0179, idCard: true, years: 2 },
  { n: 4, status: 'active', variant: 'Sans pièce (nouvel inscrit)', business: 'Assistance RH', createdDays: -4, city: 'Abidjan', country: 'CI', lat: 5.418, lng: -4.02, years: 1 },
  { n: 5, status: 'pending', variant: 'Code non validé', business: 'Plomberie débutante', createdDays: -1, city: 'Abidjan', country: 'CI', lat: 5.303, lng: -3.989, years: 0 },
  { n: 6, status: 'active', variant: 'Pièce refusée', business: 'Électricité générale', createdDays: -20, city: 'Abidjan', country: 'CI', lat: 5.293, lng: -4.007, idCard: true, years: 3 },
  { n: 7, status: 'suspended', variant: 'Suspendu', business: 'Taxi et livraison', createdDays: -48, city: 'Abidjan', country: 'CI', lat: 5.296, lng: -3.952, idCard: true, verified: true, years: 6 },
  { n: 8, status: 'banned', variant: 'Banni', business: 'Salon de coiffure', createdDays: -44, city: 'Abidjan', country: 'CI', lat: 5.3363, lng: -4.089, idCard: true, verified: true, years: 5 },
  { n: 9, status: 'active', variant: 'Supprimé (pièce non validée)', business: 'Massages', createdDays: -42, deleted: true, city: 'Abidjan', country: 'CI', lat: 5.3599, lng: -3.981, idCard: true, years: 2 },
  { n: 10, status: 'active', variant: 'Premium vérifié', business: 'Institut de beauté', createdDays: -55, city: 'Abidjan', country: 'CI', lat: 5.362, lng: -3.99, idCard: true, verified: true, premium: true, years: 12, hourlyRate: 10000, dailyRate: 60000, radiusKm: 20, lastLoginDays: -2 },
  { n: 11, status: 'active', variant: 'Autre ville éloignée', business: 'Services numériques', createdDays: -51, city: 'Dakar', country: 'SN', lat: 14.6928, lng: -17.4467, idCard: true, verified: true, years: 7, dailyRate: 55000, radiusKm: 30 },
  { n: 12, status: 'active', variant: 'Sans coordonnées', business: 'Conseil en emploi', createdDays: -38, city: 'Abidjan', country: 'CI', idCard: true, verified: true, years: 5 },
  { n: 13, status: 'active', variant: 'Vérifié Marcory', business: 'Menuiserie et climatisation', createdDays: -49, city: 'Abidjan', country: 'CI', lat: 5.303, lng: -3.989, idCard: true, verified: true, years: 8, hourlyRate: 6000 },
  { n: 14, status: 'active', variant: 'Vérifié Yopougon', business: 'Transport et déménagement', createdDays: -47, city: 'Abidjan', country: 'CI', lat: 5.3363, lng: -4.089, idCard: true, verified: true, years: 10, dailyRate: 40000 },
  { n: 15, status: 'active', variant: 'Vérifié Bouaké', business: 'Cours et formation', createdDays: -46, city: 'Bouaké', country: 'CI', lat: 7.69, lng: -5.03, idCard: true, verified: true, years: 6, hourlyRate: 5000 },
  { n: 16, status: 'active', variant: 'Vérifié Treichville', business: 'Ménage et pressing', createdDays: -43, city: 'Abidjan', country: 'CI', lat: 5.293, lng: -4.007, idCard: true, verified: true, years: 4, hourlyRate: 3500 },
  { n: 17, status: 'active', variant: 'Vérifié Plateau', business: 'Réparations en tout genre', createdDays: -41, city: 'Abidjan', country: 'CI', lat: 5.3237, lng: -4.0179, idCard: true, verified: true, years: 11, hourlyRate: 8000 },
];

/** Services par prestataire : chaque sous-catégorie du catalogue a au moins un service actif visible. */
const SERVICES_BY_PROVIDER: Readonly<Record<number, readonly string[]>> = {
  1: ['maconnerie', 'electricite', 'plomberie', 'peinture'],
  2: ['jardinage', 'espaces-verts'],
  3: ['freelance'],
  4: ['assistance-rh'],
  5: ['plomberie'],
  6: ['electricite'],
  7: ['taxi', 'livraison'],
  8: ['coiffeur'],
  9: ['massage'],
  10: ['coiffeur', 'coiffeur-domicile', 'esthetique', 'massage', 'maquillage'],
  11: ['dev-web', 'reparation-pc', 'installation-reseau', 'community-manager', 'informatique'],
  12: ['recherche-emploi', 'publication-offres'],
  13: ['menuiserie', 'climatisation', 'carrelage'],
  14: ['chauffeur-prive', 'taxi', 'livraison', 'demenagement', 'location-vehicule'],
  15: ['cours-domicile', 'soutien-scolaire', 'formation-pro', 'coaching', 'langues'],
  16: ['menage-domicile', 'nettoyage', 'nettoyage-bureaux', 'pressing'],
  17: ['mecanicien', 'reparation-electromenager', 'reparation-telephone', 'maintenance-info', 'securite'],
};

/** Équipe d'administration de TEST : rôle `admin` uniquement (jamais `super_admin`). */
interface TeamSpec { n: number; preset: string | null; label: string; permissions: Permission[]; status: UserStatusValue; deleted?: boolean }
const CUSTOM_PERMISSIONS: Permission[] = ['users.read', 'bookings.read', 'contacts.handle', 'stats.read'];
const PRESET_ORDER = ['admin', 'manager', 'support_manager', 'kyc_manager', 'payment_manager', 'accounting', 'marketing',
  'moderator', 'support_client', 'support_provider', 'commercial', 'auditor', 'ops_manager'] as const;
const TEAM: readonly TeamSpec[] = [
  ...PRESET_ORDER.map((preset, i) => ({ n: i + 1, preset, label: ROLE_LABELS[preset], permissions: [...ROLE_PRESETS[preset]], status: 'active' as const })),
  { n: 14, preset: null, label: 'Personnalisé', permissions: CUSTOM_PERMISSIONS, status: 'active' },
  { n: 15, preset: null, label: 'Sans permission', permissions: [], status: 'active' },
  { n: 16, preset: 'moderator', label: 'Retiré de l\'équipe', permissions: [...ROLE_PRESETS.moderator], status: 'suspended', deleted: true },
  { n: 17, preset: 'support_client', label: 'Suspendu', permissions: [...ROLE_PRESETS.support_client], status: 'suspended' },
];
export const TEAM_SIZE = TEAM.length;

// Membres de l'équipe de test utilisés comme auteurs des actions de modération.
const TEAM_ADMIN = 1;
const TEAM_KYC = 4;
const TEAM_PAYMENT = 5;
const TEAM_ACCOUNTING = 6;
const TEAM_MARKETING = 7;
const TEAM_MODERATOR = 8;
const TEAM_SUPPORT = 9;
const TEAM_SUPPORT_MANAGER = 3;

export const userId = (role: 'client' | 'provider' | 'admin', n: number) => qaId(`user/${qaEmail(role, n)}`);

export function buildPlan(input: PlanInput): SeedPlan {
  const anchor = input.anchor;
  const existing = input.existingCategoryIds ?? {};
  const reused = input.reusedClientId ?? null;
  const at = (days: number, hours = 10, minutes = 0) => new Date(anchor.getTime() + days * DAY + hours * HOUR + minutes * 60_000);
  /** Création « aujourd'hui » : une minute après minuit local (toujours dans le passé à l'exécution). */
  const today = () => at(0, 0, 1);

  const C = (n: number) => userId('client', n);
  const P = (n: number) => userId('provider', n);
  const A = (n: number) => userId('admin', n);

  const plan: SeedPlan = {
    anchor: anchor.toISOString(), accounts: [], categories: [], users: [], profiles: [], providerProfiles: [], services: [],
    bookings: [], payouts: [], transactions: [], reviews: [], reports: [], locations: [], notifications: [],
    contactRequests: [], auditLogs: [], sessions: [], contentPages: [], faqItems: [], announcements: [], countries: [],
    siteSettings: [], mediaAssets: [],
  };

  // ─── Catégories : catalogue réel (réutilisé, ou créé si absent) + 2 cas limites ──
  const categoryIds: Record<string, string> = {};
  const categoryNames: Record<string, string> = {};
  const catalogueNote = tag('Catégorie du catalogue (prisma/seed.ts) créée pour le banc local ; retirée au nettoyage.');
  for (const p of CATALOGUE_PARENTS) {
    categoryNames[p.slug] = p.name;
    if (existing[p.slug]) { categoryIds[p.slug] = existing[p.slug]; continue; }
    const id = qaId(`category/${p.slug}`);
    categoryIds[p.slug] = id;
    plan.categories.push({ id, slug: p.slug, name: p.name, iconUrl: p.iconUrl, sortOrder: p.sortOrder, isActive: true, parentId: null,
      description: catalogueNote, createdAt: at(-60, 8), updatedAt: at(-60, 8) });
  }
  for (const c of CATALOGUE_CHILDREN) {
    categoryNames[c.slug] = c.name;
    if (existing[c.slug]) { categoryIds[c.slug] = existing[c.slug]; continue; }
    const id = qaId(`category/${c.slug}`);
    categoryIds[c.slug] = id;
    plan.categories.push({ id, slug: c.slug, name: c.name, sortOrder: c.sortOrder, isActive: true, parentId: categoryIds[c.parentSlug],
      description: catalogueNote, createdAt: at(-60, 8), updatedAt: at(-60, 8) });
  }
  const extraCategories = [
    { slug: `${QA_SLUG_PREFIX}categorie-inactive`, name: tag('Catégorie inactive'), isActive: false, sortOrder: 990, icon: '🚫' },
    { slug: `${QA_SLUG_PREFIX}categorie-vide`, name: tag('Catégorie sans service'), isActive: true, sortOrder: 991, icon: '📭' },
  ];
  for (const e of extraCategories) {
    categoryNames[e.slug] = e.name;
    if (existing[e.slug]) { categoryIds[e.slug] = existing[e.slug]; continue; }
    const id = qaId(`category/${e.slug}`);
    categoryIds[e.slug] = id;
    plan.categories.push({ id, slug: e.slug, name: e.name, iconUrl: e.icon, isActive: e.isActive, sortOrder: e.sortOrder, parentId: null,
      description: tag('Cas limite du jeu de test local.'), createdAt: at(-60, 8), updatedAt: at(-60, 8) });
  }
  const cat = (slug: string) => {
    const id = categoryIds[slug];
    if (!id) throw new Error(`Catégorie inconnue dans le plan : ${slug}`);
    return id;
  };

  // ─── Comptes, profils ──────────────────────────────────────────────────────
  const addPerson = (role: UserRoleValue, s: PersonSpec, extra: { firstName: string; permissions?: Permission[]; adminTitle?: string }) => {
    const email = qaEmail(role, s.n);
    const id = userId(role, s.n);
    const createdAt = at(s.createdDays, 9);
    plan.users.push({
      id, email, role, status: s.status, phone: s.phone ?? null,
      permissions: extra.permissions ?? [], adminTitle: extra.adminTitle ?? null,
      mfaEnabled: false, mfaSecret: null, mfaTotpEnabledAt: null, mfaTotpLastStep: null,
      lastLoginAt: s.lastLoginDays !== undefined ? at(s.lastLoginDays, 18) : null,
      loginAttempts: s.locked ? 5 : 0, lockedUntil: s.locked ? at(2, 0) : null,
      createdAt, updatedAt: createdAt, deletedAt: s.deleted ? at(-10, 12) : null,
    });
    plan.profiles.push({
      id: qaId(`profile/${email}`), userId: id, firstName: extra.firstName, lastName: s.variant,
      bio: role === 'admin' ? null : tag(`Profil fictif « ${s.variant} » du banc d'essai local.`),
      avatarUrl: null,
      idCardUrl: s.idCard ? `${FAKE_FILE_BASE}/kyc/${role}-${nn(s.n)}.png` : null,
      idVerified: role === 'admin' ? true : Boolean(s.verified),
      idVerifiedAt: s.verified ? at(s.createdDays + 2, 11) : null,
      idVerifiedBy: s.verified ? A(TEAM_KYC) : null,
      dateOfBirth: role === 'admin' ? null : new Date(Date.UTC(1980 + (s.n % 20), s.n % 12, 1 + s.n)),
      city: s.city === undefined ? null : s.city, country: s.country ?? 'CI',
      address: s.address ? tag(`Adresse fictive ${s.n}, quartier de test`) : null,
      latitude: s.lat ?? null, longitude: s.lng ?? null,
      createdAt, updatedAt: createdAt,
    });
    plan.accounts.push({ email, role, status: s.status, variant: s.variant, canLogin: s.status === 'active' && !s.deleted && !s.locked });
    return id;
  };

  for (const s of CLIENTS) addPerson('client', s, { firstName: tag(`Client ${nn(s.n)}`) });
  for (const s of PROVIDERS) {
    const id = addPerson('provider', s, { firstName: tag(`Prestataire ${nn(s.n)}`) });
    const createdAt = at(s.createdDays, 9);
    plan.providerProfiles.push({
      id: qaId(`provider-profile/${qaEmail('provider', s.n)}`), userId: id,
      businessName: tag(s.business), yearsExperience: s.years,
      hourlyRate: s.hourlyRate ?? null, dailyRate: s.dailyRate ?? null, currency: 'XOF',
      radiusKm: s.radiusKm ?? 10, isAvailable: s.available ?? true,
      ratingAverage: 0, ratingCount: 0, completedJobs: 0, // recalculés plus bas à partir des avis et missions
      bioPro: tag(`${s.business} : prestataire fictif (${s.variant}).`), isPremium: Boolean(s.premium),
      createdAt, updatedAt: createdAt,
    });
  }
  for (const t of TEAM) {
    const spec: PersonSpec = { n: t.n, status: t.status, variant: t.label, createdDays: -60, deleted: t.deleted, lastLoginDays: t.status === 'active' ? -1 : undefined };
    addPerson('admin', spec, { firstName: tag(`Équipe ${nn(t.n)}`), permissions: t.permissions, adminTitle: tag(t.label) });
  }

  // ─── Services ──────────────────────────────────────────────────────────────
  const PRICE_TYPES = ['hourly', 'fixed', 'daily'] as const;
  const serviceIds: Record<string, string> = {};
  const servicePrice: Record<string, number | null> = {};
  const serviceKey = (p: number, slug: string) => `${nn(p)}/${slug}`;
  let index = 0;
  const addService = (p: number, slug: string, opts: { active?: boolean; noPrice?: boolean; title?: string } = {}) => {
    const priceType = PRICE_TYPES[index % 3];
    const price = opts.noPrice ? null
      : priceType === 'hourly' ? 5000 + (index % 5) * 2500
        : priceType === 'fixed' ? 15000 + (index % 7) * 5000
          : 30000 + (index % 4) * 7500;
    index += 1;
    const id = qaId(`service/${serviceKey(p, slug)}`);
    const name = categoryNames[slug] ?? slug;
    // Une heure après l'inscription du prestataire (jamais dans le futur, même pour un inscrit d'hier).
    const createdAt = at(PROVIDERS[p - 1].createdDays, 10);
    plan.services.push({
      id, providerId: P(p), categoryId: cat(slug),
      title: opts.title ?? tag(`${name} par le prestataire ${nn(p)}`),
      description: tag(`Prestation fictive (${name}) proposée sur le banc d'essai local. Déplacement dans un rayon de ${PROVIDERS[p - 1].radiusKm ?? 10} km.`),
      priceType, price, isActive: opts.active ?? true, createdAt, updatedAt: createdAt,
    });
    serviceIds[serviceKey(p, slug)] = id;
    servicePrice[serviceKey(p, slug)] = price;
  };
  for (const [p, slugs] of Object.entries(SERVICES_BY_PROVIDER)) for (const slug of slugs) addService(Number(p), slug);
  addService(1, 'batiment', { active: false, title: tag('Service désactivé (inactif)') });
  addService(4, 'emploi', { noPrice: true, title: tag('Service sans prix (réservation impossible)') });
  addService(13, `${QA_SLUG_PREFIX}categorie-inactive`, { title: tag('Service dans une catégorie inactive') });
  const svc = (p: number, slug: string) => {
    const id = serviceIds[serviceKey(p, slug)];
    if (!id) throw new Error(`Service inconnu dans le plan : ${serviceKey(p, slug)}`);
    return id;
  };

  // ─── Réservations : chaque statut réel et chaque transition significative ───
  interface BookingSpec {
    key: string; status: BookingStatusValue; client: string; provider: number; slug: string;
    createdDays: number; scheduledDays: number; description: string;
    started?: boolean; completed?: boolean; validatedDays?: number; cancellationReason?: string; withAddress?: boolean;
  }
  const bookingIds: Record<string, string> = {};
  const bookingInfo: Record<string, { client: string; provider: string; amount: number; validatedAt: Date | null; createdAt: Date; status: BookingStatusValue }> = {};
  const addBooking = (b: BookingSpec) => {
    const id = qaId(`booking/${b.key}`);
    const createdAt = b.createdDays === 0 ? today() : at(b.createdDays, 9);
    const scheduledAt = at(b.scheduledDays, 10);
    const startedAt = b.started ? scheduledAt : null;
    const completedAt = b.completed ? new Date(scheduledAt.getTime() + 2 * HOUR) : null;
    const validatedAt = b.validatedDays !== undefined ? at(b.validatedDays, 12) : null;
    const amount = servicePrice[serviceKey(b.provider, b.slug)] ?? 0;
    const updatedAt = [createdAt, startedAt, completedAt, validatedAt].filter((d): d is Date => d !== null)
      .reduce((a, d) => (d > a ? d : a), createdAt);
    const withAddr = b.withAddress ?? b.client === C(1);
    plan.bookings.push({
      id, clientId: b.client, providerId: P(b.provider), serviceId: svc(b.provider, b.slug), status: b.status,
      description: tag(b.description), scheduledAt, startedAt, completedAt, validatedAt,
      clientLat: withAddr ? 5.3237 : null, clientLng: withAddr ? -4.0179 : null,
      clientAddress: withAddr ? tag('Adresse fictive 1, quartier de test') : null,
      amount, currency: 'XOF', commissionRate: COMMISSION_RATE, commissionAmt: Math.round(amount * COMMISSION_RATE) / 100,
      notes: null, cancellationReason: b.cancellationReason ? tag(b.cancellationReason) : null,
      createdAt, updatedAt,
    });
    bookingIds[b.key] = id;
    bookingInfo[b.key] = { client: b.client, provider: P(b.provider), amount, validatedAt, createdAt, status: b.status };
  };
  const BOOKINGS: BookingSpec[] = [
    { key: 'pending-futur-a', status: 'pending', client: C(1), provider: 1, slug: 'plomberie', createdDays: 0, scheduledDays: 3, description: 'Demande en attente créée aujourd\'hui (fuite sous l\'évier).' },
    { key: 'pending-futur-b', status: 'pending', client: C(2), provider: 1, slug: 'electricite', createdDays: -1, scheduledDays: 4, description: 'Deuxième demande en attente (prise à remplacer).' },
    { key: 'pending-perimee', status: 'pending', client: C(1), provider: 13, slug: 'menuiserie', createdDays: -6, scheduledDays: -2, description: 'Demande en attente dont la date est passée.' },
    { key: 'pending-prestataire-suspendu', status: 'pending', client: C(2), provider: 7, slug: 'taxi', createdDays: -9, scheduledDays: 2, description: 'Demande en attente vers un prestataire suspendu.' },
    { key: 'accepted', status: 'accepted', client: C(1), provider: 14, slug: 'chauffeur-prive', createdDays: -3, scheduledDays: 2, description: 'Réservation acceptée par le prestataire.' },
    { key: 'rejected', status: 'rejected', client: C(2), provider: 10, slug: 'coiffeur', createdDays: -12, scheduledDays: -5, description: 'Réservation refusée par le prestataire.' },
    { key: 'in-progress', status: 'in_progress', client: C(1), provider: 16, slug: 'menage-domicile', createdDays: -2, scheduledDays: -1, started: true, description: 'Mission en cours.' },
    { key: 'completed', status: 'completed', client: C(2), provider: 15, slug: 'soutien-scolaire', createdDays: -8, scheduledDays: -2, started: true, completed: true, description: 'Mission terminée, en attente de validation du client.' },
    { key: 'validated-01', status: 'validated', client: C(1), provider: 1, slug: 'peinture', createdDays: -40, scheduledDays: -37, started: true, completed: true, validatedDays: -36, description: 'Mission validée (paiement libéré, retrait payé).' },
    { key: 'validated-02', status: 'validated', client: C(2), provider: 10, slug: 'esthetique', createdDays: -33, scheduledDays: -31, started: true, completed: true, validatedDays: -30, description: 'Mission validée (retrait approuvé).' },
    { key: 'validated-03', status: 'validated', client: C(1), provider: 11, slug: 'dev-web', createdDays: -25, scheduledDays: -22, started: true, completed: true, validatedDays: -21, description: 'Mission validée (solde disponible au retrait).' },
    { key: 'validated-04', status: 'validated', client: C(2), provider: 17, slug: 'mecanicien', createdDays: -18, scheduledDays: -16, started: true, completed: true, validatedDays: -15, description: 'Mission validée (retrait en attente).' },
    { key: 'validated-05', status: 'validated', client: C(1), provider: 14, slug: 'livraison', createdDays: -50, scheduledDays: -48, started: true, completed: true, validatedDays: -47, description: 'Mission validée du mois précédent (retrait refusé).' },
    { key: 'validated-06', status: 'validated', client: C(2), provider: 15, slug: 'coaching', createdDays: -11, scheduledDays: -9, started: true, completed: true, validatedDays: -8, description: 'Mission validée sans paiement enregistré.' },
    { key: 'validated-07', status: 'validated', client: C(1), provider: 1, slug: 'maconnerie', createdDays: -55, scheduledDays: -53, started: true, completed: true, validatedDays: -52, description: 'Mission validée ancienne (avis publié).' },
    { key: 'validated-08', status: 'validated', client: C(2), provider: 13, slug: 'climatisation', createdDays: -45, scheduledDays: -43, started: true, completed: true, validatedDays: -42, description: 'Mission validée sans avis (le client peut en laisser un).' },
    { key: 'cancelled-client', status: 'cancelled', client: C(1), provider: 16, slug: 'nettoyage', createdDays: -14, scheduledDays: -10, description: 'Réservation annulée par le client.', cancellationReason: 'Empêchement du client, rendez-vous annulé.' },
    { key: 'cancelled-provider', status: 'cancelled', client: C(2), provider: 11, slug: 'reparation-pc', createdDays: -20, scheduledDays: -17, description: 'Réservation annulée par le prestataire.', cancellationReason: 'Le prestataire n\'est plus disponible à cette date.' },
    { key: 'cancelled-dispute', status: 'cancelled', client: C(1), provider: 17, slug: 'reparation-telephone', createdDays: -28, scheduledDays: -26, started: true, completed: true, description: 'Litige arbitré en faveur du client.', cancellationReason: 'Litige : remboursement accordé au client après arbitrage.' },
    { key: 'cancelled-refund', status: 'cancelled', client: C(2), provider: 10, slug: 'maquillage', createdDays: -22, scheduledDays: -19, description: 'Réservation annulée par remboursement.', cancellationReason: 'Remboursement' },
    { key: 'disputed-open', status: 'disputed', client: C(1), provider: 14, slug: 'demenagement', createdDays: -7, scheduledDays: -4, started: true, completed: true, description: 'Litige ouvert, en attente d\'arbitrage.' },
    { key: 'disputed-resolved-validated', status: 'validated', client: C(2), provider: 16, slug: 'pressing', createdDays: -30, scheduledDays: -28, started: true, completed: true, validatedDays: -25, description: 'Litige arbitré : mission validée.' },
  ];
  for (const b of BOOKINGS) addBooking(b);
  if (reused) {
    const R: BookingSpec[] = [
      { key: 'reused-pending', status: 'pending', client: reused, provider: 13, slug: 'carrelage', createdDays: -1, scheduledDays: 6, description: 'Demande en attente du compte QA existant.', withAddress: false },
      { key: 'reused-accepted', status: 'accepted', client: reused, provider: 10, slug: 'massage', createdDays: -2, scheduledDays: 5, description: 'Réservation acceptée du compte QA existant.', withAddress: false },
      { key: 'reused-completed', status: 'completed', client: reused, provider: 17, slug: 'maintenance-info', createdDays: -5, scheduledDays: -2, started: true, completed: true, description: 'Mission terminée à valider par le compte QA existant.', withAddress: false },
      { key: 'reused-validated', status: 'validated', client: reused, provider: 11, slug: 'informatique', createdDays: -15, scheduledDays: -12, started: true, completed: true, validatedDays: -11, description: 'Mission validée sans avis (avis possible).', withAddress: false },
    ];
    for (const b of R) addBooking(b);
  }
  const bk = (key: string) => {
    const id = bookingIds[key];
    if (!id) throw new Error(`Réservation inconnue dans le plan : ${key}`);
    return id;
  };

  // ─── Retraits puis transactions (statuts et moyens de paiement) ────────────
  const net = (amount: number) => amount - Math.round(amount * COMMISSION_RATE) / 100;
  const payoutSpecs = [
    { key: 'paid', status: 'paid', provider: 1, booking: 'validated-01', method: 'wave', createdDays: -34, processedDays: -33 },
    { key: 'approved', status: 'approved', provider: 10, booking: 'validated-02', method: 'orange_money', createdDays: -28, processedDays: -27 },
    { key: 'pending', status: 'pending', provider: 17, booking: 'validated-04', method: 'wave', createdDays: -13 },
    { key: 'rejected', status: 'rejected', provider: 14, booking: 'validated-05', method: 'bank_transfer', createdDays: -45, processedDays: -44 },
  ] as const;
  const payoutIds: Record<string, string> = {};
  for (const p of payoutSpecs) {
    const id = qaId(`payout/${p.key}`);
    const createdAt = at(p.createdDays, 15);
    const processedAt = 'processedDays' in p ? at(p.processedDays, 11) : null;
    plan.payouts.push({
      id, providerId: P(p.provider), amount: net(bookingInfo[p.booking].amount), currency: 'XOF', method: p.method,
      destination: tag('Compte de paiement fictif'), status: p.status, reference: `qa-test-po-${p.key}`,
      note: tag(p.status === 'rejected' ? 'Retrait refusé : coordonnées incomplètes.' : `Retrait ${p.status} du jeu de test.`),
      processedBy: p.status === 'pending' ? null : A(TEAM_PAYMENT), processedAt,
      createdAt, updatedAt: processedAt ?? createdAt,
    });
    if (p.status !== 'rejected') payoutIds[p.booking] = id; // un retrait refusé libère ses transactions
  }
  const txSpecs: Array<{ booking: string; method: Prisma.TransactionCreateManyInput['method']; status: Prisma.TransactionCreateManyInput['status']; released?: boolean }> = [
    { booking: 'validated-01', method: 'wave', status: 'completed', released: true },
    { booking: 'validated-02', method: 'orange_money', status: 'completed', released: true },
    { booking: 'validated-03', method: 'free_money', status: 'completed', released: true },
    { booking: 'validated-04', method: 'wave', status: 'completed', released: true },
    { booking: 'validated-05', method: 'cash', status: 'completed', released: true },
    { booking: 'completed', method: 'mtn_momo', status: 'completed' },
    { booking: 'disputed-open', method: 'cash', status: 'completed' },
    { booking: 'accepted', method: 'cash', status: 'pending' },
    { booking: 'in-progress', method: 'bank_transfer', status: 'processing' },
    { booking: 'cancelled-provider', method: 'wave', status: 'failed' },
    { booking: 'cancelled-refund', method: 'orange_money', status: 'refunded' },
  ];
  txSpecs.forEach((t, i) => {
    const b = bookingInfo[t.booking];
    const commission = Math.round(b.amount * COMMISSION_RATE) / 100;
    const createdAt = new Date(b.createdAt.getTime() + HOUR);
    const paid = t.status === 'completed' || t.status === 'refunded';
    plan.transactions.push({
      id: qaId(`transaction/${t.booking}`), bookingId: bk(t.booking), payerId: b.client, payeeId: b.provider,
      amount: b.amount, commission, netAmount: b.amount - commission, currency: 'XOF', method: t.method, status: t.status,
      externalRef: `qa-test-txn-${nn(i + 1)}`, externalStatus: 'QA_TEST',
      metadata: { provider: 'qa-test', note: tag('Paiement fictif : aucun prestataire de paiement appelé.') },
      paidAt: paid ? createdAt : null, releasedAt: t.released ? b.validatedAt : null,
      payoutId: payoutIds[t.booking] ?? null, createdAt, updatedAt: b.validatedAt ?? createdAt,
    });
  });

  // ─── Avis : chaque état de modération, notes 1 à 5 ─────────────────────────
  const reviewSpecs = [
    { booking: 'validated-01', rating: 5, state: 'published', comment: 'Travail impeccable, ponctuel et soigné. Je recommande vivement ce prestataire.', response: 'Merci beaucoup pour votre confiance !' },
    { booking: 'validated-02', rating: 4, state: 'published', comment: 'Très bon accueil et prestation de qualité, un peu d\'attente.' },
    { booking: 'validated-03', rating: 3, state: 'pending', comment: 'Correct dans l\'ensemble, délais à améliorer.' },
    { booking: 'validated-04', rating: 1, state: 'rejected', comment: 'Avis refusé par la modération (propos hors sujet).', flagReason: 'Propos hors sujet ou injurieux.' },
    { booking: 'validated-05', rating: 2, state: 'published', comment: 'Bof.' },
    { booking: 'validated-06', rating: 5, state: 'pending', comment: 'Excellent coach, patient et pédagogue. Merci !' },
    { booking: 'completed', rating: 4, state: 'pending', comment: 'Bonne séance, à confirmer après validation.' },
    { booking: 'disputed-resolved-validated', rating: 3, state: 'published', comment: 'Litige réglé correctement par l\'équipe, prestation moyenne.', response: 'Nous avons tenu compte de vos remarques.' },
    { booking: 'validated-07', rating: 4, state: 'published', comment: 'Maçonnerie solide et chantier laissé propre à la fin.' },
  ] as const;
  for (const r of reviewSpecs) {
    const b = bookingInfo[r.booking];
    const createdAt = new Date((b.validatedAt ?? b.createdAt).getTime() + 3 * HOUR);
    const moderated = r.state !== 'pending';
    const approvedAt = moderated ? new Date(createdAt.getTime() + DAY) : null;
    const response = 'response' in r ? tag(r.response) : null;
    plan.reviews.push({
      id: qaId(`review/${r.booking}`), bookingId: bk(r.booking), reviewerId: b.client, reviewedId: b.provider, rating: r.rating,
      comment: tag(r.comment), isApproved: r.state === 'published', approvedBy: moderated ? A(TEAM_MODERATOR) : null, approvedAt,
      isFlagged: r.state === 'rejected', flagReason: 'flagReason' in r ? tag(r.flagReason) : null, aiScore: null,
      response, responseAt: response ? new Date(createdAt.getTime() + 2 * DAY) : null,
      createdAt, updatedAt: response ? new Date(createdAt.getTime() + 2 * DAY) : (approvedAt ?? createdAt),
    });
  }

  // Note moyenne et nombre d'avis = avis publiés (même règle que recomputeProviderRating) ; missions = validées.
  for (const pp of plan.providerProfiles) {
    const published = plan.reviews.filter((r) => r.reviewedId === pp.userId && r.isApproved);
    pp.ratingCount = published.length;
    pp.ratingAverage = published.length ? Math.round((published.reduce((s, r) => s + r.rating, 0) / published.length) * 100) / 100 : 0;
    pp.completedJobs = plan.bookings.filter((b) => b.providerId === pp.userId && b.status === 'validated').length;
  }

  // ─── Signalements et litiges : 4 statuts, 6 motifs, avec et sans réservation ──
  const reportSpecs: Array<{ key: string; reporter: string; reported: string; booking?: string; reason: Prisma.ReportCreateManyInput['reason']; status: Prisma.ReportCreateManyInput['status']; days: number; description: string }> = [
    { key: 'dispute-open', reporter: C(1), reported: P(14), booking: 'disputed-open', reason: 'no_show', status: 'pending', days: -3, description: 'Litige : le prestataire n\'a pas terminé le déménagement.' },
    { key: 'dispute-resolved-validated', reporter: C(2), reported: P(16), booking: 'disputed-resolved-validated', reason: 'other', status: 'resolved', days: -27, description: 'Litige : désaccord sur la qualité du repassage.' },
    { key: 'dispute-resolved-cancelled', reporter: C(1), reported: P(17), booking: 'cancelled-dispute', reason: 'inappropriate', status: 'resolved', days: -25, description: 'Litige : comportement inapproprié pendant l\'intervention.' },
    { key: 'fake-profile', reporter: C(2), reported: P(6), reason: 'fake_profile', status: 'pending', days: -5, description: 'Signalement : profil suspect, photos incohérentes.' },
    { key: 'fraud', reporter: C(1), reported: P(8), reason: 'fraud', status: 'reviewed', days: -16, description: 'Signalement : demande de paiement hors plateforme.' },
    { key: 'harassment', reporter: P(10), reported: C(2), booking: 'rejected', reason: 'harassment', status: 'dismissed', days: -11, description: 'Signalement : messages insistants après le refus.' },
    { key: 'other', reporter: P(1), reported: C(7), reason: 'other', status: 'pending', days: -1, description: 'Signalement : coordonnées erronées fournies par le client.' },
  ];
  for (const r of reportSpecs) {
    const createdAt = at(r.days, 14);
    const closed = r.status === 'resolved' || r.status === 'dismissed';
    plan.reports.push({
      id: qaId(`report/${r.key}`), reporterId: r.reporter, reportedId: r.reported, bookingId: r.booking ? bk(r.booking) : null,
      reason: r.reason, description: tag(r.description), status: r.status,
      resolvedBy: closed ? A(TEAM_MODERATOR) : null, resolvedAt: closed ? new Date(createdAt.getTime() + DAY) : null,
      createdAt, updatedAt: closed ? new Date(createdAt.getTime() + DAY) : createdAt,
    });
  }

  // ─── Positions (mission en cours) ──────────────────────────────────────────
  [[5.3363, -4.0890], [5.3301, -4.0601], [5.3255, -4.0302]].forEach(([lat, lng], i) => {
    plan.locations.push({
      id: qaId(`location/in-progress/${i + 1}`), userId: P(16), bookingId: bk('in-progress'), latitude: lat, longitude: lng,
      accuracy: 12.5, heading: 90, speed: 8.5, recordedAt: at(-1, 9, 10 + i * 10),
    });
  });

  // ─── Notifications : les 16 types, lues et non lues ────────────────────────
  const notif = (key: string, to: string, type: string, title: string, body: string, link: string, data: Record<string, string>, days: number, read: boolean) => {
    const createdAt = at(days, 16);
    plan.notifications.push({
      id: qaId(`notification/${key}`), userId: to, type, title: tag(title), body: tag(body), data: { ...data, link },
      isRead: read, readAt: read ? new Date(createdAt.getTime() + HOUR) : null, createdAt,
    });
  };
  const bl = (key: string) => `/bookings/${bk(key)}`;
  notif('booking-created', P(1), 'booking.created', 'Nouvelle demande de réservation', 'Un client vous a envoyé une demande.', bl('pending-futur-a'), { bookingId: bk('pending-futur-a'), status: 'pending' }, -1, false);
  notif('booking-accepted', C(1), 'booking.accepted', 'Réservation acceptée', 'Le prestataire a accepté votre demande.', bl('accepted'), { bookingId: bk('accepted'), status: 'accepted' }, -2, true);
  notif('booking-rejected', C(2), 'booking.rejected', 'Réservation refusée', 'Le prestataire n\'est pas disponible.', bl('rejected'), { bookingId: bk('rejected'), status: 'rejected' }, -11, true);
  notif('booking-started', C(1), 'booking.started', 'Mission démarrée', 'Le prestataire a démarré la mission.', bl('in-progress'), { bookingId: bk('in-progress'), status: 'in_progress' }, -1, false);
  notif('booking-completed', C(2), 'booking.completed', 'Mission terminée', 'Confirmez la réalisation ou signalez un problème.', bl('completed'), { bookingId: bk('completed'), status: 'completed' }, -2, false);
  notif('booking-validated', P(1), 'booking.validated', 'Mission validée', 'Le client a confirmé la réalisation.', bl('validated-01'), { bookingId: bk('validated-01'), status: 'validated' }, -36, true);
  notif('booking-cancelled', P(16), 'booking.cancelled', 'Réservation annulée', 'La réservation a été annulée.', bl('cancelled-client'), { bookingId: bk('cancelled-client'), status: 'cancelled' }, -13, true);
  notif('booking-disputed', P(14), 'booking.disputed', 'Problème signalé', 'Le client a signalé un problème.', bl('disputed-open'), { bookingId: bk('disputed-open'), status: 'disputed' }, -3, false);
  notif('dispute-resolved-client', C(2), 'booking.dispute_resolved', 'Litige arbitré', 'L\'équipe a rendu sa décision.', bl('disputed-resolved-validated'), { bookingId: bk('disputed-resolved-validated'), status: 'validated' }, -25, true);
  notif('dispute-resolved-provider', P(16), 'booking.dispute_resolved', 'Litige arbitré', 'L\'équipe a rendu sa décision.', bl('disputed-resolved-validated'), { bookingId: bk('disputed-resolved-validated'), status: 'validated' }, -25, false);
  notif('review-published', C(1), 'review.published', 'Avis publié', 'Votre avis est en ligne.', '/bookings', { reviewId: qaId('review/validated-01') }, -35, true);
  notif('review-received', P(1), 'review.received', 'Nouvel avis reçu', 'Un client a laissé un avis.', '/profile', { reviewId: qaId('review/validated-01') }, -35, false);
  notif('review-rejected', C(2), 'review.rejected', 'Avis refusé', 'Votre avis ne respecte pas les règles.', '/bookings', { reviewId: qaId('review/validated-04') }, -14, false);
  notif('report-created-moderator', A(TEAM_MODERATOR), 'report.created', 'Litige sur une réservation', 'Un client a signalé un problème.', '/reports', { reportId: qaId('report/dispute-open'), bookingId: bk('disputed-open') }, -3, false);
  notif('report-created-support', A(TEAM_SUPPORT_MANAGER), 'report.created', 'Nouveau signalement', 'Un profil a été signalé.', '/reports', { reportId: qaId('report/fake-profile') }, -5, true);
  notif('report-updated', C(1), 'report.updated', 'Signalement examiné', 'Votre signalement est en cours d\'examen.', '/bookings', { reportId: qaId('report/fraud') }, -15, true);
  notif('kyc-approved', P(1), 'kyc.approved', 'Identité vérifiée', 'Votre pièce d\'identité a été validée.', '/profile', {}, -55, true);
  notif('kyc-rejected', P(6), 'kyc.rejected', 'Pièce refusée', 'Votre pièce d\'identité n\'a pas pu être validée.', '/profile', {}, -18, false);
  if (reused) {
    notif('reused-accepted', reused, 'booking.accepted', 'Réservation acceptée', 'Le prestataire a accepté votre demande.', bl('reused-accepted'), { bookingId: bk('reused-accepted'), status: 'accepted' }, -1, false);
    notif('reused-completed', reused, 'booking.completed', 'Mission terminée', 'Confirmez la réalisation ou signalez un problème.', bl('reused-completed'), { bookingId: bk('reused-completed'), status: 'completed' }, -2, false);
  }

  // ─── Demandes de contact : 5 statuts, visiteur et connecté ─────────────────
  const contactSpecs: Array<{ key: string; status: Prisma.ContactRequestCreateManyInput['status']; email: string; user: string | null; first: string; last: string; days: number; subject: string; answered?: boolean }> = [
    { key: 'new-visitor', status: 'new', email: qaEmail('visitor', 1), user: null, first: 'Visiteur 01', last: 'Anonyme', days: -1, subject: 'Question sur les tarifs' },
    { key: 'read-client', status: 'read', email: qaEmail('client', 1), user: C(1), first: 'Client 01', last: 'Actif complet', days: -4, subject: 'Modifier une réservation' },
    { key: 'answered-provider', status: 'answered', email: qaEmail('provider', 3), user: P(3), first: 'Prestataire 03', last: 'KYC en attente', days: -6, subject: 'Délai de vérification de ma pièce', answered: true },
    { key: 'done-visitor', status: 'done', email: qaEmail('visitor', 2), user: null, first: 'Visiteur 02', last: 'Anonyme', days: -12, subject: 'Partenariat', answered: true },
    { key: 'closed-client', status: 'closed', email: qaEmail('client', 2), user: C(2), first: 'Client 02', last: 'Actif minimal', days: -20, subject: 'Remboursement', answered: true },
    { key: 'new-provider-today', status: 'new', email: qaEmail('provider', 4), user: P(4), first: 'Prestataire 04', last: 'Sans pièce', days: 0, subject: 'Comment ajouter un service ?' },
  ];
  contactSpecs.forEach((c, i) => {
    const createdAt = c.days === 0 ? today() : at(c.days, 11);
    const handled = c.status !== 'new';
    const handledAt = handled ? new Date(createdAt.getTime() + 2 * HOUR) : null;
    plan.contactRequests.push({
      id: qaId(`contact/${c.key}`), userId: c.user, firstName: tag(c.first), lastName: c.last, email: c.email,
      phone: `+9990000020${i + 1}`, countryCode: QA_COUNTRY_ACTIVE, subject: tag(c.subject),
      message: tag(`Message fictif du jeu de test : ${c.subject.toLowerCase()}.`), status: c.status,
      adminResponse: c.answered ? tag('Réponse fictive de l\'équipe support.') : null,
      handledBy: handled ? A(TEAM_SUPPORT) : null, handledAt, closedAt: c.status === 'closed' ? handledAt : null,
      createdAt, updatedAt: handledAt ?? createdAt,
    });
  });

  // ─── Journal (connexions + actions de l'équipe de TEST sur des données de test) ──
  const audit = (key: string, user: string, action: string, entity: string | null, entityId: string | null, days: number, newData: Prisma.InputJsonValue, oldData?: Prisma.InputJsonValue) => {
    plan.auditLogs.push({
      id: qaId(`audit/${key}`), userId: user, action, entity, entityId, oldData: oldData ?? undefined, newData,
      ipAddress: ip(10 + (plan.auditLogs.length % 200)), userAgent: tag('Navigateur fictif (banc local)'), createdAt: at(days, 13, plan.auditLogs.length % 60),
    });
  };
  audit('login-c01-a', C(1), 'auth.login.success', 'user', C(1), -1, { method: 'password', result: 'success' });
  audit('login-c01-b', C(1), 'auth.login.success', 'user', C(1), -6, { method: 'password', result: 'success' });
  audit('login-p01', P(1), 'auth.login.success', 'user', P(1), -1, { method: 'password', result: 'success' });
  audit('login-a01', A(TEAM_ADMIN), 'auth.login.success', 'user', A(TEAM_ADMIN), -1, { method: 'password', result: 'success' });
  for (let i = 1; i <= 5; i += 1) audit(`login-failed-c07-${i}`, C(7), 'auth.login.failed', 'user', C(7), -1, { attempts: i, locked: i >= 5 });
  audit('kyc-approve-p01', A(TEAM_KYC), 'admin.user.verify_id', 'user', P(1), -55, { approved: true, result: 'success' }, { idVerified: false });
  audit('kyc-reject-p06', A(TEAM_KYC), 'admin.user.verify_id', 'user', P(6), -18, { approved: false, result: 'success' }, { idVerified: false });
  audit('status-c04', A(TEAM_ADMIN), 'admin.user.status', 'user', C(4), -20, { status: 'suspended', result: 'success' }, { status: 'active' });
  audit('status-c05', A(TEAM_ADMIN), 'admin.user.status', 'user', C(5), -19, { status: 'banned', result: 'success' }, { status: 'active' });
  audit('status-p07', A(TEAM_ADMIN), 'admin.user.status', 'user', P(7), -8, { status: 'suspended', result: 'success' }, { status: 'active' });
  audit('status-p08', A(TEAM_ADMIN), 'admin.user.status', 'user', P(8), -16, { status: 'banned', result: 'success' }, { status: 'active' });
  audit('review-approve', A(TEAM_MODERATOR), 'admin.review.approve', 'review', qaId('review/validated-01'), -35, { result: 'success' }, { isApproved: false });
  audit('review-reject', A(TEAM_MODERATOR), 'admin.review.reject', 'review', qaId('review/validated-04'), -14, { result: 'success' }, { isApproved: false });
  audit('report-reviewed', A(TEAM_MODERATOR), 'admin.report.status', 'report', qaId('report/fraud'), -15, { status: 'reviewed', result: 'success' }, { status: 'pending' });
  audit('report-dismissed', A(TEAM_MODERATOR), 'admin.report.status', 'report', qaId('report/harassment'), -10, { status: 'dismissed', result: 'success' }, { status: 'pending' });
  audit('dispute-validate', A(TEAM_ADMIN), 'admin.booking.resolve_dispute', 'booking', bk('disputed-resolved-validated'), -25, { decision: 'validate', result: 'success' }, { status: 'disputed' });
  audit('dispute-cancel', A(TEAM_ADMIN), 'admin.booking.resolve_dispute', 'booking', bk('cancelled-dispute'), -24, { decision: 'cancel', result: 'success' }, { status: 'disputed' });
  audit('contact-answered', A(TEAM_SUPPORT), 'admin.contact.status', 'contact_request', qaId('contact/answered-provider'), -6, { status: 'answered', result: 'success' }, { status: 'new' });
  audit('page-create', A(TEAM_MARKETING), 'admin.content.page.create', 'content_page', qaId('page/publiee/fr'), -30, { result: 'success' });
  audit('export-users', A(TEAM_ACCOUNTING), 'admin.export', null, null, -9, { kind: 'users', format: 'csv', result: 'success' });
  audit('refund', A(TEAM_PAYMENT), 'transaction.refund', 'transaction', qaId('transaction/cancelled-refund'), -18, { result: 'success' }, { status: 'completed' });
  audit('payout-request', P(1), 'payout.request', 'payout', qaId('payout/paid'), -34, { result: 'success' });

  // ─── Sessions : actives et expirée, empreinte factice inutilisable ─────────
  const session = (key: string, user: string, createdDays: number, expiresDays: number) => {
    const createdAt = at(createdDays, 8);
    plan.sessions.push({
      id: qaId(`session/${key}`), userId: user, refreshHash: `qa-test-inutilisable-${key}`,
      deviceInfo: tag('Navigateur fictif (banc local)'), ipAddress: ip(100 + plan.sessions.length), country: 'CI', city: 'Abidjan',
      expiresAt: at(expiresDays, 8), lastUsedAt: createdAt, createdAt,
    });
  };
  session('c01-active', C(1), -1, 29);
  session('c01-expired', C(1), -40, -10);
  session('p01-active', P(1), -1, 29);
  session('a01-active', A(TEAM_ADMIN), -1, 29);

  // ─── Contenus administrables ───────────────────────────────────────────────
  const pageStates = [['brouillon', 'draft'], ['publiee', 'published'], ['depubliee', 'unpublished']] as const;
  for (const [slugPart, status] of pageStates) {
    for (const locale of ['fr', 'en'] as const) {
      const createdAt = at(-30, 10);
      const fr = locale === 'fr';
      plan.contentPages.push({
        id: qaId(`page/${slugPart}/${locale}`), slug: `${QA_SLUG_PREFIX}page-${slugPart}`, locale,
        title: tag(fr ? `Page de test (${status})` : `Test page (${status})`),
        summary: tag(fr ? 'Résumé fictif de la page de test.' : 'Fictitious summary of the test page.'),
        body: tag(fr ? 'Contenu **fictif** de la page de test.\n\n- Premier point\n- Second point' : 'Fictitious **content** of the test page.\n\n- First item\n- Second item'),
        status, publishedAt: status === 'draft' ? null : at(-29, 10), updatedById: A(TEAM_MARKETING), createdAt, updatedAt: at(-29, 10),
      });
    }
  }
  pageStates.forEach(([, status], i) => {
    for (const locale of ['fr', 'en'] as const) {
      const fr = locale === 'fr';
      plan.faqItems.push({
        id: qaId(`faq/${status}/${locale}`), locale, category: tag(fr ? 'Questions de test' : 'Test questions'),
        question: tag(fr ? `Question fictive (${status}) ?` : `Fictitious question (${status})?`),
        answer: tag(fr ? 'Réponse fictive du jeu de test.' : 'Fictitious answer from the test data set.'),
        status, sortOrder: 900 + i, updatedById: A(TEAM_MARKETING), createdAt: at(-28, 10), updatedAt: at(-28, 10),
      });
    }
  });
  const announcementSpecs: Array<{ key: string; level: string; status: Prisma.AnnouncementCreateManyInput['status']; start?: number; end?: number; locale?: string; country?: string; link?: boolean; message: string }> = [
    { key: 'info-current', level: 'info', status: 'published', start: -2, end: 30, link: true, message: 'Annonce d\'information en cours (jeu de test local).' },
    { key: 'warning-future', level: 'warning', status: 'published', start: 10, end: 40, locale: 'fr', message: 'Annonce d\'avertissement programmée (future).' },
    { key: 'success-past', level: 'success', status: 'published', start: -20, end: -5, locale: 'en', message: 'Past success announcement (expired window).' },
    { key: 'info-draft', level: 'info', status: 'draft', message: 'Annonce en brouillon.' },
    { key: 'warning-unpublished', level: 'warning', status: 'unpublished', country: QA_COUNTRY_ACTIVE, message: 'Annonce dépubliée réservée au pays fictif.' },
  ];
  announcementSpecs.forEach((a, i) => {
    plan.announcements.push({
      id: qaId(`announcement/${a.key}`), message: tag(a.message), linkUrl: a.link ? '/services' : null, linkLabel: a.link ? tag('Voir les services') : null,
      level: a.level, locale: a.locale ?? null, countryCode: a.country ?? null, status: a.status,
      startsAt: a.start !== undefined ? at(a.start, 0) : null, endsAt: a.end !== undefined ? at(a.end, 0) : null,
      sortOrder: 900 + i, updatedById: A(TEAM_MARKETING), createdAt: at(-21, 10), updatedAt: at(-21, 10),
    });
  });

  // ─── Pays fictifs et paramètres propres au pays fictif (jamais « global ») ──
  plan.countries.push(
    { code: QA_COUNTRY_ACTIVE, name: tag('Pays fictif A'), dialCode: '+999', currency: 'XOF', defaultLocale: 'fr', isActive: true, sortOrder: 900, createdAt: at(-60, 8), updatedAt: at(-60, 8) },
    { code: QA_COUNTRY_INACTIVE, name: tag('Pays fictif B'), dialCode: '+998', currency: 'XOF', defaultLocale: 'en', isActive: false, sortOrder: 901, createdAt: at(-60, 8), updatedAt: at(-60, 8) },
  );
  const settings: Array<[string, Prisma.InputJsonValue]> = [
    ['contact.address', tag('Adresse fictive du pays de test A')],
    ['contact.hours', { fr: tag('Du lundi au vendredi, de 9 h à 17 h'), en: tag('Monday to Friday, 9 am to 5 pm') }],
    ['home.heroTitle', { fr: tag('Titre d\'accueil du pays fictif'), en: tag('Test country home title') }],
    ['home.heroSubtitle', { fr: tag('Sous-titre d\'accueil du pays fictif'), en: tag('Test country home subtitle') }],
  ];
  for (const [key, value] of settings) {
    plan.siteSettings.push({ id: qaId(`setting/${key}/${QA_COUNTRY_ACTIVE}`), key, scope: QA_COUNTRY_ACTIVE, value, updatedById: A(TEAM_MARKETING), createdAt: at(-20, 10), updatedAt: at(-20, 10) });
  }

  // ─── Médiathèque : références factices (aucun envoi vers un service de fichiers) ──
  [1, 2, 3].forEach((i) => {
    plan.mediaAssets.push({
      id: qaId(`media/${i}`), url: `${FAKE_FILE_BASE}/media-${nn(i)}.png`, publicId: `${QA_PUBLIC_ID_PREFIX}media-${nn(i)}`,
      mimeType: 'image/png', bytes: 1024 * i, width: 800, height: 600, alt: tag(`Image fictive ${i}`),
      uploadedById: A(TEAM_MARKETING), deletedAt: i === 3 ? at(-3, 10) : null, createdAt: at(-15 + i, 10),
    });
  });

  return plan;
}

/** Nombre de lignes planifiées par table. */
export function planCounts(plan: SeedPlan): Record<PlanTable, number> {
  return Object.fromEntries(PLAN_TABLES.map((t) => [t, plan[t].length])) as Record<PlanTable, number>;
}
