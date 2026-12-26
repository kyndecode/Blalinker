/**
 * Périmètre des données de test (« lignes marquées ») : règles DÉCLARATIVES, une seule source
 * pour le SQL du nettoyage, pour les empreintes « lignes non marquées inchangées » et pour
 * l'évaluation en mémoire utilisée par les tests.
 *
 * Une ligne est dans le périmètre si elle porte le marqueur (adresse `qa.test.%@example.com`,
 * texte `[TEST QA]%`, préfixe technique) OU si elle référence une ligne du périmètre
 * (ex. réservation d'un compte de test).
 *
 * Le nettoyage REFUSE tout (aucune suppression) si une ligne du périmètre est liée à une vraie
 * donnée : partie non marquée (vrai client d'une réservation de test, etc.) ou ligne restante
 * qui référence une ligne à supprimer (y compris depuis une table inconnue de ce module).
 */
import { QA_EMAIL_LIKE, QA_PUBLIC_ID_PREFIX, QA_SLUG_PREFIX, QA_TAG, REUSED_QA_ACCOUNT, isMarkedEmail, isMarkedText } from './marker';

export interface ScopeRule {
  table: string;
  /** Clé primaire (texte côté SQL). */
  key: string;
  /** Colonnes d'adresse : `lower(col) LIKE 'qa.test.%@example.com'`. */
  email?: readonly string[];
  /** Colonnes de texte libre : commencent par `[TEST QA]`. */
  tag?: readonly string[];
  /** Colonnes JSON dont le texte contient `[TEST QA]` (paramètres du site). */
  tagInside?: readonly string[];
  /** Préfixes techniques (slugs, identifiants de fichiers). */
  prefix?: ReadonlyArray<readonly [column: string, prefix: string]>;
  /** Références qui font entrer la ligne dans le périmètre (ligne référencée dans le périmètre). */
  refs?: ReadonlyArray<readonly [column: string, table: string]>;
  /** Si la ligne est dans le périmètre, chacune de ces colonnes (non nulle) doit désigner un compte marqué. */
  parties?: readonly string[];
  /** Colonne désignant le compte propriétaire de la ligne (conservation du compte QA réutilisé). */
  identityOf?: string;
}

export const SCOPE_RULES: readonly ScopeRule[] = [
  { table: 'users', key: 'id', email: ['email'], identityOf: 'id' },
  { table: 'profiles', key: 'id', refs: [['user_id', 'users']], identityOf: 'user_id' },
  { table: 'provider_profiles', key: 'id', refs: [['user_id', 'users']], identityOf: 'user_id' },
  { table: 'categories', key: 'id', tag: ['name', 'description'] },
  { table: 'provider_services', key: 'id', tag: ['title'], refs: [['provider_id', 'users']], parties: ['provider_id'] },
  {
    table: 'bookings', key: 'id', tag: ['description'],
    refs: [['client_id', 'users'], ['provider_id', 'users'], ['service_id', 'provider_services']],
    parties: ['client_id', 'provider_id'],
  },
  { table: 'payouts', key: 'id', tag: ['note'], refs: [['provider_id', 'users']], parties: ['provider_id'] },
  {
    table: 'transactions', key: 'id',
    refs: [['booking_id', 'bookings'], ['payer_id', 'users'], ['payee_id', 'users']],
    parties: ['payer_id', 'payee_id'],
  },
  {
    table: 'reviews', key: 'id', tag: ['comment'],
    refs: [['booking_id', 'bookings'], ['reviewer_id', 'users'], ['reviewed_id', 'users']],
    parties: ['reviewer_id', 'reviewed_id'],
  },
  {
    table: 'reports', key: 'id', tag: ['description'],
    refs: [['booking_id', 'bookings'], ['reporter_id', 'users'], ['reported_id', 'users']],
    parties: ['reporter_id', 'reported_id'],
  },
  { table: 'locations', key: 'id', refs: [['user_id', 'users'], ['booking_id', 'bookings']], parties: ['user_id'] },
  { table: 'notifications', key: 'id', tag: ['title'], refs: [['user_id', 'users']], parties: ['user_id'] },
  {
    table: 'contact_requests', key: 'id', email: ['email'], tag: ['subject', 'message', 'first_name'],
    refs: [['user_id', 'users']], parties: ['user_id'],
  },
  { table: 'otp_codes', key: 'id', email: ['email'], refs: [['user_id', 'users']], parties: ['user_id'], identityOf: 'user_id' },
  { table: 'audit_logs', key: 'id', refs: [['user_id', 'users']], identityOf: 'user_id' },
  { table: 'user_sessions', key: 'id', refs: [['user_id', 'users']], identityOf: 'user_id' },
  { table: 'mfa_recovery_codes', key: 'id', refs: [['user_id', 'users']], identityOf: 'user_id' },
  { table: 'consents', key: 'id', refs: [['user_id', 'users']], identityOf: 'user_id' },
  { table: 'content_pages', key: 'id', tag: ['title'], prefix: [['slug', QA_SLUG_PREFIX]] },
  { table: 'faq_items', key: 'id', tag: ['question'] },
  { table: 'announcements', key: 'id', tag: ['message'] },
  { table: 'site_settings', key: 'id', tagInside: ['value'] },
  { table: 'countries', key: 'code', tag: ['name'] },
  { table: 'media_assets', key: 'id', tag: ['alt'], prefix: [['public_id', QA_PUBLIC_ID_PREFIX]] },
];

export const RULES_BY_TABLE: Readonly<Record<string, ScopeRule>> = Object.fromEntries(SCOPE_RULES.map((r) => [r.table, r]));
export const HANDLED_TABLES: readonly string[] = SCOPE_RULES.map((r) => r.table);

export interface Link { table: string; column: string; refTable: string }

/** Clés étrangères réelles entre tables gérées (vérifiées par un test contre `schema.prisma`). */
export const LINKS: readonly Link[] = [
  ['profiles', 'user_id', 'users'], ['provider_profiles', 'user_id', 'users'], ['categories', 'parent_id', 'categories'],
  ['provider_services', 'provider_id', 'users'], ['provider_services', 'category_id', 'categories'],
  ['bookings', 'client_id', 'users'], ['bookings', 'provider_id', 'users'], ['bookings', 'service_id', 'provider_services'],
  ['transactions', 'booking_id', 'bookings'], ['transactions', 'payer_id', 'users'], ['transactions', 'payee_id', 'users'],
  ['transactions', 'payout_id', 'payouts'], ['payouts', 'provider_id', 'users'],
  ['reviews', 'booking_id', 'bookings'], ['reviews', 'reviewer_id', 'users'], ['reviews', 'reviewed_id', 'users'],
  ['locations', 'user_id', 'users'], ['locations', 'booking_id', 'bookings'], ['notifications', 'user_id', 'users'],
  ['contact_requests', 'user_id', 'users'], ['reports', 'reporter_id', 'users'], ['reports', 'reported_id', 'users'],
  ['reports', 'booking_id', 'bookings'], ['otp_codes', 'user_id', 'users'], ['audit_logs', 'user_id', 'users'],
  ['user_sessions', 'user_id', 'users'], ['mfa_recovery_codes', 'user_id', 'users'], ['consents', 'user_id', 'users'],
].map(([table, column, refTable]) => ({ table, column, refTable }));

/** Ordre de suppression : toute table avant celles qu'elle référence (vérifié par un test). */
export const DELETE_ORDER: readonly string[] = [
  'notifications', 'locations', 'reviews', 'reports', 'transactions', 'payouts', 'bookings', 'provider_services',
  'contact_requests', 'otp_codes', 'user_sessions', 'mfa_recovery_codes', 'consents', 'audit_logs',
  'profiles', 'provider_profiles', 'users', 'categories', 'content_pages', 'faq_items', 'announcements',
  'site_settings', 'countries', 'media_assets',
];

// ─── SQL ───────────────────────────────────────────────────────────────────

const IDENT = /^[a-z_][a-z0-9_]*$/;
export function quoteIdent(name: string): string {
  if (!IDENT.test(name)) throw new Error(`Identifiant SQL non pris en charge : ${name}`);
  return `"${name}"`;
}
function literal(value: string): string {
  if (value.includes("'") || value.includes('\\')) throw new Error(`Littéral SQL non pris en charge : ${value}`);
  return `'${value}'`;
}

/**
 * Prédicat SQL « ligne dans le périmètre » pour l'alias donné, toujours vrai ou faux (jamais NULL).
 * Les constantes viennent de ce module (aucune donnée extérieure dans le SQL).
 */
export function scopePredicate(table: string, alias: string, counter = { n: 0 }): string {
  const rule = RULES_BY_TABLE[table];
  if (!rule) throw new Error(`Table hors périmètre : ${table}`);
  const col = (c: string) => `${alias}.${quoteIdent(c)}`;
  const parts: string[] = [];
  for (const c of rule.email ?? []) parts.push(`lower(${col(c)}) LIKE ${literal(QA_EMAIL_LIKE)}`);
  for (const c of rule.tag ?? []) parts.push(`left(${col(c)}, ${QA_TAG.length}) = ${literal(QA_TAG)}`);
  for (const c of rule.tagInside ?? []) parts.push(`position(${literal(QA_TAG)} in ${col(c)}::text) > 0`);
  for (const [c, prefix] of rule.prefix ?? []) parts.push(`left(${col(c)}, ${prefix.length}) = ${literal(prefix)}`);
  for (const [c, ref] of rule.refs ?? []) {
    counter.n += 1;
    const a = `r${counter.n}`;
    const refRule = RULES_BY_TABLE[ref];
    parts.push(`${col(c)} IN (SELECT ${a}.${quoteIdent(refRule.key)} FROM ${quoteIdent(ref)} ${a} WHERE ${scopePredicate(ref, a, counter)})`);
  }
  if (parts.length === 0) throw new Error(`Règle vide pour ${table}`);
  return `coalesce((${parts.join(' OR ')}), false)`;
}

// ─── Évaluation en mémoire (tests) : même sémantique que le SQL ─────────────

export type Row = Record<string, unknown>;
export type MemoryDb = Record<string, Row[]>;

export function memoryScopeKeys(db: MemoryDb, table: string, cache: Map<string, Set<string>> = new Map()): Set<string> {
  const cached = cache.get(table);
  if (cached) return cached;
  const rule = RULES_BY_TABLE[table];
  if (!rule) throw new Error(`Table hors périmètre : ${table}`);
  const keys = new Set<string>();
  for (const row of db[table] ?? []) {
    const marked = (rule.email ?? []).some((c) => isMarkedEmail(row[c]))
      || (rule.tag ?? []).some((c) => isMarkedText(row[c]))
      || (rule.tagInside ?? []).some((c) => row[c] !== null && row[c] !== undefined && JSON.stringify(row[c]).includes(QA_TAG))
      || (rule.prefix ?? []).some(([c, p]) => typeof row[c] === 'string' && (row[c] as string).startsWith(p))
      || (rule.refs ?? []).some(([c, ref]) => typeof row[c] === 'string' && memoryScopeKeys(db, ref, cache).has(row[c] as string));
    if (marked) keys.add(String(row[rule.key]));
  }
  cache.set(table, keys);
  return keys;
}

// ─── Moteur abstrait + algorithme de nettoyage partagé ─────────────────────

export interface ForeignLink { table: string; column: string; refTable: string; refColumn: string; columns: number }

export interface ScopeEngine {
  scopeKeys(table: string): Promise<string[]>;
  /** Clés des lignes de `table` dont `column` (en texte) vaut l'une des `values`. */
  keysWhereIn(table: string, column: string, values: readonly string[]): Promise<string[]>;
  /** Valeurs non nulles de `column` (une par ligne) pour les lignes de clés `keys`. */
  columnValues(table: string, column: string, keys: readonly string[]): Promise<string[]>;
  /** Toutes les clés étrangères du schéma (y compris celles de tables inconnues de ce module). */
  foreignKeys(): Promise<ForeignLink[]>;
  countWhereIn(table: string, column: string, values: readonly string[]): Promise<number>;
  deleteKeys(table: string, keys: readonly string[]): Promise<number>;
}

export interface Conflict { table: string; column: string; refTable?: string; count: number; reason: string }

export interface CleanupAnalysis {
  scope: Record<string, string[]>;
  toDelete: Record<string, string[]>;
  preserved: Record<string, number>;
  conflicts: Conflict[];
  reusedAccountId: string | null;
}

export interface CleanupOptions {
  /** Supprimer aussi le compte existant `qa.test.blalinker@example.com` (conservé par défaut). */
  includeReusedAccount: boolean;
}

export async function analyzeCleanup(engine: ScopeEngine, options: CleanupOptions): Promise<CleanupAnalysis> {
  const scope: Record<string, string[]> = {};
  for (const rule of SCOPE_RULES) scope[rule.table] = await engine.scopeKeys(rule.table);
  const markedUsers = new Set(scope.users);
  const conflicts: Conflict[] = [];

  // Compte QA réutilisé : ses lignes d'identité (compte, profil, sessions, journal) sont conservées par défaut.
  const reusedIds = (await engine.keysWhereIn('users', 'email', [REUSED_QA_ACCOUNT])).filter((id) => markedUsers.has(id));
  const reusedAccountId = reusedIds[0] ?? null;
  const toDelete: Record<string, string[]> = {};
  const preserved: Record<string, number> = {};
  for (const rule of SCOPE_RULES) {
    let keys = scope[rule.table];
    if (!options.includeReusedAccount && reusedAccountId && rule.identityOf) {
      const keep = new Set(await engine.keysWhereIn(rule.table, rule.identityOf, [reusedAccountId]));
      if (keep.size) {
        keys = keys.filter((k) => !keep.has(k));
        preserved[rule.table] = scope[rule.table].length - keys.length;
      }
    }
    toDelete[rule.table] = keys;
  }

  // 1. Parties non marquées : une ligne de test liée à un vrai compte.
  for (const rule of SCOPE_RULES) {
    for (const column of rule.parties ?? []) {
      const values = await engine.columnValues(rule.table, column, toDelete[rule.table]);
      const count = values.filter((v) => !markedUsers.has(v)).length;
      if (count) conflicts.push({ table: rule.table, column, refTable: 'users', count, reason: 'ligne de test liée à un compte réel' });
    }
  }

  // 2. Lignes conservées qui référencent une ligne à supprimer (tables gérées ou inconnues).
  const declared = new Set(LINKS.map((l) => `${l.table}.${l.column}`));
  const checks: Array<{ table: string; column: string; refTable: string; known: boolean }> = LINKS.map((l) => ({ ...l, known: true }));
  for (const fk of await engine.foreignKeys()) {
    if (!RULES_BY_TABLE[fk.refTable] || declared.has(`${fk.table}.${fk.column}`)) continue;
    if (fk.columns !== 1 || fk.refColumn !== RULES_BY_TABLE[fk.refTable].key) {
      conflicts.push({ table: fk.table, column: fk.column, refTable: fk.refTable, count: 0, reason: 'clé étrangère non prise en charge (composite ou hors clé primaire)' });
      continue;
    }
    checks.push({ table: fk.table, column: fk.column, refTable: fk.refTable, known: false });
  }
  for (const c of checks) {
    const targets = toDelete[c.refTable] ?? [];
    if (!targets.length) continue;
    if (!c.known) {
      const count = await engine.countWhereIn(c.table, c.column, targets);
      if (count) conflicts.push({ table: c.table, column: c.column, refTable: c.refTable, count, reason: 'table inconnue du nettoyage qui référence une donnée de test' });
      continue;
    }
    const deleting = new Set(toDelete[c.table] ?? []);
    const referencing = await engine.keysWhereIn(c.table, c.column, targets);
    const count = referencing.filter((k) => !deleting.has(k)).length;
    if (count) conflicts.push({ table: c.table, column: c.column, refTable: c.refTable, count, reason: 'ligne conservée qui référence une donnée de test' });
  }

  return { scope, toDelete, preserved, conflicts, reusedAccountId };
}

/** Supprime dans l'ordre des clés étrangères ; refuse s'il reste un conflit. */
export async function applyCleanup(engine: ScopeEngine, analysis: CleanupAnalysis): Promise<Record<string, number>> {
  if (analysis.conflicts.length) throw new Error('Nettoyage refusé : des données de test sont liées à de vraies données.');
  const deleted: Record<string, number> = {};
  for (const table of DELETE_ORDER) {
    const keys = analysis.toDelete[table] ?? [];
    deleted[table] = 0;
    const selfLink = LINKS.find((l) => l.table === table && l.refTable === table);
    if (!selfLink) {
      if (keys.length) deleted[table] = await engine.deleteKeys(table, keys);
      continue;
    }
    // Table auto-référencée (catégories) : feuilles d'abord.
    let remaining = [...keys];
    while (remaining.length) {
      const parents = new Set(await engine.columnValues(table, selfLink.column, remaining));
      const leaves = remaining.filter((k) => !parents.has(k));
      if (!leaves.length) throw new Error(`Cycle détecté dans ${table} : suppression impossible.`);
      deleted[table] += await engine.deleteKeys(table, leaves);
      remaining = remaining.filter((k) => parents.has(k));
    }
  }
  return deleted;
}

/** Moteur en mémoire (tests) : même algorithme, sans base. */
export class MemoryEngine implements ScopeEngine {
  constructor(public db: MemoryDb, private readonly extraForeignKeys: ForeignLink[] = []) {}

  private rows(table: string): Row[] { return this.db[table] ?? []; }
  private key(table: string): string { return RULES_BY_TABLE[table]?.key ?? 'id'; }

  async scopeKeys(table: string): Promise<string[]> { return [...memoryScopeKeys(this.db, table)]; }

  async keysWhereIn(table: string, column: string, values: readonly string[]): Promise<string[]> {
    const set = new Set(values);
    return this.rows(table).filter((r) => r[column] !== null && r[column] !== undefined && set.has(String(r[column]))).map((r) => String(r[this.key(table)]));
  }

  async columnValues(table: string, column: string, keys: readonly string[]): Promise<string[]> {
    const set = new Set(keys);
    return this.rows(table).filter((r) => set.has(String(r[this.key(table)])) && r[column] !== null && r[column] !== undefined).map((r) => String(r[column]));
  }

  async foreignKeys(): Promise<ForeignLink[]> {
    return [...LINKS.map((l) => ({ ...l, refColumn: RULES_BY_TABLE[l.refTable].key, columns: 1 })), ...this.extraForeignKeys];
  }

  async countWhereIn(table: string, column: string, values: readonly string[]): Promise<number> {
    const set = new Set(values);
    return this.rows(table).filter((r) => r[column] !== null && r[column] !== undefined && set.has(String(r[column]))).length;
  }

  async deleteKeys(table: string, keys: readonly string[]): Promise<number> {
    const set = new Set(keys);
    const before = this.rows(table).length;
    this.db[table] = this.rows(table).filter((r) => !set.has(String(r[this.key(table)])));
    return before - this.db[table].length;
  }
}
