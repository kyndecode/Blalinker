/**
 * Profil (PATCH /users/me) sur un VRAI PostgreSQL : changer l'adresse e-mail du compte exige
 * le mot de passe actuel. Un jeton d'accès seul (15 min) ne doit jamais suffire à prendre
 * durablement le contrôle d'un compte (adresse remplacée puis « mot de passe oublié »).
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
  verifyAccessToken: (token: string) => {
    const [, userId] = token.split(':');
    return { userId, role: 'unknown' };
  },
  isTokenRevoked: jest.fn().mockResolvedValue(false),
}));

const mailbox: Array<{ to: string; subject: string }> = [];
jest.mock('../../src/config/email', () => {
  const actual = jest.requireActual('../../src/config/email');
  return {
    ...actual,
    sendEmail: jest.fn(async (payload: { to: string; subject: string }) => {
      mailbox.push({ to: payload.to, subject: payload.subject });
      return true;
    }),
  };
});

import request from 'supertest';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';

const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

if (url && /supabase\.co|supabase\.com|pooler\.supabase|onrender\.com/i.test(url)) {
  throw new Error('TEST_DATABASE_URL pointe vers un hébergeur distant : refusé (base locale jetable uniquement).');
}

const RUN = `me${Date.now().toString(36)}`;
const PASSWORD = 'Profil-Mot2Passe-Local';

describeDb('PostgreSQL réel : changement d\'adresse e-mail protégé par le mot de passe actuel', () => {
  let app: Express;
  let prisma: PrismaClient;
  const ids = { client: '', superAdmin: '', google: '', limited: '' };
  const mail = (local: string) => `${local}-${RUN}@diagnostic.invalid`;
  const auth = (userId: string) => ({ Authorization: `Bearer uid:${userId}` });
  const emailOf = async (id: string) => (await prisma.user.findUnique({ where: { id }, select: { email: true } }))?.email;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));
    const hash = await bcrypt.hash(PASSWORD, 10);
    const mk = (email: string, role: 'client' | 'super_admin', passwordHash = hash) =>
      prisma.user.create({
        data: { email, passwordHash, role, status: 'active', profile: { create: { firstName: 'Awa', lastName: 'Test' } } },
        select: { id: true },
      }).then((u) => u.id);
    ids.client = await mk(mail('client'), 'client');
    ids.superAdmin = await mk(mail('super'), 'super_admin');
    // Compte créé par Google : mot de passe aléatoire que son titulaire ne connaît pas.
    ids.google = await mk(mail('google'), 'client', await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10));
    ids.limited = await mk(mail('limite'), 'client');
  }, 60_000);

  afterAll(async () => {
    if (!prisma) return;
    const users = Object.values(ids).filter(Boolean);
    await prisma.auditLog.deleteMany({ where: { userId: { in: users } } });
    await prisma.userSession.deleteMany({ where: { userId: { in: users } } });
    await prisma.profile.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('sans mot de passe actuel : 403 CURRENT_PASSWORD_REQUIRED, adresse inchangée', async () => {
    const res = await request(app).patch('/api/v1/users/me').set(auth(ids.client)).send({ email: mail('pirate1') });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CURRENT_PASSWORD_REQUIRED');
    expect(await emailOf(ids.client)).toBe(mail('client'));
  });

  it('super-admin avec un jeton seul : refusé de la même façon (aucune prise durable du compte)', async () => {
    const res = await request(app).patch('/api/v1/users/me').set(auth(ids.superAdmin)).send({ email: mail('pirate2') });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CURRENT_PASSWORD_REQUIRED');
    expect(await emailOf(ids.superAdmin)).toBe(mail('super'));
  });

  it('mot de passe actuel incorrect : 403 INVALID_CURRENT_PASSWORD, adresse inchangée', async () => {
    const res = await request(app).patch('/api/v1/users/me').set(auth(ids.client))
      .send({ email: mail('pirate3'), currentPassword: 'Faux-Mot2Passe' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('INVALID_CURRENT_PASSWORD');
    expect(await emailOf(ids.client)).toBe(mail('client'));
  });

  it('compte Google (mot de passe inconnu) : refus explicite qui indique comment faire', async () => {
    const res = await request(app).patch('/api/v1/users/me').set(auth(ids.google)).send({ email: mail('autre') });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CURRENT_PASSWORD_REQUIRED');
    expect(res.body.error).toMatch(/Google/);
    expect(res.body.error).toMatch(/mot de passe oublié/i);
    expect(await emailOf(ids.google)).toBe(mail('google'));
  });

  it('même adresse renvoyée par le formulaire de profil : aucun mot de passe exigé (pas de régression)', async () => {
    const res = await request(app).patch('/api/v1/users/me').set(auth(ids.client))
      .send({ firstName: 'Awa', lastName: 'Modifiée', email: mail('client').toUpperCase() });
    expect(res.status).toBe(200);
    expect(await emailOf(ids.client)).toBe(mail('client'));
  });

  it('bon mot de passe : adresse changée, avis envoyé à l\'ANCIENNE adresse, action journalisée', async () => {
    mailbox.length = 0;
    const res = await request(app).patch('/api/v1/users/me').set(auth(ids.client))
      .send({ email: mail('nouvelle'), currentPassword: PASSWORD });
    expect(res.status).toBe(200);
    expect(await emailOf(ids.client)).toBe(mail('nouvelle'));
    expect(mailbox.some((m) => m.to === mail('client'))).toBe(true);
    const audit = await prisma.auditLog.findFirst({ where: { userId: ids.client, action: 'user.email.changed' } });
    expect(audit).not.toBeNull();
    // Le journal ne contient aucune adresse complète.
    expect(JSON.stringify(audit)).not.toContain(mail('nouvelle'));
    expect(JSON.stringify(audit)).not.toContain(mail('client'));
  });

  it('le mot de passe actuel n\'est jamais renvoyé ni accepté hors changement d\'adresse', async () => {
    const res = await request(app).patch('/api/v1/users/me').set(auth(ids.client))
      .send({ city: 'Dakar', currentPassword: 'Faux-Mot2Passe' });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('Faux-Mot2Passe');
  });

  it('essais répétés d\'un mauvais mot de passe : 429 après 5 échecs pour le même compte', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await request(app).patch('/api/v1/users/me').set(auth(ids.limited))
        .send({ email: mail(`essai${i}`), currentPassword: `Faux-${i}` });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).toEqual([403, 403, 403, 403, 403]);
    expect(statuses[5]).toBe(429);
    expect(await emailOf(ids.limited)).toBe(mail('limite'));
  });
});
