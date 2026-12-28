/**
 * Filtre du nettoyage : seules les lignes marquées sont supprimées, dans l'ordre des clés
 * étrangères ; refus complet si une ligne marquée est liée à une vraie donnée. L'algorithme est
 * celui du script (moteur en mémoire à la place du SQL) : aucune base contactée.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isMarkedEmail, isMarkedText, qaEmail } from '../../scripts/test-data/marker';
import {
  DELETE_ORDER, HANDLED_TABLES, LINKS, MemoryEngine, type MemoryDb, RULES_BY_TABLE, type Row, SCOPE_RULES,
  analyzeCleanup, applyCleanup, memoryScopeKeys, quoteIdent, scopePredicate,
} from '../../scripts/test-data/scope';
import { PLAN_TABLES, type PlanTable, buildPlan } from '../../scripts/test-data/plan';

describe('marqueurs', () => {
  it.each([
    ['qa.test.client.01@example.com', true],
    ['QA.TEST.Provider.12@EXAMPLE.COM', true],
    ['qa.test.blalinker@example.com', true],
    ['qa.testclient@example.com', false],
    ['x.qa.test.client@example.com', false],
    ['qa.test.client@example.com.evil.org', false],
    ['qa.test.client@sub.example.com', false],
    ['qa.test.client@example.org', false],
    ['proprietaire@blalinker.com', false],
    ['prestataire-b@diagnostic.invalid', false],
    [null, false],
  ])('adresse %j marquée : %s', (value, expected) => {
    expect(isMarkedEmail(value)).toBe(expected);
  });

  it.each([
    ['[TEST QA] Plomberie', true],
    ['[TEST QA]', true],
    [' [TEST QA] espace avant', false],
    ['Plomberie [TEST QA]', false],
    ['[test qa] minuscules', false],
    ['[TEST] ancien marqueur', false],
    [null, false],
  ])('texte %j marqué : %s', (value, expected) => {
    expect(isMarkedText(value)).toBe(expected);
  });

  it('adresses déterministes', () => {
    expect(qaEmail('client', 1)).toBe('qa.test.client.01@example.com');
    expect(qaEmail('provider', 17)).toBe('qa.test.provider.17@example.com');
    expect(() => qaEmail('admin', 0)).toThrow();
    expect(() => qaEmail('admin', 100)).toThrow();
  });
});

describe('SQL du périmètre', () => {
  it('prédicats générés pour chaque table, jamais NULL (coalesce), marqueurs exacts', () => {
    for (const rule of SCOPE_RULES) {
      const sql = scopePredicate(rule.table, 't');
      expect(sql.startsWith('coalesce((')).toBe(true);
      expect(sql.endsWith('), false)')).toBe(true);
    }
    expect(scopePredicate('users', 't')).toBe(`coalesce((lower(t."email") LIKE 'qa.test.%@example.com'), false)`);
    expect(scopePredicate('faq_items', 't')).toBe(`coalesce((left(t."question", 9) = '[TEST QA]'), false)`);
    const bookings = scopePredicate('bookings', 't');
    expect(bookings).toContain(`t."client_id" IN (SELECT r1."id" FROM "users" r1 WHERE coalesce((lower(r1."email") LIKE 'qa.test.%@example.com'), false))`);
    expect(bookings).toContain('FROM "provider_services"');
    expect(scopePredicate('countries', 't')).toContain(`left(t."name", 9) = '[TEST QA]'`);
    expect(scopePredicate('site_settings', 't')).toBe(`coalesce((position('[TEST QA]' in t."value"::text) > 0), false)`);
  });

  it('identifiants SQL validés', () => {
    expect(quoteIdent('users')).toBe('"users"');
    expect(() => quoteIdent('users"; DROP TABLE users; --')).toThrow();
    expect(() => quoteIdent('Users')).toThrow();
  });
});

// ─── Concordance avec le schéma Prisma ──────────────────────────────────────

interface SchemaRelation { table: string; column: string; refTable: string }
function parseSchema(): { tables: Map<string, string>; relations: SchemaRelation[] } {
  const schema = fs.readFileSync(path.resolve(__dirname, '..', '..', 'prisma', 'schema.prisma'), 'utf8');
  const tables = new Map<string, string>();
  const blocks = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)];
  for (const [, model, body] of blocks) tables.set(model, body.match(/@@map\("([^"]+)"\)/)?.[1] ?? model);
  const relations: SchemaRelation[] = [];
  for (const [, model, body] of blocks) {
    const columns = new Map<string, string>();
    for (const line of body.split('\n')) {
      const m = line.match(/^\s*(\w+)\s+\S+/);
      if (m) columns.set(m[1], line.match(/@map\("([^"]+)"\)/)?.[1] ?? m[1]);
    }
    for (const line of body.split('\n')) {
      const m = line.match(/^\s*\w+\s+(\w+)\??\s+@relation\(([^)]*)\)/);
      const fields = m?.[2].match(/fields:\s*\[(\w+)\]/);
      if (m && fields) relations.push({ table: tables.get(model)!, column: columns.get(fields[1])!, refTable: tables.get(m[1])! });
    }
  }
  return { tables, relations };
}

describe('concordance avec prisma/schema.prisma', () => {
  const { tables, relations } = parseSchema();

  it('les tables gérées existent dans le schéma', () => {
    const real = new Set(tables.values());
    expect(HANDLED_TABLES.filter((t) => !real.has(t))).toEqual([]);
  });

  it('LINKS = exactement les clés étrangères du schéma entre tables gérées', () => {
    const handled = new Set(HANDLED_TABLES);
    const fromSchema = relations.filter((r) => handled.has(r.table) && handled.has(r.refTable)).map((r) => `${r.table}.${r.column}->${r.refTable}`).sort();
    expect(LINKS.map((l) => `${l.table}.${l.column}->${l.refTable}`).sort()).toEqual(fromSchema);
  });

  it('toute table du schéma est gérée, ou couverte par le contrôle générique des clés étrangères', () => {
    // Tables prévues par la voie serveur (invitations de l'équipe) : aucune donnée de test n'y est
    // écrite ; à l'exécution, toute ligne qui y référence une donnée de test bloque le nettoyage.
    const GENERIC_CHECK_ONLY = ['admin_invitations'];
    const unhandled = [...tables.values()].filter((t) => !RULES_BY_TABLE[t] && !GENERIC_CHECK_ONLY.includes(t));
    expect(unhandled).toEqual([]);
  });

  it('ordre de suppression : chaque table avant celles qu\'elle référence', () => {
    expect([...DELETE_ORDER].sort()).toEqual([...HANDLED_TABLES].sort());
    for (const l of LINKS) {
      if (l.table === l.refTable) continue;
      expect(`${l.table}:${DELETE_ORDER.indexOf(l.table) < DELETE_ORDER.indexOf(l.refTable)}`).toBe(`${l.table}:true`);
    }
  });
});

// ─── Scénarios de nettoyage en mémoire ──────────────────────────────────────

const U = {
  owner: '00000000-0000-4000-8000-000000000001',
  realClient: '00000000-0000-4000-8000-000000000002',
  realProvider: '00000000-0000-4000-8000-000000000003',
  qaClient: '00000000-0000-4000-8000-000000000011',
  qaProvider: '00000000-0000-4000-8000-000000000012',
  qaAdmin: '00000000-0000-4000-8000-000000000013',
  reused: '00000000-0000-4000-8000-000000000014',
};

function baseDb(): MemoryDb {
  const user = (id: string, email: string, role: string): Row => ({ id, email, role, status: 'active' });
  const profile = (id: string, userId: string): Row => ({ id, user_id: userId, first_name: 'X', id_card_url: null });
  return {
    users: [
      user(U.owner, 'proprietaire@blalinker.test', 'super_admin'), user(U.realClient, 'vrai.client@blalinker.test', 'client'),
      user(U.realProvider, 'vrai.prestataire@blalinker.test', 'provider'), user(U.qaClient, 'qa.test.client.01@example.com', 'client'),
      user(U.qaProvider, 'qa.test.provider.01@example.com', 'provider'), user(U.qaAdmin, 'qa.test.admin.01@example.com', 'admin'),
      user(U.reused, 'qa.test.blalinker@example.com', 'client'),
    ],
    profiles: Object.values(U).map((id, i) => profile(`p-${i}`, id)),
    provider_profiles: [{ id: 'pp-real', user_id: U.realProvider }, { id: 'pp-qa', user_id: U.qaProvider }],
    categories: [
      { id: 'cat-real', name: 'Plomberie', description: null, parent_id: null },
      { id: 'cat-qa-parent', name: 'Bâtiment & Travaux', description: '[TEST QA] Catalogue créé', parent_id: null },
      { id: 'cat-qa-child', name: 'Maçonnerie', description: '[TEST QA] Catalogue créé', parent_id: 'cat-qa-parent' },
      { id: 'cat-qa-empty', name: '[TEST QA] Catégorie sans service', description: null, parent_id: null },
    ],
    provider_services: [
      { id: 's-real', provider_id: U.realProvider, category_id: 'cat-real', title: 'Fuite' },
      { id: 's-qa', provider_id: U.qaProvider, category_id: 'cat-real', title: '[TEST QA] Fuite' },
      { id: 's-qa-child', provider_id: U.qaProvider, category_id: 'cat-qa-child', title: '[TEST QA] Mur' },
    ],
    bookings: [
      { id: 'b-real', client_id: U.realClient, provider_id: U.realProvider, service_id: 's-real', description: 'Vraie réservation' },
      { id: 'b-qa', client_id: U.qaClient, provider_id: U.qaProvider, service_id: 's-qa', description: '[TEST QA] Demande' },
      { id: 'b-reused', client_id: U.reused, provider_id: U.qaProvider, service_id: 's-qa-child', description: '[TEST QA] Compte existant' },
    ],
    payouts: [{ id: 'po-real', provider_id: U.realProvider, note: null }, { id: 'po-qa', provider_id: U.qaProvider, note: '[TEST QA] Retrait' }],
    transactions: [
      { id: 't-real', booking_id: 'b-real', payer_id: U.realClient, payee_id: U.realProvider, payout_id: 'po-real' },
      { id: 't-qa', booking_id: 'b-qa', payer_id: U.qaClient, payee_id: U.qaProvider, payout_id: 'po-qa' },
    ],
    reviews: [
      { id: 'r-real', booking_id: 'b-real', reviewer_id: U.realClient, reviewed_id: U.realProvider, comment: 'Bien' },
      { id: 'r-qa', booking_id: 'b-qa', reviewer_id: U.qaClient, reviewed_id: U.qaProvider, comment: '[TEST QA] Bien' },
    ],
    reports: [
      { id: 'rep-real', reporter_id: U.realClient, reported_id: U.realProvider, booking_id: 'b-real', description: 'Retard' },
      { id: 'rep-qa', reporter_id: U.qaClient, reported_id: U.qaProvider, booking_id: null, description: '[TEST QA] Signalement' },
    ],
    locations: [{ id: 'l-qa', user_id: U.qaProvider, booking_id: 'b-qa' }, { id: 'l-real', user_id: U.realProvider, booking_id: 'b-real' }],
    notifications: [
      { id: 'n-real', user_id: U.owner, title: 'Litige sur une réservation', data: { bookingId: 'b-qa' } },
      { id: 'n-qa', user_id: U.qaAdmin, title: '[TEST QA] Litige' },
      { id: 'n-reused', user_id: U.reused, title: 'Réservation acceptée' },
    ],
    contact_requests: [
      { id: 'c-visitor', user_id: null, email: 'qa.test.visitor.01@example.com', subject: '[TEST QA] Question', message: '[TEST QA] ...', first_name: '[TEST QA] Visiteur' },
      { id: 'c-real', user_id: U.realClient, email: 'vrai.client@blalinker.test', subject: 'Question', message: 'Bonjour', first_name: 'Vrai' },
    ],
    otp_codes: [{ id: 'o-real', user_id: U.owner, email: null }, { id: 'o-qa', user_id: null, email: 'qa.test.client.03@example.com' }],
    audit_logs: [
      { id: 'a-owner', user_id: U.owner, entity_id: 'b-qa' }, { id: 'a-qa', user_id: U.qaAdmin, entity_id: 'b-qa' },
      { id: 'a-reused', user_id: U.reused, entity_id: U.reused },
    ],
    user_sessions: [{ id: 'us-owner', user_id: U.owner }, { id: 'us-qa', user_id: U.qaClient }, { id: 'us-reused', user_id: U.reused }],
    mfa_recovery_codes: [{ id: 'm-owner', user_id: U.owner }],
    consents: [],
    content_pages: [{ id: 'cp-real', slug: 'cgu', title: 'CGU' }, { id: 'cp-qa', slug: 'qa-test-page-publiee', title: '[TEST QA] Page' }],
    faq_items: [{ id: 'f-real', question: 'Comment payer ?' }, { id: 'f-qa', question: '[TEST QA] Question ?' }],
    announcements: [{ id: 'an-real', message: 'Maintenance' }, { id: 'an-qa', message: '[TEST QA] Annonce' }],
    site_settings: [
      { id: 'set-real', key: 'contact.address', scope: 'global', value: 'Adresse réelle' },
      { id: 'set-qa', key: 'contact.hours', scope: 'XA', value: { fr: '[TEST QA] Horaires' } },
    ],
    countries: [{ code: 'CI', name: 'Pays réel' }, { code: 'XA', name: '[TEST QA] Pays fictif A' }],
    media_assets: [{ id: 'ma-real', alt: 'Logo', public_id: 'site/logo' }, { id: 'ma-qa', alt: '[TEST QA] Image', public_id: 'qa-test/media-01' }],
  };
}

const MARKED_KEYS = (db: MemoryDb) => Object.fromEntries(HANDLED_TABLES.map((t) => [t, [...memoryScopeKeys(db, t)].sort()]));

function unmarkedRows(db: MemoryDb, original: MemoryDb): Record<string, Row[]> {
  const scope = MARKED_KEYS(original);
  return Object.fromEntries(HANDLED_TABLES.map((t) => [t, (db[t] ?? []).filter((r) => !scope[t].includes(String(r[RULES_BY_TABLE[t].key])))]));
}

function assertIntegrity(db: MemoryDb): void {
  for (const l of LINKS) {
    const keys = new Set((db[l.refTable] ?? []).map((r) => String(r[RULES_BY_TABLE[l.refTable].key])));
    const dangling = (db[l.table] ?? []).filter((r) => r[l.column] !== null && r[l.column] !== undefined && !keys.has(String(r[l.column])));
    expect(`${l.table}.${l.column}:${dangling.length}`).toBe(`${l.table}.${l.column}:0`);
  }
}

describe('nettoyage : cas nominal', () => {
  it('supprime toutes les lignes marquées, aucune autre, dans l\'ordre des clés étrangères', async () => {
    const original = baseDb();
    const engine = new MemoryEngine(structuredClone(original));
    const analysis = await analyzeCleanup(engine, { includeReusedAccount: false });
    expect(analysis.conflicts).toEqual([]);
    expect(analysis.scope.bookings.sort()).toEqual(['b-qa', 'b-reused']);
    expect(analysis.scope.categories.sort()).toEqual(['cat-qa-child', 'cat-qa-empty', 'cat-qa-parent']);
    expect(analysis.scope.otp_codes).toEqual(['o-qa']);
    expect(analysis.scope.site_settings).toEqual(['set-qa']);
    expect(analysis.scope.notifications.sort()).toEqual(['n-qa', 'n-reused']);

    const deleted = await applyCleanup(engine, analysis);
    expect(deleted.users).toBe(3);
    expect(deleted.categories).toBe(3);
    assertIntegrity(engine.db);
    // Lignes non marquées : strictement identiques.
    expect(unmarkedRows(engine.db, original)).toEqual(unmarkedRows(original, original));
    // Seules restent marquées les lignes d'identité du compte QA réutilisé.
    const remaining = Object.fromEntries(Object.entries(MARKED_KEYS(engine.db)).filter(([, keys]) => keys.length));
    expect(remaining).toEqual({ users: [U.reused], profiles: ['p-6'], audit_logs: ['a-reused'], user_sessions: ['us-reused'] });
    // La notification d'un vrai compte qui mentionne une donnée de test est conservée.
    expect(engine.db.notifications.map((n) => n.id)).toEqual(['n-real']);
  });

  it('option --inclure-compte-existant : supprime aussi le compte QA réutilisé', async () => {
    const original = baseDb();
    const engine = new MemoryEngine(structuredClone(original));
    await applyCleanup(engine, await analyzeCleanup(engine, { includeReusedAccount: true }));
    assertIntegrity(engine.db);
    expect(Object.values(MARKED_KEYS(engine.db)).flat()).toEqual([]);
    expect(unmarkedRows(engine.db, original)).toEqual(unmarkedRows(original, original));
  });

  it('deuxième nettoyage : rien à supprimer', async () => {
    const engine = new MemoryEngine(baseDb());
    await applyCleanup(engine, await analyzeCleanup(engine, { includeReusedAccount: true }));
    const again = await analyzeCleanup(engine, { includeReusedAccount: true });
    expect(Object.values(again.toDelete).flat()).toEqual([]);
    expect(Object.values(await applyCleanup(engine, again)).reduce((a, b) => a + b, 0)).toBe(0);
  });
});

describe('nettoyage : refus si une donnée de test est liée à une vraie donnée', () => {
  const scenarios: Array<[string, (db: MemoryDb) => void, string]> = [
    ['vrai client qui réserve un prestataire de test', (db) => db.bookings.push({ id: 'b-mix', client_id: U.realClient, provider_id: U.qaProvider, service_id: 's-qa', description: 'Vraie demande' }), 'bookings.client_id'],
    ['vrai paiement rattaché à un retrait de test', (db) => { db.transactions[0].payout_id = 'po-qa'; }, 'transactions.payout_id'],
    ['vrai service dans une catégorie de test', (db) => db.provider_services.push({ id: 's-real-2', provider_id: U.realProvider, category_id: 'cat-qa-empty', title: 'Service réel' }), 'provider_services.category_id'],
    ['vraie sous-catégorie sous une catégorie de test', (db) => db.categories.push({ id: 'cat-real-child', name: 'Réelle', description: null, parent_id: 'cat-qa-parent' }), 'categories.parent_id'],
    ['vrai avis sur une réservation de test', (db) => db.reviews.push({ id: 'r-mix', booking_id: 'b-reused', reviewer_id: U.realClient, reviewed_id: U.qaProvider, comment: 'Avis réel' }), 'reviews.reviewer_id'],
    ['vrai compte qui signale un compte de test', (db) => db.reports.push({ id: 'rep-mix', reporter_id: U.realClient, reported_id: U.qaProvider, booking_id: null, description: 'Réel' }), 'reports.reporter_id'],
    ['texte marqué sur la notification d\'un vrai compte', (db) => db.notifications.push({ id: 'n-mix', user_id: U.owner, title: '[TEST QA] Égarée' }), 'notifications.user_id'],
  ];

  it.each(scenarios)('%s', async (_label, mutate, expected) => {
    const db = baseDb();
    mutate(db);
    const snapshot = structuredClone(db);
    const engine = new MemoryEngine(db);
    const analysis = await analyzeCleanup(engine, { includeReusedAccount: false });
    expect(analysis.conflicts.map((c) => `${c.table}.${c.column}`)).toContain(expected);
    await expect(applyCleanup(engine, analysis)).rejects.toThrow(/refusé/);
    expect(engine.db).toEqual(snapshot);
  });

  it('table inconnue du module qui référence un compte de test (ex. future table d\'invitations)', async () => {
    const db = baseDb();
    db.admin_invitations = [{ id: 'inv-1', invited_by_id: U.qaAdmin }];
    const engine = new MemoryEngine(db, [{ table: 'admin_invitations', column: 'invited_by_id', refTable: 'users', refColumn: 'id', columns: 1 }]);
    const analysis = await analyzeCleanup(engine, { includeReusedAccount: false });
    expect(analysis.conflicts).toEqual([expect.objectContaining({ table: 'admin_invitations', column: 'invited_by_id', count: 1 })]);
  });

  it('clé étrangère composite inconnue : refus prudent', async () => {
    const engine = new MemoryEngine(baseDb(), [{ table: 'x_links', column: 'user_id', refTable: 'users', refColumn: 'id', columns: 2 }]);
    const analysis = await analyzeCleanup(engine, { includeReusedAccount: false });
    expect(analysis.conflicts.some((c) => c.table === 'x_links')).toBe(true);
  });
});

// ─── Le seed et le nettoyage se correspondent ───────────────────────────────

const SQL_TABLE: Record<PlanTable, string> = {
  categories: 'categories', users: 'users', profiles: 'profiles', providerProfiles: 'provider_profiles', services: 'provider_services',
  bookings: 'bookings', payouts: 'payouts', transactions: 'transactions', reviews: 'reviews', reports: 'reports', locations: 'locations',
  notifications: 'notifications', contactRequests: 'contact_requests', auditLogs: 'audit_logs', sessions: 'user_sessions',
  contentPages: 'content_pages', faqItems: 'faq_items', announcements: 'announcements', countries: 'countries',
  siteSettings: 'site_settings', mediaAssets: 'media_assets',
};
const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

describe('chaque ligne écrite par le seed est retirée par le nettoyage', () => {
  it.each([[true], [false]])('compte QA existant présent : %s', async (withReused) => {
    const original = baseDb();
    const plan = buildPlan({ anchor: new Date(2026, 11, 26), reusedClientId: withReused ? U.reused : null });
    const db = structuredClone(original);
    for (const t of PLAN_TABLES) {
      for (const row of plan[t] as unknown as Array<Record<string, unknown>>) {
        db[SQL_TABLE[t]].push(Object.fromEntries(Object.entries(row).map(([k, v]) => [snake(k), v])));
      }
    }
    const engine = new MemoryEngine(db);
    const analysis = await analyzeCleanup(engine, { includeReusedAccount: false });
    expect(analysis.conflicts).toEqual([]);
    for (const t of PLAN_TABLES) {
      const keys = new Set(analysis.toDelete[SQL_TABLE[t]]);
      const key = RULES_BY_TABLE[SQL_TABLE[t]].key;
      const missed = (plan[t] as unknown as Array<Record<string, unknown>>).filter((r) => !keys.has(String(r[key === 'code' ? 'code' : 'id'])));
      expect(`${t}:${missed.length}`).toBe(`${t}:0`);
    }
    await applyCleanup(engine, analysis);
    assertIntegrity(engine.db);
    expect(unmarkedRows(engine.db, original)).toEqual(unmarkedRows(original, original));
  });
});
