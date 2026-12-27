/**
 * Invitations de l'équipe d'administration (RBAC §5.6-5.7) : jeton à usage unique dont seul le
 * SHA-256 est stocké, 48 h maximum, révocable, acceptation sans session ouverte.
 * Codes attendus : 401 (sans jeton), 403 (permission ou plafond), 422 (validation),
 * 409 (adresse déjà utilisée, invitation close), 410 (jeton invalide), 429 (limite).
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

const sendEmail = jest.fn().mockResolvedValue(true);
jest.mock('../../src/config/email', () => ({
  ...jest.requireActual('../../src/config/email'),
  sendEmail: (...args: unknown[]) => sendEmail(...args),
}));

import request from 'supertest';
import { createHash } from 'crypto';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';

const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

if (url && /supabase\.co|supabase\.com|pooler\.supabase|onrender\.com/i.test(url)) {
  throw new Error('TEST_DATABASE_URL pointe vers un hébergeur distant : refusé (base locale jetable uniquement).');
}

const RUN = `iv${Date.now().toString(36)}`;
const DOMAIN = `${RUN}.diagnostic.invalid`;
const HASH = `$2b$12$INVITEHASH${RUN}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`;
const STRONG = 'Invitation-Locale-2026';

describeDb('PostgreSQL réel — invitations de l\'équipe', () => {
  let app: Express;
  let prisma: PrismaClient;
  const ids = { s: '', m: '', n: '', existing: '' };
  const auth = (userId: string) => ({ Authorization: `Bearer uid:${userId}` });
  const admin = (p: string) => `/api/v1/admin/team/invitations${p}`;
  const pub = (p: string) => `/api/v1/auth/invitations${p}`;
  const sha = (t: string) => createHash('sha256').update(t).digest('hex');
  /** Jeton lu dans le dernier e-mail envoyé (lien `…/invitation#t=<jeton>`). */
  const lastToken = () => {
    const payload = sendEmail.mock.calls.at(-1)?.[0] as { html: string };
    const match = /#t=([A-Za-z0-9_-]{20,})/.exec(payload.html);
    if (!match) throw new Error('jeton absent de l\'e-mail');
    return match[1];
  };
  const invite = (by: string, body: Record<string, unknown>) => request(app).post(admin('')).set(auth(by)).send(body);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));
    const mk = (local: string, role: 'admin' | 'super_admin' | 'client', permissions: string[] = []) =>
      prisma.user.create({ data: { email: `${local}@${DOMAIN}`, passwordHash: HASH, role, status: 'active', permissions }, select: { id: true } })
        .then((u) => u.id);
    ids.s = await mk('s', 'super_admin');
    ids.m = await mk('m', 'admin', ['admins.manage', 'users.read']);
    ids.n = await mk('n', 'admin', ['users.read']);
    ids.existing = await mk('existant', 'client');
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.adminInvitation.deleteMany({ where: { email: { endsWith: DOMAIN } } });
    const users = await prisma.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { OR: [{ userId: { in: userIds } }, { entityId: { in: userIds } }] } });
    await prisma.profile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  beforeEach(() => sendEmail.mockClear().mockResolvedValue(true));

  it('401 sans jeton ; 403 sans « admins.manage »', async () => {
    expect((await request(app).get(admin(''))).status).toBe(401);
    expect((await request(app).post(admin('')).send({ email: `x@${DOMAIN}` })).status).toBe(401);
    expect((await request(app).get(admin('')).set(auth(ids.n))).status).toBe(403);
    expect((await invite(ids.n, { email: `x@${DOMAIN}`, preset: 'moderator' })).status).toBe(403);
  });

  it('422 : adresse invalide, champ inconnu (rôle, mot de passe), prédéfini inconnu', async () => {
    expect((await invite(ids.s, { email: 'pas-une-adresse' })).status).toBe(422);
    expect((await invite(ids.s, { email: `x@${DOMAIN}`, role: 'super_admin' })).status).toBe(422);
    expect((await invite(ids.s, { email: `x@${DOMAIN}`, password: 'Choisi-Par-Un-Tiers1' })).status).toBe(422);
    expect((await invite(ids.s, { email: `x@${DOMAIN}`, preset: 'inexistant' })).status).toBe(422);
  });

  it('plafond de délégation : un gestionnaire n\'invite qu\'avec ses propres droits', async () => {
    const above = await invite(ids.m, { email: `plafond@${DOMAIN}`, permissions: ['settings.manage'] });
    expect(above.status).toBe(403);
    expect(above.body.code).toBe('PERMISSION_NOT_HELD');
    const manage = await invite(ids.m, { email: `plafond@${DOMAIN}`, permissions: ['admins.manage'] });
    expect(manage.status).toBe(403);
    expect(manage.body.code).toBe('SUPER_ADMIN_ONLY');
    const ok = await invite(ids.m, { email: `plafond@${DOMAIN}`, permissions: ['users.read'] });
    expect(ok.status).toBe(201);
  });

  it('création : e-mail envoyé, jeton jamais renvoyé ni stocké en clair, échéance ≤ 48 h, journalisée', async () => {
    const res = await invite(ids.s, { email: `Ops@${DOMAIN}`, preset: 'ops_manager', adminTitle: 'Opérations' });
    expect(res.status).toBe(201);
    expect(res.body.emailSent).toBe(true);
    expect(res.body.link).toBeUndefined();
    const token = lastToken();
    expect(JSON.stringify(res.body)).not.toContain(token);
    const row = await prisma.adminInvitation.findFirstOrThrow({ where: { email: `ops@${DOMAIN}` } });
    expect(row.tokenHash).toBe(sha(token));
    expect(row.tokenHash).not.toBe(token);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeLessThanOrEqual(48 * 3600_000);
    expect(row.emailSentAt).not.toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'admin.invitation.created', userId: ids.s } })).toBeGreaterThanOrEqual(1);

    const list = await request(app).get(admin('')).set(auth(ids.s));
    expect(list.status).toBe(200);
    const item = list.body.data.find((i: { email: string }) => i.email === `ops@${DOMAIN}`);
    expect(item).toMatchObject({ status: 'pending', preset: 'ops_manager', adminTitle: 'Opérations' });
    expect(JSON.stringify(list.body)).not.toMatch(/token/i);
  });

  it('acceptation : compte admin aux droits exacts, aucune session, usage unique', async () => {
    await invite(ids.s, { email: `mod@${DOMAIN}`, preset: 'moderator' });
    const token = lastToken();
    const inspect = await request(app).post(pub('/inspect')).send({ token });
    expect(inspect.status).toBe(200);
    expect(inspect.body.email).not.toBe(`mod@${DOMAIN}`);
    expect(inspect.body.email).toMatch(/\*/);
    expect((await request(app).post(pub('/inspect')).send({ token: 'x'.repeat(43) })).status).toBe(410);

    const weak = await request(app).post(pub('/accept')).send({ token, firstName: 'Awa', lastName: 'Test', password: 'faible' });
    expect(weak.status).toBe(422);
    const ok = await request(app).post(pub('/accept')).send({ token, firstName: 'Awa', lastName: 'Test', password: STRONG });
    expect(ok.status).toBe(201);
    expect(ok.body.accessToken).toBeUndefined();
    expect(ok.headers['set-cookie']).toBeUndefined();
    const user = await prisma.user.findFirstOrThrow({ where: { email: `mod@${DOMAIN}` } });
    expect(user).toMatchObject({ role: 'admin', status: 'active', mfaEnabled: true, isOwner: false });
    expect([...(user.permissions as string[])].sort()).toEqual(['reports.handle', 'reviews.moderate', 'users.read']);

    const again = await request(app).post(pub('/accept')).send({ token, firstName: 'Awa', lastName: 'Test', password: STRONG });
    expect(again.status).toBe(410);
    expect(again.body.code).toBe('INVITATION_INVALID');
  });

  it('adresse déjà utilisée : 409 à l\'invitation (aucune promotion d\'un compte existant)', async () => {
    const res = await invite(ids.s, { email: `existant@${DOMAIN}`, preset: 'moderator' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');
  });

  it('révocation en un clic, renvoi (ancien jeton invalide), échéance dépassée', async () => {
    const created = await invite(ids.s, { email: `rev@${DOMAIN}`, preset: 'support_manager' });
    const revokedToken = lastToken();
    const revoke = await request(app).post(admin(`/${created.body.invitation.id}/revoke`)).set(auth(ids.s));
    expect(revoke.status).toBe(200);
    expect((await request(app).post(pub('/inspect')).send({ token: revokedToken })).status).toBe(410);
    expect((await request(app).post(admin(`/${created.body.invitation.id}/revoke`)).set(auth(ids.s))).status).toBe(409);

    const second = await invite(ids.s, { email: `renvoi@${DOMAIN}`, preset: 'support_manager' });
    const oldToken = lastToken();
    const resend = await request(app).post(admin(`/${second.body.invitation.id}/resend`)).set(auth(ids.s));
    expect(resend.status).toBe(200);
    const newToken = lastToken();
    expect(newToken).not.toBe(oldToken);
    expect((await request(app).post(pub('/inspect')).send({ token: oldToken })).status).toBe(410);
    expect((await request(app).post(pub('/inspect')).send({ token: newToken })).status).toBe(200);

    await prisma.adminInvitation.update({ where: { id: second.body.invitation.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await request(app).post(pub('/accept')).send({ token: newToken, firstName: 'A', lastName: 'B', password: STRONG });
    expect(expired.status).toBe(410);
  });

  it('identifiant d\'invitation mal formé ou inconnu : 404, jamais 500', async () => {
    expect((await request(app).post(admin('/pas-un-id/revoke')).set(auth(ids.s))).status).toBe(404);
    expect((await request(app).post(admin('/00000000-0000-4000-8000-000000000000/resend')).set(auth(ids.s))).status).toBe(404);
  });

  it('e-mail non parti : lien rendu une seule fois pour copie manuelle, journalisé', async () => {
    sendEmail.mockResolvedValueOnce(false);
    const res = await invite(ids.s, { email: `manuel@${DOMAIN}`, preset: 'moderator' });
    expect(res.status).toBe(201);
    expect(res.body.emailSent).toBe(false);
    expect(res.body.link).toMatch(/\/invitation#t=[A-Za-z0-9_-]{20,}$/);
    const row = await prisma.adminInvitation.findFirstOrThrow({ where: { email: `manuel@${DOMAIN}` } });
    expect(row.emailSentAt).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'admin.invitation.link_shown', entityId: row.id } })).toBe(1);
  });

  it('la base refuse une échéance au-delà de 48 h', async () => {
    await expect(prisma.adminInvitation.create({
      data: { email: `long@${DOMAIN}`, tokenHash: sha(`long-${RUN}`), invitedById: ids.s, expiresAt: new Date(Date.now() + 49 * 3600_000) },
    })).rejects.toThrow(/admin_invitations_expiry_max_48h/);
  });

  it('429 sur les routes publiques après 10 essais depuis la même adresse', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      statuses.push((await request(app).post(pub('/inspect')).send({ token: 'y'.repeat(43) })).status);
    }
    expect(statuses).toContain(429);
    const limited = await request(app).post(pub('/accept')).send({ token: 'y'.repeat(43), firstName: 'A', lastName: 'B', password: STRONG });
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('INVITATION_RATE_LIMIT');
  });
});
