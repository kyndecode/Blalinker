/**
 * Renouvellement de session : fenêtre de tolérance de 30 s pour le jeton qui vient d'être
 * tourné (réponse perdue : page rechargée pendant le renouvellement, coupure réseau).
 * - Dans la fenêtre, MÊME navigateur : la MÊME paire de jetons est renvoyée (aucune nouvelle
 *   session, aucune chaîne de rotations).
 * - Hors fenêtre : détection de vol inchangée (toutes les sessions fermées).
 * - Jamais après une déconnexion, jamais depuis un autre navigateur, jamais en clair dans Redis.
 * Vrais jetons RS256, vrai PostgreSQL, Redis en mémoire.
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

const mockStore = new Map<string, { value: string; expiresAt: number }>();
jest.mock('../../src/config/redis', () => {
  const alive = (k: string) => {
    const e = mockStore.get(k);
    if (!e) return undefined;
    if (e.expiresAt && e.expiresAt < Date.now()) { mockStore.delete(k); return undefined; }
    return e;
  };
  return {
    redis: {
      status: 'ready',
      on: jest.fn(),
      ping: jest.fn(async () => 'PONG'),
      get: jest.fn(async (k: string) => alive(k)?.value ?? null),
      set: jest.fn(async (k: string, v: string, ...args: unknown[]) => {
        const exIndex = args.findIndex((a) => String(a).toUpperCase() === 'EX');
        mockStore.set(k, { value: String(v), expiresAt: exIndex >= 0 ? Date.now() + Number(args[exIndex + 1]) * 1000 : 0 });
        return 'OK';
      }),
      setex: jest.fn(async (k: string, ttl: number, v: string) => { mockStore.set(k, { value: String(v), expiresAt: Date.now() + ttl * 1000 }); return 'OK'; }),
      del: jest.fn(async (...k: string[]) => { k.flat().forEach((x) => mockStore.delete(x)); return 1; }),
      ttl: jest.fn(async (k: string) => { const e = alive(k); return e ? Math.ceil((e.expiresAt - Date.now()) / 1000) : -2; }),
      exists: jest.fn(async (k: string) => (alive(k) ? 1 : 0)),
      incr: jest.fn(async (k: string) => { const n = Number(alive(k)?.value ?? 0) + 1; mockStore.set(k, { value: String(n), expiresAt: alive(k)?.expiresAt ?? 0 }); return n; }),
      expire: jest.fn(async (k: string, ttl: number) => { const e = alive(k); if (e) e.expiresAt = Date.now() + ttl * 1000; return 1; }),
    },
  };
});

import request from 'supertest';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';

const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

if (url && /supabase\.co|supabase\.com|pooler\.supabase|onrender\.com/i.test(url)) {
  throw new Error('TEST_DATABASE_URL pointe vers un hébergeur distant : refusé (base locale jetable uniquement).');
}

const RUN = `rg${Date.now().toString(36)}`;
const UA = 'Mozilla/5.0 (Linux; Android 13) Chrome/120 Mobile';

describeDb('PostgreSQL réel : fenêtre de tolérance du renouvellement de session', () => {
  let app: Express;
  let prisma: PrismaClient;
  let userId = '';
  const refresh = (token: string, ua = UA) => request(app).post('/api/v1/auth/refresh-token').set('User-Agent', ua).send({ refreshToken: token });
  const sessions = () => prisma.userSession.count({ where: { userId } });
  const newSession = async () => {
    const { AuthService } = await import('../../src/modules/auth/auth.service');
    const svc = new AuthService() as unknown as {
      _generateTokens: (id: string, role: string, ctx: { method: string; silent?: boolean }) => Promise<{ accessToken: string; refreshToken: string }>;
    };
    return svc._generateTokens(userId, 'client', { method: 'password', silent: true });
  };
  /** Simule l'écoulement des fenêtres (clés Redis expirées). */
  const expireWindows = () => {
    for (const k of [...mockStore.keys()]) if (/^refresh:(replay|rotated):/.test(k)) mockStore.delete(k);
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));
    userId = (await prisma.user.create({
      data: { email: `grace-${RUN}@diagnostic.invalid`, passwordHash: 'x', role: 'client', status: 'active' },
      select: { id: true },
    })).id;
  }, 60_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { userId } });
    await prisma.userSession.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.userSession.deleteMany({ where: { userId } });
    mockStore.clear();
  });

  it('réponse perdue puis rechargement : l\'ancien jeton renvoie la MÊME paire, une seule session', async () => {
    const t0 = await newSession();
    const first = await refresh(t0.refreshToken);
    expect(first.status).toBe(200);
    // La réponse n'est jamais arrivée : le navigateur renvoie l'ancien jeton.
    const replay = await refresh(t0.refreshToken);
    expect(replay.status).toBe(200);
    expect(replay.body.refreshToken).toBe(first.body.refreshToken);
    expect(replay.body.accessToken).toBe(first.body.accessToken);
    expect(await sessions()).toBe(1);
    // La paire reçue reste utilisable normalement.
    const next = await refresh(first.body.refreshToken);
    expect(next.status).toBe(200);
    expect(await sessions()).toBe(1);
  });

  it('renouvellements simultanés avec le même jeton : tous reçoivent la même paire, aucune session fermée', async () => {
    const other = await newSession();
    const t0 = await newSession();
    const results = await Promise.all([1, 2, 3].map(() => refresh(t0.refreshToken)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(new Set(results.map((r) => r.body.refreshToken)).size).toBe(1);
    expect(await sessions()).toBe(2);
    expect((await refresh(other.refreshToken)).status).toBe(200);
  });

  it('hors fenêtre : réutilisation = vol présumé, toutes les sessions fermées (inchangé)', async () => {
    const other = await newSession();
    const t0 = await newSession();
    expect((await refresh(t0.refreshToken)).status).toBe(200);
    expireWindows();
    const reuse = await refresh(t0.refreshToken);
    expect(reuse.status).toBe(401);
    expect(await sessions()).toBe(0);
    expect((await refresh(other.refreshToken)).status).toBe(401);
    // Vol présumé : trace dans le journal d'audit (aucun jeton enregistré).
    const logs = await prisma.auditLog.findMany({ where: { userId, action: 'auth.refresh.reuse_detected' } });
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(logs)).not.toContain(t0.refreshToken);
  });

  it('autre navigateur dans la fenêtre : aucun jeton remis (409), sessions intactes', async () => {
    const t0 = await newSession();
    const first = await refresh(t0.refreshToken);
    const thief = await refresh(t0.refreshToken, 'curl/8.4.0');
    expect(thief.status).toBe(409);
    expect(thief.body).not.toHaveProperty('refreshToken');
    expect(await sessions()).toBe(1);
    expect((await refresh(first.body.refreshToken)).status).toBe(200);
  });

  it('après déconnexion de la nouvelle session : l\'ancien jeton n\'obtient plus rien', async () => {
    const t0 = await newSession();
    const first = await refresh(t0.refreshToken);
    const out = await request(app).post('/api/v1/auth/logout').set('Authorization', `Bearer ${first.body.accessToken}`).send({ refreshToken: first.body.refreshToken });
    expect(out.status).toBe(200);
    const replay = await refresh(t0.refreshToken);
    expect([401, 409]).toContain(replay.status);
    expect(replay.body).not.toHaveProperty('refreshToken');
    expect(await sessions()).toBe(0);
  });

  it('déconnexion avec l\'ancien jeton pendant un renouvellement en vol : la nouvelle session est fermée aussi', async () => {
    const t0 = await newSession();
    const inFlight = await refresh(t0.refreshToken); // réponse ignorée par le site (déconnexion demandée)
    const out = await request(app).post('/api/v1/auth/logout').set('Authorization', `Bearer ${t0.accessToken}`).send({ refreshToken: t0.refreshToken });
    expect(out.status).toBe(200);
    expect(await sessions()).toBe(0);
    expect((await refresh(inFlight.body.refreshToken)).status).toBe(401);
    const replay = await refresh(t0.refreshToken);
    expect(replay.status).toBe(401);
    expect(replay.body).not.toHaveProperty('refreshToken');
  });

  it('après une seconde rotation : l\'ancien jeton ne relance aucune chaîne (409)', async () => {
    const t0 = await newSession();
    const first = await refresh(t0.refreshToken);
    const second = await refresh(first.body.refreshToken);
    expect(second.status).toBe(200);
    const stale = await refresh(t0.refreshToken);
    expect(stale.status).toBe(409);
    expect(await sessions()).toBe(1);
  });

  it('aucun jeton en clair dans Redis', async () => {
    const t0 = await newSession();
    const first = await refresh(t0.refreshToken);
    const dump = JSON.stringify([...mockStore.values()].map((e) => e.value));
    expect(dump).not.toContain(first.body.refreshToken);
    expect(dump).not.toContain(first.body.accessToken);
  });
});
