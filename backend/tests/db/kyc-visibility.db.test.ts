/**
 * DATA-04 — règle KYC unique : un prestataire dont la pièce d'identité n'est PAS validée
 * n'apparaît dans aucune liste publique (recherche texte, suggestions, recommandations,
 * catalogue des services), n'a pas de profil public et ne peut pas être réservé.
 * Même règle que la carte (/providers/search) et les statistiques publiques (/site).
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

const RUN = `k${Date.now().toString(36)}`;
const HASH = `$2b$12$KYCVISIBLE${RUN}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`;
const FUTURE = new Date(Date.now() + 3 * 24 * 3600_000).toISOString();

describeDb('PostgreSQL réel — prestataire sans KYC validé (DATA-04)', () => {
  let app: Express;
  let prisma: PrismaClient;
  const ids = { client: '', verified: '', unverified: '', category: '', verifiedService: '', unverifiedService: '' };
  const auth = (userId: string) => ({ Authorization: `Bearer uid:${userId}` });
  const api = (path: string) => `/api/v1${path}`;
  const providerIdsOf = (items: Array<{ provider: { id: string } }>) => items.map((i) => i.provider.id);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));

    ids.category = (await prisma.category.create({ data: { name: `Ramonage ${RUN}`, slug: `ramonage-${RUN}` } })).id;
    ids.client = (await prisma.user.create({
      data: {
        email: `client-${RUN}@example.test`, passwordHash: HASH, role: 'client', status: 'active',
        profile: { create: { firstName: 'Client', lastName: 'Test' } },
      },
    })).id;
    const provider = async (key: string, idVerified: boolean, city: string, title: string) => {
      const user = await prisma.user.create({
        data: {
          email: `${key}-${RUN}@example.test`, passwordHash: HASH, role: 'provider', status: 'active',
          profile: { create: { firstName: key, lastName: 'Test', city, latitude: 5.35, longitude: -4.0, idVerified } },
          providerProfile: { create: { businessName: `${key} ${RUN}`, ratingAverage: 4, isAvailable: true } },
          services: { create: [{ title, categoryId: ids.category, price: 15000 }] },
        },
        select: { id: true, services: { select: { id: true } } },
      });
      return { id: user.id, serviceId: user.services[0].id };
    };
    const ok = await provider('verifie', true, 'Abidjan', 'Ramonage de cheminée');
    const ko = await provider('nonverifie', false, 'Zorgoville', 'Ramonage zorglub');
    ids.verified = ok.id; ids.verifiedService = ok.serviceId;
    ids.unverified = ko.id; ids.unverifiedService = ko.serviceId;
  });

  afterAll(async () => {
    if (!prisma) return;
    const users = [ids.client, ids.verified, ids.unverified].filter(Boolean);
    await prisma.notification.deleteMany({ where: { userId: { in: users } } });
    await prisma.booking.deleteMany({ where: { clientId: { in: users } } });
    await prisma.providerService.deleteMany({ where: { providerId: { in: users } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.category.deleteMany({ where: { id: ids.category } });
    await prisma.$disconnect();
  });

  it('recherche texte : seul le prestataire vérifié apparaît', async () => {
    const res = await request(app).get(api('/search?q=ramonage'));
    expect(res.status).toBe(200);
    expect(providerIdsOf(res.body.data)).toContain(ids.verified);
    expect(providerIdsOf(res.body.data)).not.toContain(ids.unverified);
    const exact = await request(app).get(api('/search?q=zorglub'));
    expect(providerIdsOf(exact.body.data)).not.toContain(ids.unverified);
  });

  it('suggestions : ni le service ni la ville d\'un prestataire non vérifié', async () => {
    const services = await request(app).get(api('/search/suggest?q=zorglub'));
    expect(services.status).toBe(200);
    expect(services.body.services.map((s: { title: string }) => s.title)).not.toContain('Ramonage zorglub');
    const cities = await request(app).get(api('/search/suggest?q=zorgoville'));
    expect(cities.body.cities.map((c: { city: string }) => c.city)).not.toContain('Zorgoville');
  });

  it('recommandations : jamais un prestataire non vérifié', async () => {
    const res = await request(app).get(api(`/providers/${ids.verified}/similar`));
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { id: string }) => i.id)).not.toContain(ids.unverified);
  });

  it('profil public : 404 tant que le KYC n\'est pas validé, 200 sinon', async () => {
    expect((await request(app).get(api(`/providers/${ids.unverified}`))).status).toBe(404);
    const ok = await request(app).get(api(`/providers/${ids.verified}`));
    expect(ok.status).toBe(200);
    expect(ok.body.isVerified).toBe(true);
  });

  it('catalogue des services : liste et fiche du service filtrées', async () => {
    const list = await request(app).get(api('/services?q=ramonage&limit=50'));
    expect(list.status).toBe(200);
    expect(providerIdsOf(list.body.data)).toContain(ids.verified);
    expect(providerIdsOf(list.body.data)).not.toContain(ids.unverified);
    expect((await request(app).get(api(`/services/${ids.unverifiedService}`))).status).toBe(404);
    expect((await request(app).get(api(`/services/${ids.verifiedService}`))).status).toBe(200);
  });

  it('réservation : refus explicite PROVIDER_NOT_VERIFIED, aucune réservation créée', async () => {
    const refused = await request(app).post(api('/bookings')).set(auth(ids.client)).send({
      providerId: ids.unverified, serviceId: ids.unverifiedService,
      description: 'Ramonage complet de la cheminée', scheduledAt: FUTURE, clientAddress: 'Lieu de mission',
    });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('PROVIDER_NOT_VERIFIED');
    expect(refused.body.error).toMatch(/identité/i);
    expect(await prisma.booking.count({ where: { providerId: ids.unverified } })).toBe(0);

    const accepted = await request(app).post(api('/bookings')).set(auth(ids.client)).send({
      providerId: ids.verified, serviceId: ids.verifiedService,
      description: 'Ramonage complet de la cheminée', scheduledAt: FUTURE, clientAddress: 'Lieu de mission',
    });
    expect(accepted.status).toBe(201);
    // Notifications écrites en arrière-plan : attendues avant le nettoyage de la base.
    expect(await countNotifications(prisma, { userId: ids.verified, type: 'booking.created' }, 1)).toBeGreaterThanOrEqual(1);
  });
});
