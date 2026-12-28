/**
 * Équipe d'administration sur un VRAI PostgreSQL : plafond de délégation et protection des
 * super-administrateurs.
 * - Un membre ne peut accorder que des permissions qu'il détient, et ne gère pas un membre
 *   qui a des droits qu'il n'a pas.
 * - Une permission décochée n'est jamais accordée (le rôle prédéfini ne fait que pré-remplir).
 * - Un super-administrateur ne peut ni réinitialiser, ni suspendre, ni modifier, ni supprimer
 *   un autre super-administrateur : il reste toujours au moins un super-administrateur actif.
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
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';

const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

if (url && /supabase\.co|supabase\.com|pooler\.supabase|onrender\.com/i.test(url)) {
  throw new Error('TEST_DATABASE_URL pointe vers un hébergeur distant : refusé (base locale jetable uniquement).');
}

const RUN = `tg${Date.now().toString(36)}`;
const DOMAIN = `${RUN}.diagnostic.invalid`;
const NEW_PASSWORD = 'Equipe-Mot2Passe-Local';

describeDb('PostgreSQL réel : plafond de délégation et protection des super-administrateurs', () => {
  let app: Express;
  let prisma: PrismaClient;
  let hash = '';
  const ids = { s1: '', s2: '', a: '', peer: '', above: '' };
  const auth = (userId: string) => ({ Authorization: `Bearer uid:${userId}` });
  const api = (p: string) => `/api/v1/admin${p}`;
  const member = (local: string, extra: Record<string, unknown> = {}) => ({
    email: `${local}@${DOMAIN}`, password: NEW_PASSWORD, firstName: 'Membre', lastName: 'Test', ...extra,
  });
  const reload = (id: string) => prisma.user.findUnique({ where: { id }, select: { status: true, deletedAt: true, passwordHash: true, permissions: true } });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));
    hash = await bcrypt.hash('Initial-Mot2Passe-Local', 10);
    const mk = (local: string, role: 'admin' | 'super_admin', permissions: string[] = []) =>
      prisma.user.create({
        data: { email: `${local}@${DOMAIN}`, passwordHash: hash, role, status: 'active', permissions },
        select: { id: true },
      }).then((u) => u.id);
    ids.s1 = await mk('s1', 'super_admin');
    ids.s2 = await mk('s2', 'super_admin');
    ids.a = await mk('a', 'admin', ['admins.manage', 'users.read', 'reports.handle']);
    ids.peer = await mk('pair', 'admin', ['users.read']);
    ids.above = await mk('superieur', 'admin', ['users.read', 'settings.manage']);
  }, 60_000);

  afterAll(async () => {
    if (!prisma) return;
    const users = await prisma.user.findMany({ where: { email: { endsWith: `@${DOMAIN}` } }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { OR: [{ userId: { in: userIds } }, { entityId: { in: userIds } }] } });
    await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.mfaRecoveryCode.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined);
    await prisma.profile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  describe('plafond de délégation (membre titulaire de « admins.manage »)', () => {
    it('création avec une permission que l\'auteur n\'a pas : 403 PERMISSION_NOT_HELD, aucun compte créé', async () => {
      const res = await request(app).post(api('/team')).set(auth(ids.a))
        .send(member('escalade1', { permissions: ['users.read', 'settings.manage'] }));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('PERMISSION_NOT_HELD');
      expect(res.body.missing).toEqual(['settings.manage']);
      expect(await prisma.user.count({ where: { email: `escalade1@${DOMAIN}` } })).toBe(0);
    });

    it('rôle prédéfini plus large que ses droits (modérateur) : 403', async () => {
      const res = await request(app).post(api('/team')).set(auth(ids.a)).send(member('escalade2', { preset: 'moderator' }));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('PERMISSION_NOT_HELD');
      expect(res.body.missing).toEqual(['reviews.moderate']);
    });

    it('création dans la limite de ses droits : 201 avec exactement les permissions demandées', async () => {
      const res = await request(app).post(api('/team')).set(auth(ids.a))
        .send(member('autorise', { permissions: ['users.read'] }));
      expect(res.status).toBe(201);
      expect(res.body.member.permissions).toEqual(['users.read']);
    });

    it('modification d\'un pair avec une permission non détenue : 403, droits inchangés', async () => {
      const res = await request(app).patch(api(`/team/${ids.peer}`)).set(auth(ids.a))
        .send({ permissions: ['users.read', 'payments.refund'] });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('PERMISSION_NOT_HELD');
      expect((await reload(ids.peer))?.permissions).toEqual(['users.read']);
    });

    it('membre ayant des droits que l\'auteur n\'a pas : ni suspension, ni mot de passe, ni MFA, ni suppression', async () => {
      const before = await reload(ids.above);
      const suspend = await request(app).patch(api(`/team/${ids.above}`)).set(auth(ids.a)).send({ status: 'suspended' });
      const reset = await request(app).post(api(`/team/${ids.above}/reset-password`)).set(auth(ids.a)).send({ password: NEW_PASSWORD });
      const mfa = await request(app).post(api(`/team/${ids.above}/reset-mfa`)).set(auth(ids.a));
      const del = await request(app).delete(api(`/team/${ids.above}`)).set(auth(ids.a));
      for (const res of [suspend, reset, mfa, del]) {
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('TARGET_ABOVE_ACTOR');
      }
      const after = await reload(ids.above);
      expect(after?.status).toBe('active');
      expect(after?.deletedAt).toBeNull();
      expect(after?.passwordHash).toBe(before?.passwordHash);
    });

    it('membre dont les droits sont inclus dans ceux de l\'auteur : gestion possible (200)', async () => {
      const res = await request(app).patch(api(`/team/${ids.peer}`)).set(auth(ids.a)).send({ permissions: ['users.read', 'reports.handle'] });
      expect(res.status).toBe(200);
      expect(res.body.member.permissions).toEqual(['users.read', 'reports.handle']);
    });
  });

  describe('permission décochée (rôle prédéfini + liste cochée)', () => {
    it('la liste envoyée fait foi : une permission décochée n\'est pas accordée', async () => {
      const res = await request(app).post(api('/team')).set(auth(ids.s1))
        .send(member('decoche', { preset: 'moderator', permissions: ['users.read', 'reports.handle'] }));
      expect(res.status).toBe(201);
      expect([...res.body.member.permissions].sort()).toEqual(['reports.handle', 'users.read']);
    });

    it('rôle prédéfini seul : ses permissions sont appliquées', async () => {
      const res = await request(app).post(api('/team')).set(auth(ids.s1)).send(member('prereglage', { preset: 'moderator' }));
      expect(res.status).toBe(201);
      expect([...res.body.member.permissions].sort()).toEqual(['reports.handle', 'reviews.moderate', 'users.read']);
    });

    it('titre vide envoyé par le formulaire : remplacé par le libellé du rôle', async () => {
      const res = await request(app).post(api('/team')).set(auth(ids.s1))
        .send(member('titre', { preset: 'moderator', adminTitle: '' }));
      expect(res.status).toBe(201);
      expect(res.body.member.adminTitle).toBe('Modérateur');
    });
  });

  describe('super-administrateur contre super-administrateur', () => {
    it('réinitialiser le mot de passe d\'un autre super-admin : 403 SUPER_ADMIN_PROTECTED', async () => {
      const before = await reload(ids.s1);
      const res = await request(app).post(api(`/team/${ids.s1}/reset-password`)).set(auth(ids.s2)).send({ password: NEW_PASSWORD });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('SUPER_ADMIN_PROTECTED');
      expect((await reload(ids.s1))?.passwordHash).toBe(before?.passwordHash);
    });

    it('réinitialiser sa MFA : 403', async () => {
      const res = await request(app).post(api(`/team/${ids.s1}/reset-mfa`)).set(auth(ids.s2));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('SUPER_ADMIN_PROTECTED');
    });

    it('le suspendre ou modifier ses droits : 403, compte toujours actif', async () => {
      const suspend = await request(app).patch(api(`/team/${ids.s1}`)).set(auth(ids.s2)).send({ status: 'suspended' });
      const perms = await request(app).patch(api(`/team/${ids.s1}`)).set(auth(ids.s2)).send({ permissions: [] });
      for (const res of [suspend, perms]) {
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('SUPER_ADMIN_PROTECTED');
      }
      expect((await reload(ids.s1))?.status).toBe('active');
    });

    it('le supprimer : 403, compte intact', async () => {
      const res = await request(app).delete(api(`/team/${ids.s1}`)).set(auth(ids.s2));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('SUPER_ADMIN_PROTECTED');
      const s1 = await reload(ids.s1);
      expect(s1?.deletedAt).toBeNull();
      expect(s1?.status).toBe('active');
    });

    it('un super-admin gère toujours les membres ordinaires', async () => {
      const res = await request(app).post(api(`/team/${ids.peer}/reset-password`)).set(auth(ids.s1)).send({ password: NEW_PASSWORD });
      expect(res.status).toBe(200);
    });

    it('il reste au moins un super-administrateur actif', async () => {
      expect(await prisma.user.count({
        where: { id: { in: [ids.s1, ids.s2] }, role: 'super_admin', status: 'active', deletedAt: null },
      })).toBe(2);
    });
  });
});
