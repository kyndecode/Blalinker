/**
 * Propriétaire de la plateforme (RBAC §5.3) : garde-fou en base (déclencheur) et règles de
 * l'équipe. Le propriétaire est désigné ici par une requête SQL, comme en production.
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

jest.mock('../../src/utils/jwt.util', () => ({
  ...jest.requireActual('../../src/utils/jwt.util'),
  verifyAccessToken: (token: string) => {
    const [, userId] = token.split(':');
    return { userId, role: 'unknown' };
  },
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

const RUN = `ow${Date.now().toString(36)}`;
const DOMAIN = `${RUN}.diagnostic.invalid`;
const HASH = `$2b$12$OWNERHASHX${RUN}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`;

describeDb('PostgreSQL réel — propriétaire protégé', () => {
  let app: Express;
  let prisma: PrismaClient;
  const ids = { owner: '', s2: '', s3: '', other: '' };
  const auth = (userId: string) => ({ Authorization: `Bearer uid:${userId}` });
  const api = (p: string) => `/api/v1/admin${p}`;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));
    // Restes d'une exécution interrompue (domaine de test uniquement) : un seul propriétaire possible.
    await prisma.$executeRaw`UPDATE users SET is_owner = false WHERE is_owner AND email LIKE '%.diagnostic.invalid'`;
    const mk = (local: string, role: 'admin' | 'super_admin') =>
      prisma.user.create({ data: { email: `${local}@${DOMAIN}`, passwordHash: HASH, role, status: 'active' }, select: { id: true } })
        .then((u) => u.id);
    ids.owner = await mk('owner', 'super_admin');
    ids.s2 = await mk('s2', 'super_admin');
    ids.s3 = await mk('s3', 'super_admin');
    ids.other = await mk('other', 'admin');
    await prisma.$executeRaw`UPDATE users SET is_owner = true WHERE id = ${ids.owner}::uuid`;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.$executeRaw`UPDATE users SET is_owner = false WHERE email LIKE ${`%@${DOMAIN}`}`;
    const users = await prisma.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { OR: [{ userId: { in: userIds } }, { entityId: { in: userIds } }] } });
    await prisma.profile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it('déclencheur : ni suspension, ni rétrogradation, ni suppression du propriétaire, un seul propriétaire', async () => {
    await expect(prisma.user.update({ where: { id: ids.owner }, data: { status: 'suspended' } })).rejects.toThrow(/OWNER_PROTECTED/);
    await expect(prisma.user.update({ where: { id: ids.owner }, data: { role: 'admin' } })).rejects.toThrow(/OWNER_PROTECTED/);
    await expect(prisma.user.update({ where: { id: ids.owner }, data: { deletedAt: new Date() } })).rejects.toThrow(/OWNER_PROTECTED/);
    await expect(prisma.user.delete({ where: { id: ids.owner } })).rejects.toThrow(/OWNER_PROTECTED/);
    await expect(prisma.$executeRaw`UPDATE users SET is_owner = true WHERE id = ${ids.s2}::uuid`).rejects.toThrow(/OWNER_ALREADY_SET/);
    // Usage normal du compte : connexion, verrou, mot de passe.
    await prisma.user.update({ where: { id: ids.owner }, data: { lastLoginAt: new Date(), loginAttempts: 0, passwordHash: HASH } });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ids.owner } })).status).toBe('active');
  });

  it('API : un autre super-administrateur ne peut rien sur le propriétaire (403 OWNER_PROTECTED, journalisé)', async () => {
    for (const [method, path, body] of [
      ['patch', `/team/${ids.owner}`, { status: 'suspended' }],
      ['delete', `/team/${ids.owner}`, undefined],
      ['post', `/team/${ids.owner}/force-logout`, undefined],
      ['post', `/team/${ids.owner}/reset-mfa`, undefined],
    ] as const) {
      const res = await request(app)[method](api(path)).set(auth(ids.s2)).send(body);
      expect({ path, status: res.status, code: res.body.code }).toEqual({ path, status: 403, code: 'OWNER_PROTECTED' });
    }
    expect(await prisma.auditLog.count({ where: { action: 'admin.team.denied', entityId: ids.owner } })).toBeGreaterThanOrEqual(4);
  });

  it('le propriétaire gère les autres super-administrateurs ; eux ne se gèrent pas entre eux', async () => {
    expect((await request(app).patch(api(`/team/${ids.s3}`)).set(auth(ids.s2)).send({ status: 'suspended' })).body.code).toBe('SUPER_ADMIN_PROTECTED');
    const res = await request(app).patch(api(`/team/${ids.s3}`)).set(auth(ids.owner)).send({ status: 'suspended' });
    expect(res.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ids.s3 } })).status).toBe('suspended');
  });

  it('création d\'un super-administrateur : propriétaire seulement (403 OWNER_ONLY sinon)', async () => {
    const body = (local: string) => ({ email: `${local}@${DOMAIN}`, password: 'Equipe-Mot2Passe-Local', firstName: 'Awa', lastName: 'Test', role: 'super_admin' });
    const denied = await request(app).post(api('/team')).set(auth(ids.s2)).send(body('refus'));
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('OWNER_ONLY');
    expect((await request(app).post(api('/team')).set(auth(ids.owner)).send(body('accord'))).status).toBe(201);
  });
});
