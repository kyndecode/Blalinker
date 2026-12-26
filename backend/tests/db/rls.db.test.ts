/**
 * SEC-16 — défense en profondeur Supabase : après `prisma migrate deploy`, toutes les tables du
 * schéma public ont RLS activé (sans FORCE : le propriétaire, utilisé par Prisma, n'est pas
 * filtré) ; l'API continue de lire et d'écrire normalement.
 *
 * Ignoré sans TEST_DATABASE_URL ; refuse toute base distante (base locale jetable uniquement).
 */
import type { PrismaClient } from '@prisma/client';

const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

if (url && /supabase\.co|supabase\.com|pooler\.supabase|onrender\.com/i.test(url)) {
  throw new Error('TEST_DATABASE_URL pointe vers un hébergeur distant : refusé (base locale jetable uniquement).');
}

describeDb('PostgreSQL réel — RLS défensif (SEC-16)', () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ prisma } = await import('../../src/config/database'));
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('aucune table du schéma public sans RLS, aucune en FORCE', async () => {
    const rows = await prisma.$queryRaw<Array<{ relname: string; rls: boolean; force: boolean }>>`
      SELECT c.relname, c.relrowsecurity AS rls, c.relforcerowsecurity AS force
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`;
    expect(rows.length).toBeGreaterThan(20);
    expect(rows.filter((r) => !r.rls).map((r) => r.relname)).toEqual([]);
    expect(rows.filter((r) => r.force).map((r) => r.relname)).toEqual([]);
  });

  it('le rôle de l\'API lit et écrit toujours (propriétaire non filtré)', async () => {
    const before = await prisma.siteSetting.count();
    expect(before).toBeGreaterThanOrEqual(0);
    const key = `rls-${Date.now().toString(36)}`;
    await prisma.siteSetting.create({ data: { key, value: {} } });
    expect(await prisma.siteSetting.count({ where: { key } })).toBe(1);
    await prisma.siteSetting.deleteMany({ where: { key } });
  });
});
