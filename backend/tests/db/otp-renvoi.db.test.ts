/**
 * E2 (passe 2, C2-N1 / P2-N1) : « Renvoyer le code » pendant le délai minimal entre deux codes.
 * Le serveur n'envoie rien pendant ce délai : il doit le DIRE (resent: false, code
 * OTP_STILL_VALID, délai restant) et le code précédent doit rester valable. Après le délai :
 * nouveau code réellement envoyé (resent: true, délai annoncé).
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

// Redis en mémoire (délai entre deux codes, limites de fréquence).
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
    set: jest.fn(async (k: string, v: string, ...args: unknown[]) => {
      const exIndex = args.findIndex((a) => String(a).toUpperCase() === 'EX');
      const nx = args.some((a) => String(a).toUpperCase() === 'NX');
      if (nx && alive(k)) return null;
      store.set(k, { value: String(v), expiresAt: exIndex >= 0 ? Date.now() + Number(args[exIndex + 1]) * 1000 : 0 });
      return 'OK';
    }),
    setex: jest.fn(async (k: string, ttl: number, v: string) => { store.set(k, { value: String(v), expiresAt: Date.now() + ttl * 1000 }); return 'OK'; }),
    del: jest.fn(async (...k: string[]) => { k.flat().forEach((x) => store.delete(x)); return 1; }),
    ttl: jest.fn(async (k: string) => { const e = alive(k); return e ? (e.expiresAt ? Math.ceil((e.expiresAt - Date.now()) / 1000) : -1) : -2; }),
    exists: jest.fn(async (k: string) => (alive(k) ? 1 : 0)),
    incr: jest.fn(async (k: string) => { const n = Number(alive(k)?.value ?? 0) + 1; store.set(k, { value: String(n), expiresAt: alive(k)?.expiresAt ?? 0 }); return n; }),
    expire: jest.fn(async (k: string, ttl: number) => { const e = alive(k); if (e) e.expiresAt = Date.now() + ttl * 1000; return 1; }),
    /** Test : fin du délai minimal simulée (clé du délai supprimée). */
    __expireCooldowns: () => { [...store.keys()].filter((k) => k.startsWith('otp:cooldown:')).forEach((k) => store.delete(k)); },
  };
  return { redis };
});

// E-mail simulé : on capture le code envoyé (aucun envoi réel).
const mailbox: Array<{ to: string; html: string }> = [];
jest.mock('../../src/config/email', () => {
  const actual = jest.requireActual('../../src/config/email');
  return {
    ...actual,
    sendEmail: jest.fn(async (payload: { to: string; html: string }) => {
      mailbox.push({ to: payload.to, html: payload.html });
      return true;
    }),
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

const RUN = `otp${Date.now().toString(36)}`;
const PASSWORD = 'Renvoi-Code2Local';
const codesFor = (to: string) => mailbox
  .filter((m) => m.to === to)
  .map((m) => /\b(\d{6})\b/.exec(m.html.replace(/<[^>]+>/g, ' '))?.[1])
  .filter((c): c is string => Boolean(c));
const phoneOf = (n: number) => `+22177${String(Date.now() % 100000).padStart(5, '0')}${n}${n}`.slice(0, 13);

describeDb('PostgreSQL réel : renvoi du code pendant le délai minimal (E2)', () => {
  let app: Express;
  let prisma: PrismaClient;
  let expireCooldowns: () => void;
  const emails = [`a-${RUN}@example.test`, `b-${RUN}@example.test`];
  const api = (p: string) => `/api/v1${p}`;

  const register = (email: string, n: number) => request(app).post(api('/auth/register')).send({
    firstName: 'Renvoi', lastName: 'Code', countryCode: 'SN', phone: phoneOf(n), email, password: PASSWORD, role: 'client',
  });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));
    const { redis } = await import('../../src/config/redis');
    expireCooldowns = (redis as unknown as { __expireCooldowns: () => void }).__expireCooldowns;
  }, 120_000);

  afterAll(async () => {
    if (!prisma) return;
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.otpCode.deleteMany({ where: { userId: { in: ids } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userSession.deleteMany({ where: { userId: { in: ids } } });
    await prisma.profile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  it('pendant le délai : rien n’est envoyé, la réponse le dit et le code précédent reste valable', async () => {
    const email = emails[0];
    const created = await register(email, 1);
    expect(created.status).toBe(201);
    const [first] = codesFor(email);
    expect(first).toMatch(/^\d{6}$/);

    const resend = await request(app).post(api('/auth/resend-otp')).send({ email });
    expect(resend.status).toBe(200);
    expect(resend.body).toMatchObject({ resent: false, code: 'OTP_STILL_VALID' });
    expect(resend.body.retryAfter).toBeGreaterThan(0);
    expect(resend.body.retryAfter).toBeLessThanOrEqual(45);
    expect(resend.body.message).toMatch(/toujours valable/);
    expect(resend.body.message).not.toMatch(/Nouveau code envoyé/);
    expect(resend.body.delivery).toMatchObject({ channels: ['email'] });
    expect(codesFor(email)).toHaveLength(1); // aucun nouvel e-mail

    const verify = await request(app).post(api('/auth/verify-otp')).send({ email, code: first });
    expect(verify.status).toBe(200);
  });

  it('après le délai : nouveau code réellement envoyé, délai annoncé, ancien code remplacé', async () => {
    const email = emails[1];
    expect((await register(email, 2)).status).toBe(201);
    const [first] = codesFor(email);
    expireCooldowns();

    const resend = await request(app).post(api('/auth/resend-otp')).send({ email });
    expect(resend.status).toBe(200);
    expect(resend.body).toMatchObject({ resent: true, retryAfter: 45, message: 'Nouveau code envoyé.' });
    const codes = codesFor(email);
    expect(codes).toHaveLength(2);

    expect((await request(app).post(api('/auth/verify-otp')).send({ email, code: first })).status).not.toBe(200);
    expect((await request(app).post(api('/auth/verify-otp')).send({ email, code: codes[1] })).status).toBe(200);
  });
});
