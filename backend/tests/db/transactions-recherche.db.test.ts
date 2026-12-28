/**
 * E6 (A-D11, fin) : recherche dans les transactions de l'administration
 * (`GET /admin/transactions?search=`) : client, prestataire (nom, e-mail, téléphone, nom
 * commercial), référence de la réservation ou de la transaction (début de l'identifiant affiché),
 * référence du paiement. Même filtre pour l'export CSV.
 *
 * Ignoré sans TEST_DATABASE_URL ; refuse toute base distante (base locale jetable uniquement).
 */
jest.mock('prom-client', () => {
  class Registry {
    contentType = 'text/plain';
    setDefaultLabels() { /* noop */ }
    metrics() { return Promise.resolve(''); }
  }
  return { Registry, collectDefaultMetrics: jest.fn() };
});

jest.mock('../../src/config/redis', () => ({
  redis: {
    ping: jest.fn().mockResolvedValue('PONG'),
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK'),
    setex: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    incr: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(1),
    on: jest.fn(),
    status: 'ready',
  },
}));

// Jeton de test « uid:<id> » : seul le décodage est simulé, l'utilisateur est relu en base.
jest.mock('../../src/utils/jwt.util', () => ({
  ...jest.requireActual('../../src/utils/jwt.util'),
  verifyAccessToken: (token: string) => ({ userId: token.split(':')[1], role: 'unknown' }),
  isTokenRevoked: jest.fn().mockResolvedValue(false),
}));

import request from 'supertest';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';

const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

if (url && /supabase\.co|supabase\.com|pooler\.supabase|onrender\.com/i.test(url)) {
  throw new Error('TEST_DATABASE_URL pointe vers un hébergeur distant : refusé (base locale jetable uniquement).');
}

const RUN = `etx${Date.now().toString(36)}`;
const HASH = `$2b$12$TXSEARCH${RUN}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`.slice(0, 60);
const PHONE = `+22507${String(Date.now()).slice(-8)}`;

describeDb('PostgreSQL réel : recherche dans les transactions (E6)', () => {
  let app: Express;
  let prisma: PrismaClient;
  const ids = { admin: '', reader: '', c1: '', p1: '', c2: '', p2: '', b1: '', b2: '', t1: '', t2: '' };
  const auth = (userId: string) => ({ Authorization: `Bearer uid:${userId}` });
  const api = (path: string) => `/api/v1${path}`;
  const found = async (search: string) => {
    const res = await request(app).get(api('/admin/transactions')).query({ search, limit: 50 }).set(auth(ids.admin));
    expect(res.status).toBe(200);
    return (res.body.data as Array<{ id: string }>).map((t) => t.id);
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));
    const mk = (data: Parameters<PrismaClient['user']['create']>[0]['data']) =>
      prisma.user.create({ data, select: { id: true } }).then((u) => u.id);

    ids.admin = await mk({
      email: `adm-${RUN}@example.test`, passwordHash: HASH, role: 'admin', status: 'active',
      permissions: ['payments.read', 'exports.run'],
    });
    ids.reader = await mk({
      email: `lect-${RUN}@example.test`, passwordHash: HASH, role: 'admin', status: 'active', permissions: ['users.read'],
    });
    ids.c1 = await mk({
      email: `koffi-${RUN}@example.test`, phone: PHONE, passwordHash: HASH, role: 'client', status: 'active',
      profile: { create: { firstName: 'Koffi', lastName: `Yaoclient${RUN}` } },
    });
    ids.p1 = await mk({
      email: `awa-${RUN}@example.test`, passwordHash: HASH, role: 'provider', status: 'active',
      profile: { create: { firstName: `Awapresta${RUN}`, lastName: 'Ndiaye' } },
      providerProfile: { create: { businessName: `Atelier Lumiere ${RUN}` } },
    });
    ids.c2 = await mk({
      email: `autre-c-${RUN}@example.test`, passwordHash: HASH, role: 'client', status: 'active',
      profile: { create: { firstName: 'Mariam', lastName: `Autre ${RUN}` } },
    });
    ids.p2 = await mk({
      email: `autre-p-${RUN}@example.test`, passwordHash: HASH, role: 'provider', status: 'active',
      profile: { create: { firstName: 'Seydou', lastName: `Autre ${RUN}` } },
    });
    ids.b1 = (await prisma.booking.create({ data: { clientId: ids.c1, providerId: ids.p1, status: 'validated', amount: 30000 } })).id;
    ids.b2 = (await prisma.booking.create({ data: { clientId: ids.c2, providerId: ids.p2, status: 'validated', amount: 12000 } })).id;
    ids.t1 = (await prisma.transaction.create({ data: {
      bookingId: ids.b1, payerId: ids.c1, payeeId: ids.p1, amount: 30000, commission: 1500, netAmount: 28500,
      method: 'wave', status: 'completed', externalRef: `WAVE-REF-${RUN}`,
    } })).id;
    ids.t2 = (await prisma.transaction.create({ data: {
      bookingId: ids.b2, payerId: ids.c2, payeeId: ids.p2, amount: 12000, commission: 600, netAmount: 11400,
      method: 'orange_money', status: 'completed',
    } })).id;
  }, 120_000);

  afterAll(async () => {
    if (!prisma) return;
    const users = [ids.admin, ids.reader, ids.c1, ids.p1, ids.c2, ids.p2].filter(Boolean);
    await prisma.transaction.deleteMany({ where: { id: { in: [ids.t1, ids.t2].filter(Boolean) } } });
    await prisma.booking.deleteMany({ where: { id: { in: [ids.b1, ids.b2].filter(Boolean) } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: users } } });
    await prisma.userSession.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it.each([
    ['e-mail du client', () => `koffi-${RUN}`],
    ['nom du client', () => `yaoclient${RUN}`],
    ['téléphone du client', () => PHONE.slice(4)],
    ['prénom du prestataire', () => `AWAPRESTA${RUN}`],
    ['nom commercial du prestataire', () => `lumiere ${RUN}`],
    ['référence affichée de la réservation (8 caractères)', () => ids.b1.slice(0, 8)],
    ['référence complète de la réservation', () => ids.b1],
    ['référence affichée de la transaction', () => ids.t1.slice(0, 8).toUpperCase()],
    ['référence du paiement', () => `wave-ref-${RUN}`],
  ])('%s : seule la transaction concernée', async (_label, value) => {
    const search = value();
    const rows = await found(search);
    if (_label === 'téléphone du client') {
      // Le début du numéro peut aussi correspondre à d'autres comptes de la base de test.
      expect(rows).toContain(ids.t1);
    } else {
      expect(rows).toEqual([ids.t1]);
    }
    expect(rows).not.toContain(ids.t2);
  });

  it('sans correspondance : liste vide ; sans recherche : les deux transactions', async () => {
    expect(await found(`introuvable-${RUN}`)).toEqual([]);
    const all = await request(app).get(api('/admin/transactions')).query({ limit: 50 }).set(auth(ids.admin));
    const list = all.body.data.map((t: { id: string }) => t.id);
    expect(list).toEqual(expect.arrayContaining([ids.t1, ids.t2]));
  });

  it('combinée aux filtres existants (moyen de paiement)', async () => {
    const res = await request(app).get(api('/admin/transactions')).query({ search: RUN, method: 'orange_money', limit: 50 }).set(auth(ids.admin));
    expect(res.body.data.map((t: { id: string }) => t.id)).toEqual([ids.t2]);
  });

  it('export CSV : même recherche', async () => {
    const res = await request(app).get(api('/admin/exports/transactions')).query({ search: `lumiere ${RUN}` }).set(auth(ids.admin));
    expect(res.status).toBe(200);
    expect(res.headers['x-export-rows']).toBe('1');
    expect(res.text).toContain(ids.t1);
    expect(res.text).not.toContain(ids.t2);
  });

  it('permission toujours exigée', async () => {
    const res = await request(app).get(api('/admin/transactions')).query({ search: RUN }).set(auth(ids.reader));
    expect(res.status).toBe(403);
  });
});
