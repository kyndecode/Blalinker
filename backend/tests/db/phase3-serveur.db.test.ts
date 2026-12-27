/**
 * Phase 3 (2026-12-27) : défauts relevés par les testeurs Client, Prestataire et
 * Administration, corrigés côté serveur (voie D1). Un bloc par défaut.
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
import { countNotifications } from './notifications.helper';

const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

if (url && /supabase\.co|supabase\.com|pooler\.supabase|onrender\.com/i.test(url)) {
  throw new Error('TEST_DATABASE_URL pointe vers un hébergeur distant : refusé (base locale jetable uniquement).');
}

const RUN = `ph${Date.now().toString(36)}`;
const HASH = `$2b$12$PHASE3D1${RUN}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`.slice(0, 60);
const PIECE = 'https://res.cloudinary.com/demo/image/authenticated/v17/bla/kyc/x/piece.jpg';
const FUTURE = new Date(Date.now() + 3 * 24 * 3600_000).toISOString();

describeDb('PostgreSQL réel : corrections serveur de la phase 3 (voie D1)', () => {
  let app: Express;
  let prisma: PrismaClient;
  const ids = {
    superAdmin: '', kycAdmin: '', client: '', client2: '',
    pPending: '', pReject: '', pVerified: '', pUnavail: '',
    parent: '', child: '', child2: '', serviceVerified: '', serviceUnavail: '',
  };
  const extraUsers: string[] = [];
  const extraCategories: string[] = [];
  const auth = (userId: string) => ({ Authorization: `Bearer uid:${userId}` });
  const api = (path: string) => `/api/v1${path}`;
  const mk = (data: Parameters<PrismaClient['user']['create']>[0]['data']) =>
    prisma.user.create({ data, select: { id: true } }).then((u) => u.id);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));

    ids.parent = (await prisma.category.create({ data: { name: `Bâtiment ${RUN}`, slug: `batiment-${RUN}` } })).id;
    ids.child = (await prisma.category.create({ data: { name: `Plomberie ${RUN}`, slug: `plomberie-${RUN}`, parentId: ids.parent } })).id;
    ids.child2 = (await prisma.category.create({ data: { name: `Peinture ${RUN}`, slug: `peinture-${RUN}`, parentId: ids.parent } })).id;

    ids.superAdmin = await mk({ email: `sa-${RUN}@example.test`, passwordHash: HASH, role: 'super_admin', status: 'active' });
    ids.kycAdmin = await mk({
      email: `kyc-${RUN}@example.test`, passwordHash: HASH, role: 'admin', status: 'active',
      permissions: ['users.read', 'providers.read', 'providers.verify', 'stats.read', 'reports.handle', 'contacts.handle'],
    });
    ids.client = await mk({
      email: `c1-${RUN}@example.test`, passwordHash: HASH, role: 'client', status: 'active',
      profile: { create: { firstName: 'Mariam', lastName: `Client ${RUN}` } },
    });
    ids.client2 = await mk({
      email: `c2-${RUN}@example.test`, passwordHash: HASH, role: 'client', status: 'active',
      profile: { create: { firstName: 'Ibrahima', lastName: `Client ${RUN}` } },
    });
    ids.pPending = await mk({
      email: `pp-${RUN}@example.test`, passwordHash: HASH, role: 'provider', status: 'active',
      profile: { create: { firstName: 'Awa', lastName: `Attente ${RUN}`, city: 'Abidjan', idCardUrl: PIECE } },
      providerProfile: { create: { businessName: `Attente ${RUN}` } },
    });
    ids.pReject = await mk({
      email: `pr-${RUN}@example.test`, passwordHash: HASH, role: 'provider', status: 'pending',
      profile: { create: { firstName: 'Kofi', lastName: `Refus ${RUN}`, city: 'Bouaké', idCardUrl: PIECE } },
      providerProfile: { create: { businessName: `Refus ${RUN}` } },
    });
    ids.pVerified = await mk({
      email: `pv-${RUN}@example.test`, passwordHash: HASH, role: 'provider', status: 'active',
      profile: { create: { firstName: 'Seydou', lastName: `Verifie ${RUN}`, city: 'Abidjan', idCardUrl: PIECE, idVerified: true, latitude: 5.35, longitude: -4.0 } },
      providerProfile: { create: { businessName: `Verifie ${RUN}`, isAvailable: true, ratingAverage: 4.5, ratingCount: 2, completedJobs: 7 } },
    });
    ids.pUnavail = await mk({
      email: `pu-${RUN}@example.test`, passwordHash: HASH, role: 'provider', status: 'active',
      profile: { create: { firstName: 'Fatou', lastName: `Indispo ${RUN}`, city: 'Abidjan', idVerified: true, latitude: 5.36, longitude: -4.01 } },
      providerProfile: { create: { businessName: `Indispo ${RUN}`, isAvailable: false } },
    });
    ids.serviceVerified = (await prisma.providerService.create({
      data: { providerId: ids.pVerified, categoryId: ids.child, title: `Dépannage plomberie ${RUN}`, price: 15000 },
    })).id;
    ids.serviceUnavail = (await prisma.providerService.create({
      data: { providerId: ids.pUnavail, categoryId: ids.child, title: `Fuite ${RUN}`, price: 10000 },
    })).id;
  }, 120_000);

  afterAll(async () => {
    if (!prisma) return;
    const users = [...Object.entries(ids).filter(([k]) => !['parent', 'child', 'child2', 'serviceVerified', 'serviceUnavail'].includes(k)).map(([, v]) => v), ...extraUsers].filter(Boolean);
    await prisma.notification.deleteMany({ where: { userId: { in: users } } });
    await prisma.report.deleteMany({ where: { OR: [{ reporterId: { in: users } }, { reportedId: { in: users } }] } });
    await prisma.transaction.deleteMany({ where: { payerId: { in: users } } });
    await prisma.review.deleteMany({ where: { OR: [{ reviewerId: { in: users } }, { reviewedId: { in: users } }] } });
    await prisma.booking.deleteMany({ where: { OR: [{ clientId: { in: users } }, { providerId: { in: users } }] } });
    await prisma.providerService.deleteMany({ where: { providerId: { in: users } } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ userId: { in: users } }, { entityId: { in: users } }] } });
    await prisma.userSession.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.category.deleteMany({ where: { id: { in: [ids.child, ids.child2, ...extraCategories] } } });
    await prisma.category.deleteMany({ where: { id: ids.parent } });
    await prisma.$disconnect();
  });

  // ─── A-D1 : page Prestataires de l'administration ──────────────────────────
  describe('A-D1 : GET /admin/providers au format imbriqué', () => {
    it('chaque ligne porte e-mail, statut, profil et profil prestataire (sans URL de pièce)', async () => {
      const res = await request(app).get(api(`/admin/providers?search=${RUN}&limit=50`)).set(auth(ids.kycAdmin));
      expect(res.status).toBe(200);
      const row = res.body.data.find((r: { id: string }) => r.id === ids.pVerified);
      expect(row).toMatchObject({
        id: ids.pVerified,
        email: `pv-${RUN}@example.test`,
        status: 'active',
        profile: { firstName: 'Seydou', lastName: `Verifie ${RUN}`, city: 'Abidjan', idVerified: true, kycStatus: 'verified' },
        providerProfile: { isAvailable: true, ratingCount: 2, completedJobs: 7 },
      });
      expect(Number(row.providerProfile.ratingAverage)).toBe(4.5);
      expect(JSON.stringify(res.body)).not.toMatch(/idCardUrl|passwordHash|mfaSecret|res\.cloudinary/);
    });
  });

  // ─── A-D2 : pièce refusée distincte, compteur et filtre KYC ───────────────
  describe('A-D2 : état « refusée », compteur et filtre « à traiter »', () => {
    const pendingCount = async () => {
      const res = await request(app).get(api('/admin/dashboard')).set(auth(ids.kycAdmin));
      expect(res.status).toBe(200);
      return res.body.users.pendingVerification as number;
    };

    it('le compteur ignore les comptes supprimés et les clients qui ont une pièce', async () => {
      const before = await pendingCount();
      extraUsers.push(await mk({
        email: `pdel-${RUN}@example.test`, passwordHash: HASH, role: 'provider', status: 'active', deletedAt: new Date(),
        profile: { create: { firstName: 'Supprime', lastName: RUN, idCardUrl: PIECE } },
      }));
      extraUsers.push(await mk({
        email: `cpiece-${RUN}@example.test`, passwordHash: HASH, role: 'client', status: 'active',
        profile: { create: { firstName: 'Client', lastName: `Piece ${RUN}`, idCardUrl: PIECE } },
      }));
      expect(await pendingCount()).toBe(before);
    });

    it('refus motivé : la pièce passe « refusée » avec le motif, n’est plus comptée ni validable', async () => {
      const before = await pendingCount();
      const refused = await request(app).post(api(`/admin/users/${ids.pReject}/verify-id`)).set(auth(ids.kycAdmin))
        .send({ approved: false, comment: 'Pièce illisible, merci d’en envoyer une nouvelle.' });
      expect(refused.status).toBe(200);
      expect(await pendingCount()).toBe(before - 1);

      const fiche = await request(app).get(api(`/admin/users/${ids.pReject}`)).set(auth(ids.kycAdmin));
      expect(fiche.body.profile).toMatchObject({
        kycStatus: 'rejected', idRejectionReason: 'Pièce illisible, merci d’en envoyer une nouvelle.', hasIdDocument: true,
      });
      expect(fiche.body.profile.idRejectedAt).toBeTruthy();

      const approve = await request(app).post(api(`/admin/users/${ids.pReject}/verify-id`)).set(auth(ids.kycAdmin)).send({ approved: true });
      expect(approve.status).toBe(409);
      expect(approve.body.code).toBe('ID_DOCUMENT_REJECTED');
    });

    it('filtre kyc=pending : seules les pièces à traiter ; kyc=rejected : les refusées', async () => {
      const pending = await request(app).get(api(`/admin/providers?kyc=pending&search=${RUN}&limit=50`)).set(auth(ids.kycAdmin));
      const pendingIds = pending.body.data.map((r: { id: string }) => r.id);
      expect(pendingIds).toContain(ids.pPending);
      expect(pendingIds).not.toContain(ids.pReject);
      expect(pendingIds).not.toContain(ids.pVerified);
      expect(pendingIds).not.toContain(ids.pUnavail);
      const rejected = await request(app).get(api(`/admin/providers?kyc=rejected&search=${RUN}&limit=50`)).set(auth(ids.kycAdmin));
      expect(rejected.body.data.map((r: { id: string }) => r.id)).toEqual([ids.pReject]);
      const users = await request(app).get(api(`/admin/users?search=pp-${RUN}`)).set(auth(ids.kycAdmin));
      expect(users.body.data[0].profile.kycStatus).toBe('pending');
    });

    it('le prestataire voit l’état de sa pièce et le motif du refus (P-D5)', async () => {
      const me = await request(app).get(api('/providers/me/profile')).set(auth(ids.pReject));
      expect(me.status).toBe(200);
      expect(me.body.profile).toMatchObject({ kycStatus: 'rejected', idRejectionReason: 'Pièce illisible, merci d’en envoyer une nouvelle.' });
    });
  });
  // ─── C-D10 / P-D16 : notifications affichables dans la langue du site ──────
  describe('C-D10 / P-D16 : clé et paramètres de traduction des notifications', () => {
    type Item = { type: string; title: string; i18n: { key: string; params: Record<string, string> } | null };
    const list = async (userId: string) => {
      const res = await request(app).get(api('/notifications?limit=50')).set(auth(userId));
      expect(res.status).toBe(200);
      return res.body.data as Item[];
    };

    it('nouvelle notification : clé = type, paramètres utiles (motif du refus de pièce)', async () => {
      expect(await countNotifications(prisma, { userId: ids.pReject, type: 'kyc.rejected' })).toBeGreaterThanOrEqual(1);
      const item = (await list(ids.pReject)).find((n) => n.type === 'kyc.rejected')!;
      expect(item.i18n).toEqual({ key: 'kyc.rejected', params: { reason: 'Pièce illisible, merci d’en envoyer une nouvelle.' } });
      expect(item.title).toBe('Pièce d’identité refusée'); // texte français conservé en repli
    });

    it('anciennes notifications : traduites si le type suffit, sinon i18n null (repli sur le texte)', async () => {
      await prisma.notification.createMany({
        data: [
          { userId: ids.client2, type: 'booking.accepted', title: 'Réservation acceptée', data: { bookingId: ids.serviceVerified } },
          { userId: ids.client2, type: 'kyc.rejected', title: 'Pièce d’identité refusée', body: 'Ancien texte : motif inclus', data: {} },
          { userId: ids.client2, type: 'report.created', title: 'Litige sur une réservation', data: { reportId: ids.parent, bookingId: ids.child } },
          { userId: ids.client2, type: 'type.inconnu', title: 'Ancien type', data: {} },
        ],
      });
      const items = await list(ids.client2);
      const byType = (type: string) => items.find((n) => n.type === type)!;
      expect(byType('booking.accepted').i18n).toEqual({ key: 'booking.accepted', params: {} });
      expect(byType('kyc.rejected').i18n).toBeNull();
      expect(byType('report.created').i18n).toEqual({ key: 'report.created', params: { kind: 'dispute' } });
      expect(byType('type.inconnu').i18n).toBeNull();
    });
  });
  // ─── P-D10 / P-D13 : acceptation d'une date passée, motif de refus ─────────
  describe('P-D10 / P-D13 : demandes reçues par le prestataire', () => {
    const booking = (scheduledAt: Date) => prisma.booking.create({
      data: {
        clientId: ids.client, providerId: ids.pVerified, serviceId: ids.serviceVerified, status: 'pending',
        description: `Demande ${RUN}`, scheduledAt, amount: 15000,
      },
      select: { id: true },
    }).then((b) => b.id);

    it('P-D10 : une demande dont la date est passée ne peut plus être acceptée (409 BOOKING_DATE_PASSED)', async () => {
      const past = await booking(new Date(Date.now() - 2 * 24 * 3600_000));
      const res = await request(app).put(api(`/bookings/${past}/accept`)).set(auth(ids.pVerified));
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('BOOKING_DATE_PASSED');
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: past } })).status).toBe('pending');
      // Le refus reste possible.
      expect((await request(app).put(api(`/bookings/${past}/reject`)).set(auth(ids.pVerified))).status).toBe(200);

      const future = await booking(new Date(FUTURE));
      expect((await request(app).put(api(`/bookings/${future}/accept`)).set(auth(ids.pVerified))).status).toBe(200);
    });

    it('P-D13 : refus avec motif facultatif, enregistré et transmis au client', async () => {
      const id = await booking(new Date(FUTURE));
      const tooLong = await request(app).put(api(`/bookings/${id}/reject`)).set(auth(ids.pVerified)).send({ reason: 'x'.repeat(501) });
      expect(tooLong.status).toBe(422);
      expect(tooLong.body.errors.reason[0]).toMatch(/500 caractères/);

      const res = await request(app).put(api(`/bookings/${id}/reject`)).set(auth(ids.pVerified))
        .send({ reason: '  Je ne suis pas disponible ce jour-là.  ' });
      expect(res.status).toBe(200);
      expect(res.body.cancellationReason).toBe('Je ne suis pas disponible ce jour-là.');
      const seen = await request(app).get(api(`/bookings/${id}`)).set(auth(ids.client));
      expect(seen.body).toMatchObject({ status: 'rejected', cancellationReason: 'Je ne suis pas disponible ce jour-là.' });

      expect(await countNotifications(prisma, { userId: ids.client, type: 'booking.rejected', data: { path: ['bookingId'], equals: id } })).toBe(1);
      const notif = await prisma.notification.findFirstOrThrow({ where: { userId: ids.client, type: 'booking.rejected', data: { path: ['bookingId'], equals: id } } });
      expect(notif.body).toContain('Je ne suis pas disponible ce jour-là.');
      expect((notif.data as Record<string, unknown>).reason).toBe('Je ne suis pas disponible ce jour-là.');
    });
  });
  // ─── C-D9 / C-D5 : fiche publique et carte ─────────────────────────────────
  describe('C-D9 / C-D5 : disponibilité exposée, catégorie parente sur la carte', () => {
    it('C-D9 : la fiche publique indique si le prestataire est réservable', async () => {
      const unavailable = await request(app).get(api(`/providers/${ids.pUnavail}`));
      expect(unavailable.status).toBe(200);
      expect(unavailable.body).toMatchObject({ isAvailable: false, bookable: false });
      const available = await request(app).get(api(`/providers/${ids.pVerified}`));
      expect(available.body).toMatchObject({ isAvailable: true, bookable: true });
    });

    it('C-D5 : /providers/search avec une catégorie parente inclut ses sous-catégories', async () => {
      const res = await request(app).get(api('/providers/search'))
        .query({ lat: 5.35, lng: -4.0, radius: 20, category_id: ids.parent, limit: 50 });
      expect(res.status).toBe(200);
      const found = res.body.data.map((p: { id: string }) => p.id);
      expect(found).toContain(ids.pVerified);
      expect(found).not.toContain(ids.pUnavail); // indisponible : exclu par défaut
      const child = await request(app).get(api('/providers/search'))
        .query({ lat: 5.35, lng: -4.0, radius: 20, category_id: ids.child2, limit: 50 });
      expect(child.body.data.map((p: { id: string }) => p.id)).not.toContain(ids.pVerified);
    });
  });
  // ─── P-D15 / P-D4 : services du prestataire ────────────────────────────────
  describe('P-D15 / P-D4 : doublon et suppression d’un service', () => {
    const mine = async () => {
      const res = await request(app).get(api('/providers/me/services')).set(auth(ids.pVerified));
      expect(res.status).toBe(200);
      return res.body.data as Array<{ id: string; title: string; categoryId: string }>;
    };
    const create = (categoryId: string, title: string) => request(app).post(api('/providers/me/services'))
      .set(auth(ids.pVerified)).send({ categoryId, title, priceType: 'fixed', price: 12000 });

    it('P-D15 : deuxième service dans la même sous-catégorie : 409 SERVICE_ALREADY_EXISTS', async () => {
      const res = await create(ids.child, `Autre plomberie ${RUN}`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('SERVICE_ALREADY_EXISTS');
      // E3 : même mot que la règle affichée par le site (« un service par sous-catégorie »).
      expect(res.body.error).toMatch(/déjà un service dans cette sous-catégorie/);
    });

    it('P-D4 : service sans réservation : vraiment supprimé, la sous-catégorie est libérée', async () => {
      const created = await create(ids.child2, `Peinture ${RUN}`);
      expect(created.status).toBe(201);
      const del = await request(app).delete(api(`/providers/me/services/${created.body.id}`)).set(auth(ids.pVerified));
      expect(del.status).toBe(200);
      expect(del.body).toMatchObject({ deleted: true });
      expect(await prisma.providerService.findUnique({ where: { id: created.body.id } })).toBeNull();
      const again = await create(ids.child2, `Peinture murale ${RUN}`);
      expect(again.status).toBe(201);
    });

    it('P-D4 : service référencé par des réservations : archivé, masqué, recréable dans la même sous-catégorie', async () => {
      expect(await prisma.booking.count({ where: { serviceId: ids.serviceVerified } })).toBeGreaterThan(0);
      const del = await request(app).delete(api(`/providers/me/services/${ids.serviceVerified}`)).set(auth(ids.pVerified));
      expect(del.status).toBe(200);
      expect(del.body).toMatchObject({ archived: true });
      const row = await prisma.providerService.findUniqueOrThrow({ where: { id: ids.serviceVerified } });
      expect(row.isActive).toBe(false);
      expect(row.archivedAt).toBeTruthy();

      expect((await mine()).map((s) => s.id)).not.toContain(ids.serviceVerified);
      const pub = await request(app).get(api(`/providers/${ids.pVerified}`));
      expect(pub.body.services.map((s: { id: string }) => s.id)).not.toContain(ids.serviceVerified);
      expect((await request(app).put(api(`/providers/me/services/${ids.serviceVerified}`)).set(auth(ids.pVerified)).send({ isActive: true })).status).toBe(404);
      expect((await request(app).delete(api(`/providers/me/services/${ids.serviceVerified}`)).set(auth(ids.pVerified))).status).toBe(404);

      const recreated = await create(ids.child, `Plomberie générale ${RUN}`);
      expect(recreated.status).toBe(201);
      expect(recreated.body).toMatchObject({ title: `Plomberie générale ${RUN}`, isActive: true, archivedAt: null });
      expect((await mine()).map((s) => s.title)).toContain(`Plomberie générale ${RUN}`);
    });

    it('P-D4 : la recréation d’un service archivé ne change ni le montant ni le paiement des réservations passées', async () => {
      const bookingId = (await prisma.booking.create({
        data: {
          clientId: ids.client2, providerId: ids.pVerified, serviceId: ids.serviceVerified, status: 'validated',
          description: `Historique ${RUN}`, amount: 25000, commissionAmt: 1250,
          scheduledAt: new Date(Date.now() - 48 * 3600_000), validatedAt: new Date(),
        },
        select: { id: true },
      })).id;
      await prisma.transaction.create({
        data: {
          bookingId, payerId: ids.client2, payeeId: ids.pVerified, amount: 25000, commission: 1250, netAmount: 23750,
          method: 'wave', status: 'completed', paidAt: new Date(), releasedAt: new Date(),
        },
      });

      expect((await request(app).delete(api(`/providers/me/services/${ids.serviceVerified}`)).set(auth(ids.pVerified))).body)
        .toMatchObject({ archived: true });
      const revived = await request(app).post(api('/providers/me/services')).set(auth(ids.pVerified))
        .send({ categoryId: ids.child, title: `Plomberie haut de gamme ${RUN}`, priceType: 'fixed', price: 99000 });
      expect(revived.status).toBe(201);
      expect(revived.body.id).toBe(ids.serviceVerified);
      expect(Number(revived.body.price)).toBe(99000);

      // Le montant affiché et payé reste celui de la demande (instantané sur la réservation).
      const detail = await request(app).get(api(`/bookings/${bookingId}`)).set(auth(ids.client2));
      expect(detail.status).toBe(200);
      expect(Number(detail.body.amount)).toBe(25000);
      expect(Number(detail.body.commissionAmt)).toBe(1250);
      expect(detail.body.transaction).toMatchObject({ status: 'completed' });
      expect(Number(detail.body.transaction.amount)).toBe(25000);
      expect(Number(detail.body.transaction.netAmount)).toBe(23750);
      const list = await request(app).get(api('/bookings')).set(auth(ids.pVerified));
      const listed = (list.body.data as Array<{ id: string; amount: string }>).find((b) => b.id === bookingId);
      expect(Number(listed?.amount)).toBe(25000);
      const tx = await prisma.transaction.findUniqueOrThrow({ where: { bookingId } });
      expect(Number(tx.amount)).toBe(25000);
      expect(tx.releasedAt).toBeTruthy();
    });

    it('P-D4 : une réservation garde le titre du service au moment de la demande, partout', async () => {
      const oldTitle = `Plomberie haut de gamme ${RUN}`;
      const newTitle = `Chauffe-eau ${RUN}`;
      expect((await prisma.providerService.findUniqueOrThrow({ where: { id: ids.serviceVerified } })).title).toBe(oldTitle);
      // Réservation antérieure à la copie du titre (aucun titre enregistré), déjà validée.
      const legacyId = (await prisma.booking.create({
        data: {
          clientId: ids.client2, providerId: ids.pVerified, serviceId: ids.serviceVerified, status: 'validated',
          description: `Ancienne mission ${RUN}`, amount: 18000, scheduledAt: new Date(Date.now() - 72 * 3600_000), validatedAt: new Date(),
        },
        select: { id: true },
      })).id;
      // Nouvelle demande : le titre du moment est enregistré.
      const created = await request(app).post(api('/bookings')).set(auth(ids.client2))
        .send({ providerId: ids.pVerified, serviceId: ids.serviceVerified, scheduledAt: FUTURE, description: `Remplacer le mitigeur ${RUN}` });
      expect(created.status).toBe(201);
      expect(created.body).not.toHaveProperty('serviceTitle');
      const bookingId = created.body.id as string;
      const review = await request(app).post(api('/reviews')).set(auth(ids.client2)).send({ bookingId: legacyId, rating: 5, comment: 'Travail soigné.' });
      expect(review.status).toBe(201);

      expect((await request(app).delete(api(`/providers/me/services/${ids.serviceVerified}`)).set(auth(ids.pVerified))).body)
        .toMatchObject({ archived: true });
      const revived = await request(app).post(api('/providers/me/services')).set(auth(ids.pVerified))
        .send({ categoryId: ids.child, title: newTitle, priceType: 'fixed', price: 20000 });
      expect(revived.status).toBe(201);
      expect(revived.body).toMatchObject({ id: ids.serviceVerified, title: newTitle });

      for (const id of [bookingId, legacyId]) {
        const detail = await request(app).get(api(`/bookings/${id}`)).set(auth(ids.client2));
        expect(detail.status).toBe(200);
        expect(detail.body.service).toMatchObject({ title: oldTitle, name: oldTitle });
        expect(detail.body).not.toHaveProperty('serviceTitle');
      }
      const mineList = await request(app).get(api('/bookings?limit=100')).set(auth(ids.pVerified));
      const listed = (mineList.body.data as Array<{ id: string; service: { title: string; name: string } | null }>)
        .filter((b) => b.id === bookingId || b.id === legacyId);
      expect(listed).toHaveLength(2);
      listed.forEach((b) => expect(b.service).toMatchObject({ title: oldTitle, name: oldTitle }));

      const adminList = await request(app).get(api(`/admin/bookings?search=c2-${RUN}&limit=100`)).set(auth(ids.superAdmin));
      expect(adminList.status).toBe(200);
      const adminRows = (adminList.body.data as Array<{ id: string; service: { title: string } | null }>)
        .filter((b) => b.id === bookingId || b.id === legacyId);
      expect(adminRows.map((b) => b.service?.title)).toEqual([oldTitle, oldTitle]);
      const exported = await request(app).get(api(`/admin/exports/bookings?search=c2-${RUN}`)).set(auth(ids.superAdmin));
      expect(exported.status).toBe(200);
      expect(exported.text).toContain(oldTitle);
      expect(exported.text).not.toContain(newTitle);

      expect(review.body.review.booking.service.title).toBe(oldTitle);
      for (const userId of [ids.client2, ids.pVerified]) {
        const ownReviews = await request(app).get(api('/reviews/me?limit=50')).set(auth(userId));
        expect(ownReviews.status).toBe(200);
        const own = (ownReviews.body.data as Array<{ id: string; booking: { service: { title: string } | null } }>)
          .find((r) => r.id === review.body.review.id);
        expect(own?.booking.service?.title).toBe(oldTitle);
      }
      const adminReviews = await request(app).get(api('/admin/reviews?limit=100')).set(auth(ids.superAdmin));
      const adminReview = (adminReviews.body.data as Array<{ id: string; booking: { service: { title: string } | null } }>)
        .find((r) => r.id === review.body.review.id);
      expect(adminReview?.booking.service?.title).toBe(oldTitle);

      // Courriel envoyé après l'acceptation : ancien titre.
      const emailModule = await import('../../src/config/email');
      const sent = jest.spyOn(emailModule, 'sendEmail').mockResolvedValue(true);
      try {
        expect((await request(app).put(api(`/bookings/${bookingId}/accept`)).set(auth(ids.pVerified))).status).toBe(200);
        for (let i = 0; i < 40 && sent.mock.calls.length === 0; i += 1) await new Promise((r) => setTimeout(r, 50));
        expect(sent).toHaveBeenCalled();
        const html = sent.mock.calls.map(([payload]) => payload.html).join(' ');
        expect(html).toContain(oldTitle);
        expect(html).not.toContain(newTitle);
      } finally {
        sent.mockRestore();
      }
    });
  });
  // ─── A-D8 / A-D14 / A-D5 : signalements, litiges, contacts ─────────────────
  describe('A-D8 / A-D14 / A-D5 : décisions de l’équipe', () => {
    const disputed = async (txStatus: 'processing' | 'completed') => {
      const bookingId = (await prisma.booking.create({
        data: {
          clientId: ids.client2, providerId: ids.pVerified, status: 'disputed', description: `Litige ${RUN}`,
          scheduledAt: new Date(Date.now() - 24 * 3600_000), amount: 30000,
        },
        select: { id: true },
      })).id;
      const tx = await prisma.transaction.create({
        data: {
          bookingId, payerId: ids.client2, payeeId: ids.pVerified, amount: 30000, netAmount: 28500, method: 'wave',
          status: txStatus, ...(txStatus === 'completed' ? { paidAt: new Date() } : {}),
        },
        select: { id: true },
      });
      return { bookingId, transactionId: tx.id };
    };

    it('A-D8 : « classer sans suite » exige un motif, enregistré et transmis à l’auteur', async () => {
      const report = await prisma.report.create({
        data: { reporterId: ids.client, reportedId: ids.pVerified, reason: 'fake_profile', description: `Profil ${RUN}` },
        select: { id: true },
      });
      const noReason = await request(app).patch(api(`/admin/reports/${report.id}`)).set(auth(ids.kycAdmin)).send({ status: 'dismissed' });
      expect(noReason.status).toBe(422);
      expect(noReason.body.errors.reason[0]).toMatch(/motif/i);

      const ok = await request(app).patch(api(`/admin/reports/${report.id}`)).set(auth(ids.kycAdmin))
        .send({ status: 'dismissed', reason: 'Profil vérifié : aucune anomalie constatée.' });
      expect(ok.status).toBe(200);
      const row = await prisma.report.findUniqueOrThrow({ where: { id: report.id } });
      expect(row).toMatchObject({ status: 'dismissed', resolutionNote: 'Profil vérifié : aucune anomalie constatée.' });

      expect(await countNotifications(prisma, { userId: ids.client, type: 'report.updated' })).toBe(1);
      const notif = await prisma.notification.findFirstOrThrow({ where: { userId: ids.client, type: 'report.updated' } });
      expect(notif.body).toContain('Profil vérifié : aucune anomalie constatée.');
      expect(notif.data).toMatchObject({ status: 'dismissed', reason: 'Profil vérifié : aucune anomalie constatée.' });

      const listed = await request(app).get(api('/admin/reports?status=dismissed&limit=100')).set(auth(ids.kycAdmin));
      expect(listed.body.data.find((r: { id: string }) => r.id === report.id).resolutionNote).toBe('Profil vérifié : aucune anomalie constatée.');
      // « Résolu » reste possible sans motif.
      const other = await prisma.report.create({
        data: { reporterId: ids.client, reportedId: ids.pVerified, reason: 'other', description: `Autre ${RUN}` }, select: { id: true },
      });
      expect((await request(app).patch(api(`/admin/reports/${other.id}`)).set(auth(ids.kycAdmin)).send({ status: 'resolved' })).status).toBe(200);
    });

    it('A-D14 : arbitrage d’un paiement en cours : ni « payée » ni fonds libérés ; libérés à l’encaissement', async () => {
      const { bookingId, transactionId } = await disputed('processing');
      const res = await request(app).post(api(`/admin/bookings/${bookingId}/resolve-dispute`)).set(auth(ids.kycAdmin))
        .send({ outcome: 'validate', note: 'Mission réalisée selon les photos.' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'validated', paymentStatus: 'processing', fundsReleased: false });
      expect(res.body.message).toMatch(/paiement en cours/i);
      expect((await prisma.transaction.findUniqueOrThrow({ where: { id: transactionId } })).releasedAt).toBeNull();

      // Encaissement confirmé plus tard : la mission reste validée et les fonds sont libérés.
      const { paymentService } = await import('../../src/modules/payments/payments.service');
      await paymentService['_confirmPayment'](bookingId, transactionId, `REF-${RUN}`);
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).status).toBe('validated');
      const tx = await prisma.transaction.findUniqueOrThrow({ where: { id: transactionId } });
      expect(tx.status).toBe('completed');
      expect(tx.releasedAt).toBeTruthy();
    });

    it('A-D14 : arbitrage d’un paiement encaissé : fonds libérés', async () => {
      const { bookingId } = await disputed('completed');
      const res = await request(app).post(api(`/admin/bookings/${bookingId}/resolve-dispute`)).set(auth(ids.kycAdmin))
        .send({ outcome: 'validate', note: 'Mission réalisée selon les photos.' });
      expect(res.body).toMatchObject({ status: 'validated', paymentStatus: 'completed', fundsReleased: true });
    });

    it('A-D5 : libellés de statut des contacts accentués', async () => {
      const contact = await prisma.contactRequest.create({
        data: {
          firstName: 'Awa', lastName: `Contact ${RUN}`, email: `contact-${RUN}@example.test`, phone: '0700000000',
          countryCode: 'CI', subject: 'other', message: `Question ${RUN}`, status: 'answered',
        },
        select: { id: true },
      });
      const res = await request(app).get(api(`/admin/contacts?search=${RUN}`)).set(auth(ids.kycAdmin));
      expect(res.status).toBe(200);
      expect(res.body.data.find((c: { id: string }) => c.id === contact.id).statusLabel).toBe('Répondu');
      const done = await request(app).patch(api(`/admin/contacts/${contact.id}/status`)).set(auth(ids.kycAdmin)).send({ status: 'closed' });
      expect(done.body.data.statusLabel).toBe('Clôturé');
      await prisma.contactRequest.delete({ where: { id: contact.id } });
    });
  });
  // ─── P-D3 : messages de validation du profil prestataire en français ───────
  describe('P-D3 : profil prestataire, messages de validation', () => {
    it('tarif négatif, rayon et expérience invalides : messages français par champ', async () => {
      const res = await request(app).put(api('/providers/me/profile')).set(auth(ids.pVerified))
        .send({ hourlyRate: -500, dailyRate: 0, radiusKm: 0, yearsExperience: 99, businessName: 'A', country: 'Côte' });
      expect(res.status).toBe(422);
      expect(res.body.errors.hourlyRate).toEqual(['Le tarif horaire doit être supérieur à 0.']);
      expect(res.body.errors.dailyRate).toEqual(['Le tarif journalier doit être supérieur à 0.']);
      expect(res.body.errors.radiusKm[0]).toMatch(/rayon/i);
      expect(res.body.errors.yearsExperience[0]).toMatch(/expérience/i);
      expect(res.body.errors.businessName[0]).toMatch(/nom commercial/i);
      expect(res.body.errors.country[0]).toMatch(/pays/i);
      expect(JSON.stringify(res.body.errors)).not.toMatch(/Too (small|big)|Invalid input|expected /);
    });
  });
  // ─── C-D13 : recherche saisie en anglais ───────────────────────────────────
  describe('C-D13 : « plumber », « hairdresser », « hair salon » trouvent les catégories françaises', () => {
    /** Catégorie par défaut (slug réel) : réutilisée si elle existe, sinon créée puis supprimée. */
    const category = async (slug: string, name: string) => {
      const found = await prisma.category.findUnique({ where: { slug }, select: { id: true } });
      if (found) return found.id;
      const created = (await prisma.category.create({ data: { name, slug }, select: { id: true } })).id;
      extraCategories.push(created);
      return created;
    };
    const ids2 = { hair: '', plumbing: '' };

    beforeAll(async () => {
      const coiffeur = await category('coiffeur', 'Coiffeur');
      const plomberie = await category('plomberie', 'Plomberie');
      ids2.hair = (await prisma.providerService.create({
        data: { providerId: ids.pVerified, categoryId: coiffeur, title: `Tresses et coupes ${RUN}`, price: 8000 },
      })).id;
      ids2.plumbing = (await prisma.providerService.create({
        data: { providerId: ids.pUnavail, categoryId: plomberie, title: `Réparation de fuites ${RUN}`, price: 9000 },
      })).id;
    });

    const found = async (q: string) => {
      const res = await request(app).get(api('/search')).query({ q, limit: 50 });
      expect(res.status).toBe(200);
      return res.body.data.map((i: { id: string }) => i.id) as string[];
    };

    it('recherche : les mots anglais du site donnent des résultats', async () => {
      expect(await found('hairdresser')).toContain(ids2.hair);
      expect(await found('hair salon')).toContain(ids2.hair);
      expect(await found('plumber')).toContain(ids2.plumbing);
      expect(await found('hairdreser')).toContain(ids2.hair); // faute de frappe
    });

    it('suggestions : la catégorie correspondant au mot anglais est proposée', async () => {
      const res = await request(app).get(api('/search/suggest')).query({ q: 'hairdresser' });
      expect(res.status).toBe(200);
      expect(res.body.categories.map((c: { slug: string }) => c.slug)).toContain('coiffeur');
    });
  });
});
