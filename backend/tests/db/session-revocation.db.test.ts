/**
 * A-D13 (phase 3, 2026-12-27) : un jeton d'accès est refusé DÈS que sa session est fermée
 * (déconnexion forcée, suspension, mot de passe réinitialisé), et non plus seulement à son
 * expiration (jusqu'à 15 minutes plus tard). Vrais jetons RS256, PostgreSQL réel, Redis en
 * mémoire. Un renouvellement ne casse pas les requêtes parties juste avant lui.
 *
 * Ignoré sans TEST_DATABASE_URL ; refuse toute base distante (base locale jetable uniquement).
 */
import { generateKeyPairSync } from 'node:crypto';

const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
process.env.JWT_PRIVATE_KEY = keys.privateKey;
process.env.JWT_PUBLIC_KEY = keys.publicKey;

jest.mock('prom-client', () => {
  class Registry {
    contentType = 'text/plain';
    setDefaultLabels() { /* noop */ }
    metrics() { return Promise.resolve(''); }
  }
  return { Registry, collectDefaultMetrics: jest.fn() };
});

jest.mock('../../src/config/redis', () => {
  const store = new Map<string, { value: string; expiresAt: number }>();
  const alive = (k: string) => {
    const e = store.get(k);
    if (!e) return undefined;
    if (e.expiresAt && e.expiresAt < Date.now()) { store.delete(k); return undefined; }
    return e;
  };
  const redis = {
    status: 'ready',
    on: jest.fn(),
    ping: jest.fn(async () => 'PONG'),
    get: jest.fn(async (k: string) => alive(k)?.value ?? null),
    set: jest.fn(async (k: string, v: string) => { store.set(k, { value: String(v), expiresAt: 0 }); return 'OK'; }),
    setex: jest.fn(async (k: string, ttl: number, v: string) => { store.set(k, { value: String(v), expiresAt: Date.now() + ttl * 1000 }); return 'OK'; }),
    del: jest.fn(async (...k: string[]) => { k.flat().forEach((x) => store.delete(x)); return 1; }),
    ttl: jest.fn(async () => -2),
    exists: jest.fn(async (k: string) => (alive(k) ? 1 : 0)),
    incr: jest.fn(async (k: string) => { const n = Number(alive(k)?.value ?? 0) + 1; store.set(k, { value: String(n), expiresAt: alive(k)?.expiresAt ?? 0 }); return n; }),
    expire: jest.fn(async () => 1),
  };
  return { redis };
});

import request from 'supertest';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';

const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

if (url && /supabase\.co|supabase\.com|pooler\.supabase|onrender\.com/i.test(url)) {
  throw new Error('TEST_DATABASE_URL pointe vers un hébergeur distant : refusé (base locale jetable uniquement).');
}

const RUN = `sr${Date.now().toString(36)}`;
const HASH = `$2b$12$SESSREVO${RUN}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`.slice(0, 60);

describeDb('PostgreSQL réel : révocation immédiate des jetons d’accès (A-D13)', () => {
  let app: Express;
  let prisma: PrismaClient;
  let jwt: typeof import('../../src/utils/jwt.util');
  const ids = { owner: '', member: '', client: '' };
  const api = (p: string) => `/api/v1${p}`;
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  /** Ouvre une session réelle (ligne user_sessions) et renvoie ses jetons. */
  async function openSession(userId: string, role: string) {
    const session = await prisma.userSession.create({
      data: { userId, refreshHash: `fam-${RUN}-${Math.random().toString(36).slice(2)}`, expiresAt: new Date(Date.now() + 86_400_000) },
    });
    return {
      sessionId: session.id,
      accessToken: jwt.signAccessToken({ userId, role, sessionId: session.id }),
      refreshToken: jwt.signRefreshToken({ userId, sessionId: session.id, tokenFamily: session.refreshHash }),
    };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));
    jwt = await import('../../src/utils/jwt.util');
    const mk = (data: Parameters<PrismaClient['user']['create']>[0]['data']) =>
      prisma.user.create({ data, select: { id: true } }).then((u) => u.id);
    ids.owner = await mk({ email: `sa-${RUN}@example.test`, passwordHash: HASH, role: 'super_admin', status: 'active', mfaEnabled: false });
    ids.member = await mk({
      email: `mb-${RUN}@example.test`, passwordHash: HASH, role: 'admin', status: 'active', mfaEnabled: false, permissions: ['users.read'],
    });
    ids.client = await mk({
      email: `cl-${RUN}@example.test`, passwordHash: HASH, role: 'client', status: 'active',
      profile: { create: { firstName: 'Awa', lastName: 'Test' } },
    });
  }, 120_000);

  afterAll(async () => {
    if (!prisma) return;
    const users = Object.values(ids).filter(Boolean);
    await prisma.userSession.deleteMany({ where: { userId: { in: users } } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ userId: { in: users } }, { entityId: { in: users } }] } });
    await prisma.notification.deleteMany({ where: { userId: { in: users } } });
    await prisma.profile.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('session ouverte : le jeton d’accès est accepté', async () => {
    const member = await openSession(ids.member, 'admin');
    expect((await request(app).get(api('/admin/users')).set(bearer(member.accessToken))).status).toBe(200);
  });

  it('« Forcer la déconnexion » : le jeton d’accès du membre est refusé immédiatement', async () => {
    const owner = await openSession(ids.owner, 'super_admin');
    const member = await openSession(ids.member, 'admin');
    expect((await request(app).get(api('/admin/users')).set(bearer(member.accessToken))).status).toBe(200);

    const out = await request(app).post(api(`/admin/team/${ids.member}/force-logout`)).set(bearer(owner.accessToken));
    expect(out.status).toBe(200);

    const after = await request(app).get(api('/admin/users')).set(bearer(member.accessToken));
    expect(after.status).toBe(401);
    expect(after.body.code).toBe('SESSION_REVOKED');
    // Une nouvelle connexion (nouvelle session) fonctionne normalement.
    const again = await openSession(ids.member, 'admin');
    expect((await request(app).get(api('/admin/users')).set(bearer(again.accessToken))).status).toBe(200);
  });

  it('suspension puis réactivation : l’ancien jeton reste refusé (sa session a été fermée)', async () => {
    const owner = await openSession(ids.owner, 'super_admin');
    const client = await openSession(ids.client, 'client');
    expect((await request(app).get(api('/users/me')).set(bearer(client.accessToken))).status).toBe(200);

    expect((await request(app).put(api(`/admin/users/${ids.client}/status`)).set(bearer(owner.accessToken)).send({ status: 'suspended' })).status).toBe(200);
    expect((await request(app).put(api(`/admin/users/${ids.client}/status`)).set(bearer(owner.accessToken)).send({ status: 'active' })).status).toBe(200);

    const after = await request(app).get(api('/users/me')).set(bearer(client.accessToken));
    expect(after.status).toBe(401);
    expect(after.body.code).toBe('SESSION_REVOKED');
  });

  it('renouvellement : le jeton précédent reste accepté juste après, puis refusé si la session suivante est fermée', async () => {
    const client = await openSession(ids.client, 'client');
    const refreshed = await request(app).post(api('/auth/refresh-token')).send({ refreshToken: client.refreshToken });
    expect(refreshed.status).toBe(200);
    // Requête partie juste avant le renouvellement (ancien jeton d'accès) : acceptée.
    expect((await request(app).get(api('/users/me')).set(bearer(client.accessToken))).status).toBe(200);
    expect((await request(app).get(api('/users/me')).set(bearer(refreshed.body.accessToken))).status).toBe(200);

    // Toutes les sessions fermées (mot de passe réinitialisé, vol détecté…) : ancien et nouveau refusés.
    await prisma.userSession.deleteMany({ where: { userId: ids.client } });
    expect((await request(app).get(api('/users/me')).set(bearer(client.accessToken))).body.code).toBe('SESSION_REVOKED');
    expect((await request(app).get(api('/users/me')).set(bearer(refreshed.body.accessToken))).body.code).toBe('SESSION_REVOKED');
  });

  it('un jeton d’accès sans identifiant de session est refusé', async () => {
    const forged = (await import('jsonwebtoken')).default.sign(
      { userId: ids.client, role: 'client', type: 'access' }, keys.privateKey, { algorithm: 'RS256', expiresIn: 600 },
    );
    expect((await request(app).get(api('/users/me')).set(bearer(forged))).status).toBe(401);
  });
});
