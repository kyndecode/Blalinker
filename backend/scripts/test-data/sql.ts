/**
 * Accès SQL des scripts de données de test (moteur de périmètre, empreintes, instantanés).
 * Toutes les requêtes passent par la transaction appelante ; le SQL ne contient que des
 * identifiants validés (`quoteIdent`) et des constantes de `marker.ts` ; les valeurs passent
 * en paramètres.
 */
import type { Prisma } from '@prisma/client';
import { REUSED_QA_ACCOUNT } from './marker';
import { type ForeignLink, RULES_BY_TABLE, type ScopeEngine, quoteIdent, scopePredicate } from './scope';

type Db = Prisma.TransactionClient;
const q = quoteIdent;
const CHUNK = 5_000;

function chunks<T>(list: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK));
  return out;
}

export class SqlEngine implements ScopeEngine {
  constructor(private readonly db: Db) {}

  private keyOf(table: string): string { return RULES_BY_TABLE[table]?.key ?? 'id'; }

  async scopeKeys(table: string): Promise<string[]> {
    const rows = await this.db.$queryRawUnsafe<Array<{ k: string }>>(
      `SELECT t.${q(this.keyOf(table))}::text AS k FROM ${q(table)} t WHERE ${scopePredicate(table, 't')}`);
    return rows.map((r) => r.k);
  }

  async keysWhereIn(table: string, column: string, values: readonly string[]): Promise<string[]> {
    const out: string[] = [];
    for (const part of chunks(values)) {
      const rows = await this.db.$queryRawUnsafe<Array<{ k: string }>>(
        `SELECT t.${q(this.keyOf(table))}::text AS k FROM ${q(table)} t WHERE t.${q(column)}::text = ANY($1::text[])`, part);
      out.push(...rows.map((r) => r.k));
    }
    return out;
  }

  async columnValues(table: string, column: string, keys: readonly string[]): Promise<string[]> {
    const out: string[] = [];
    for (const part of chunks(keys)) {
      const rows = await this.db.$queryRawUnsafe<Array<{ v: string }>>(
        `SELECT t.${q(column)}::text AS v FROM ${q(table)} t WHERE t.${q(this.keyOf(table))}::text = ANY($1::text[]) AND t.${q(column)} IS NOT NULL`, part);
      out.push(...rows.map((r) => r.v));
    }
    return out;
  }

  async foreignKeys(): Promise<ForeignLink[]> {
    const rows = await this.db.$queryRawUnsafe<Array<{ tbl: string; col: string; ref_tbl: string; ref_col: string; n: number }>>(`
      SELECT cl.relname AS tbl, a.attname AS col, rcl.relname AS ref_tbl, ra.attname AS ref_col, array_length(c.conkey, 1)::int AS n
      FROM pg_constraint c
      JOIN pg_class cl ON cl.oid = c.conrelid
      JOIN pg_namespace ns ON ns.oid = cl.relnamespace
      JOIN pg_class rcl ON rcl.oid = c.confrelid
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      JOIN pg_attribute ra ON ra.attrelid = c.confrelid AND ra.attnum = c.confkey[1]
      WHERE c.contype = 'f' AND ns.nspname = 'public'
      ORDER BY 1, 2`);
    return rows.map((r) => ({ table: r.tbl, column: r.col, refTable: r.ref_tbl, refColumn: r.ref_col, columns: r.n }));
  }

  async countWhereIn(table: string, column: string, values: readonly string[]): Promise<number> {
    let total = 0;
    for (const part of chunks(values)) {
      const rows = await this.db.$queryRawUnsafe<Array<{ n: number }>>(
        `SELECT count(*)::int AS n FROM ${q(table)} t WHERE t.${q(column)}::text = ANY($1::text[])`, part);
      total += rows[0]?.n ?? 0;
    }
    return total;
  }

  async deleteKeys(table: string, keys: readonly string[]): Promise<number> {
    let total = 0;
    for (const part of chunks(keys)) {
      total += await this.db.$executeRawUnsafe(`DELETE FROM ${q(table)} t WHERE t.${q(this.keyOf(table))}::text = ANY($1::text[])`, part);
    }
    return total;
  }
}

export async function listTables(db: Db): Promise<string[]> {
  const rows = await db.$queryRawUnsafe<Array<{ t: string }>>(
    "SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename");
  return rows.map((r) => r.t);
}

export interface Fingerprint { count: number; hash: string }
export type Fingerprints = Record<string, Fingerprint>;

/**
 * Empreinte (nombre + condensé de toutes les colonnes) des lignes marquées ou non marquées de
 * chaque table du schéma. Une table inconnue de ce module est entièrement « non marquée ».
 */
export async function fingerprints(db: Db, which: 'marked' | 'unmarked'): Promise<Fingerprints> {
  const out: Fingerprints = {};
  for (const table of await listTables(db)) {
    const known = Boolean(RULES_BY_TABLE[table]);
    const where = known ? (which === 'marked' ? scopePredicate(table, 't') : `NOT ${scopePredicate(table, 't')}`) : (which === 'marked' ? 'false' : 'true');
    const rows = await db.$queryRawUnsafe<Array<{ n: number; h: string }>>(
      `SELECT count(*)::int AS n, coalesce(md5(string_agg(md5(t::text), '' ORDER BY md5(t::text))), '') AS h FROM ${q(table)} t WHERE ${where}`);
    out[table] = { count: rows[0]?.n ?? 0, hash: rows[0]?.h ?? '' };
  }
  return out;
}

/** Tables dont l'empreinte diffère (ajout, suppression ou modification d'au moins une ligne). */
export function diffFingerprints(before: Fingerprints, after: Fingerprints): string[] {
  const tables = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...tables].filter((t) => before[t]?.count !== after[t]?.count || before[t]?.hash !== after[t]?.hash).sort();
}

/** Condensé global (comparaison de deux exécutions sans rien divulguer). */
export function globalDigest(fp: Fingerprints): string {
  return Object.keys(fp).sort().map((t) => `${t}:${fp[t].count}:${fp[t].hash}`).join('|');
}

export interface AdminSnapshotRow { id: string; role: string; h: string; sessions: number; codes: number; otps: number }

/** Instantané des comptes d'administration NON marqués (ligne complète + sessions, codes, OTP). */
export async function snapshotAdmins(db: Db): Promise<AdminSnapshotRow[]> {
  return db.$queryRawUnsafe<AdminSnapshotRow[]>(`
    SELECT u.id::text AS id, u.role::text AS role, md5(u::text) AS h,
      (SELECT count(*)::int FROM user_sessions s WHERE s.user_id = u.id) AS sessions,
      (SELECT count(*)::int FROM mfa_recovery_codes m WHERE m.user_id = u.id) AS codes,
      (SELECT count(*)::int FROM otp_codes o WHERE o.user_id = u.id) AS otps
    FROM users u
    WHERE u.role::text IN ('admin', 'super_admin') AND NOT ${scopePredicate('users', 'u')}
    ORDER BY u.id`);
}

/** Instantané du compte QA réutilisé (ligne du compte et de son profil) : jamais modifié par le seed. */
export async function snapshotReusedAccount(db: Db): Promise<string> {
  const rows = await db.$queryRawUnsafe<Array<{ h: string }>>(`
    SELECT md5(u::text) || ':' || coalesce((SELECT md5(p::text) FROM profiles p WHERE p.user_id = u.id), '') AS h
    FROM users u WHERE u.email = $1`, REUSED_QA_ACCOUNT);
  return rows.map((r) => r.h).join(',');
}

export interface SeedContext {
  reusedClientId: string | null;
  existingCategoryIds: Record<string, string>;
  /** Comptes marqués existants : adresse -> { id, empreinte du mot de passe }. */
  markedUsers: Map<string, { id: string; passwordHash: string; role: string }>;
  unmarkedUsers: number;
}

export async function readSeedContext(db: Db, categorySlugs: readonly string[]): Promise<SeedContext> {
  const reused = await db.$queryRawUnsafe<Array<{ id: string; role: string }>>(
    'SELECT id::text AS id, role::text AS role FROM users WHERE email = $1 AND deleted_at IS NULL', REUSED_QA_ACCOUNT);
  const categories = await db.$queryRawUnsafe<Array<{ slug: string; id: string }>>(
    'SELECT slug, id::text AS id FROM categories WHERE slug = ANY($1::text[])', [...categorySlugs]);
  const marked = await db.$queryRawUnsafe<Array<{ email: string; id: string; password_hash: string; role: string }>>(
    `SELECT u.email, u.id::text AS id, u.password_hash, u.role::text AS role FROM users u WHERE ${scopePredicate('users', 'u')}`);
  const unmarked = await db.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM users u WHERE NOT ${scopePredicate('users', 'u')}`);
  return {
    reusedClientId: reused[0] && reused[0].role === 'client' ? reused[0].id : null,
    existingCategoryIds: Object.fromEntries(categories.map((c) => [c.slug, c.id])),
    markedUsers: new Map(marked.map((m) => [m.email.toLowerCase(), { id: m.id, passwordHash: m.password_hash, role: m.role }])),
    unmarkedUsers: unmarked[0]?.n ?? 0,
  };
}
