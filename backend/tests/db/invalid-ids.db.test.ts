/**
 * Identifiant mal formé dans l'adresse (ex. /providers/pas-un-uuid) : 404 propre, jamais une
 * erreur 500 (la base refuse la conversion en UUID). Vrai PostgreSQL.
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
    on: jest.fn(),
    status: 'ready',
  },
}));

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

const RUN = `id${Date.now().toString(36)}`;

describeDb('PostgreSQL réel : identifiant mal formé -> 404, jamais 500', () => {
  let app: Express;
  let prisma: PrismaClient;
  let clientId = '';
  let providerId = '';
  const auth = (id: string) => ({ Authorization: `Bearer uid:${id}` });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));
    clientId = (await prisma.user.create({ data: { email: `c-${RUN}@diagnostic.invalid`, passwordHash: 'x', role: 'client', status: 'active' } })).id;
    providerId = (await prisma.user.create({ data: { email: `p-${RUN}@diagnostic.invalid`, passwordHash: 'x', role: 'provider', status: 'active' } })).id;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.user.deleteMany({ where: { id: { in: [clientId, providerId].filter(Boolean) } } });
    await prisma.$disconnect();
  });

  it.each([
    '/api/v1/providers/pas-un-uuid',
    '/api/v1/providers/pas-un-uuid/reviews',
    '/api/v1/providers/pas-un-uuid/similar',
    '/api/v1/services/pas-un-uuid',
  ])('public GET %s -> 404', async (path) => {
    const res = await request(app).get(path);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it.each([
    ['get', '/api/v1/bookings/pas-un-uuid'],
    ['put', '/api/v1/bookings/pas-un-uuid/cancel'],
    ['patch', '/api/v1/notifications/pas-un-uuid/read'],
  ] as const)('connecté %s %s -> 404', async (method, path) => {
    const res = await request(app)[method](path).set(auth(clientId)).send({});
    expect(res.status).toBe(404);
  });

  it.each([
    ['put', '/api/v1/providers/me/services/pas-un-uuid'],
    ['delete', '/api/v1/providers/me/services/pas-un-uuid'],
    ['put', '/api/v1/reviews/pas-un-uuid/respond'],
  ] as const)('prestataire %s %s -> 404 ou 422, jamais 500', async (method, path) => {
    const res = await request(app)[method](path).set(auth(providerId)).send({ title: 'Titre valide', response: 'Merci pour votre retour détaillé.' });
    expect([404, 422]).toContain(res.status);
  });
});
