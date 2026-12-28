/**
 * E1 (passe 2, C2-N2) : un service rangé dans une catégorie DÉSACTIVÉE (ou dans une
 * sous-catégorie dont la catégorie principale est désactivée) n'apparaît dans aucune liste
 * publique (recherche texte, suggestions, carte, fiche, recommandations, catalogue) et ne peut
 * pas être réservé (409 `SERVICE_CATEGORY_INACTIVE`).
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

// Mot unique (minuscules, sans accent) : présent dans tous les titres et noms de catégories.
const RUN = `ecat${Date.now().toString(36)}`;
const HASH = `$2b$12$CATINACT${RUN}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`.slice(0, 60);
const FUTURE = new Date(Date.now() + 3 * 24 * 3600_000).toISOString();
const GEO = { lat: 5.35, lng: -4.0, radius: 20, limit: 50 };

describeDb('PostgreSQL réel : services d’une catégorie désactivée (E1)', () => {
  let app: Express;
  let prisma: PrismaClient;
  const cat = { parent: '', child: '', childOff: '', parentOff: '', childOfParentOff: '', rootOff: '' };
  const svc = { visible: '', inChildOff: '', inParentOff: '', inRootOff: '', onlyHidden: '' };
  const usr = { client: '', pA: '', pB: '' };
  const auth = (userId: string) => ({ Authorization: `Bearer uid:${userId}` });
  const api = (path: string) => `/api/v1${path}`;
  const titles = (rows: Array<{ title: string }>) => rows.map((r) => r.title);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));

    const mkCat = (name: string, slug: string, extra: { parentId?: string; isActive?: boolean } = {}) =>
      prisma.category.create({ data: { name: `${name} ${RUN}`, slug: `${slug}-${RUN}`, ...extra } }).then((c) => c.id);
    cat.parent = await mkCat('Batiment', 'bat');
    cat.child = await mkCat('Plomberie', 'plomb', { parentId: cat.parent });
    cat.childOff = await mkCat('Carrelage retire', 'carre', { parentId: cat.parent, isActive: false });
    cat.parentOff = await mkCat('Evenementiel retire', 'event', { isActive: false });
    cat.childOfParentOff = await mkCat('Sonorisation', 'sono', { parentId: cat.parentOff });
    cat.rootOff = await mkCat('Racine retiree', 'racine', { isActive: false });

    const mkUser = (data: Parameters<PrismaClient['user']['create']>[0]['data']) =>
      prisma.user.create({ data, select: { id: true } }).then((u) => u.id);
    usr.client = await mkUser({
      email: `c-${RUN}@example.test`, passwordHash: HASH, role: 'client', status: 'active',
      profile: { create: { firstName: 'Client', lastName: RUN } },
    });
    // Prestataire A : un service visible et trois services rangés dans des catégories retirées.
    usr.pA = await mkUser({
      email: `pa-${RUN}@example.test`, passwordHash: HASH, role: 'provider', status: 'active',
      profile: { create: { firstName: 'Awa', lastName: RUN, city: 'Abidjan', idVerified: true, latitude: 5.35, longitude: -4.0 } },
      providerProfile: { create: { businessName: `Atelier ${RUN}`, isAvailable: true, ratingAverage: 4 } },
    });
    // Prestataire B : uniquement un service dans une catégorie retirée.
    usr.pB = await mkUser({
      email: `pb-${RUN}@example.test`, passwordHash: HASH, role: 'provider', status: 'active',
      profile: { create: { firstName: 'Bakary', lastName: RUN, city: 'Abidjan', idVerified: true, latitude: 5.36, longitude: -4.01 } },
      providerProfile: { create: { businessName: `Pose ${RUN}`, isAvailable: true, ratingAverage: 4 } },
    });
    const mkSvc = (providerId: string, categoryId: string, title: string) =>
      prisma.providerService.create({ data: { providerId, categoryId, title: `${title} ${RUN}`, price: 20000 } }).then((s) => s.id);
    svc.visible = await mkSvc(usr.pA, cat.child, 'Depannage visible');
    svc.inChildOff = await mkSvc(usr.pA, cat.childOff, 'Pose cachee sous');
    svc.inParentOff = await mkSvc(usr.pA, cat.childOfParentOff, 'Sono cachee parent');
    svc.inRootOff = await mkSvc(usr.pA, cat.rootOff, 'Service cache racine');
    svc.onlyHidden = await mkSvc(usr.pB, cat.childOff, 'Carreaux caches seul');
  }, 120_000);

  afterAll(async () => {
    if (!prisma) return;
    const users = Object.values(usr).filter(Boolean);
    await prisma.notification.deleteMany({ where: { userId: { in: users } } });
    await prisma.booking.deleteMany({ where: { OR: [{ clientId: { in: users } }, { providerId: { in: users } }] } });
    await prisma.providerService.deleteMany({ where: { providerId: { in: users } } });
    await prisma.userSession.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.category.deleteMany({ where: { id: { in: [cat.child, cat.childOff, cat.childOfParentOff] } } });
    await prisma.category.deleteMany({ where: { id: { in: [cat.parent, cat.parentOff, cat.rootOff] } } });
    await prisma.$disconnect();
  });

  it('recherche texte : seuls les services de catégories actives', async () => {
    const res = await request(app).get(api(`/search?q=${RUN}&limit=50`));
    expect(res.status).toBe(200);
    expect(titles(res.body.data)).toEqual([`Depannage visible ${RUN}`]);
  });

  it('recherche par catégorie : une catégorie retirée ne donne rien', async () => {
    const parent = await request(app).get(api(`/search?category=bat-${RUN}&limit=50`));
    expect(titles(parent.body.data)).toEqual([`Depannage visible ${RUN}`]);
    for (const slug of [`carre-${RUN}`, `event-${RUN}`, `sono-${RUN}`, `racine-${RUN}`]) {
      const res = await request(app).get(api(`/search?category=${slug}&limit=50`));
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    }
  });

  it('suggestions : ni service ni catégorie retirés', async () => {
    const res = await request(app).get(api(`/search/suggest?q=${RUN}`));
    expect(res.status).toBe(200);
    const services = res.body.services.map((s: { title: string }) => s.title);
    expect(services).toContain(`Depannage visible ${RUN}`);
    expect(services.join('|')).not.toMatch(/cache/i);
    const slugs = res.body.categories.map((c: { slug: string }) => c.slug);
    expect(slugs).not.toContain(`carre-${RUN}`);
    expect(slugs).not.toContain(`sono-${RUN}`);
    expect(slugs).not.toContain(`event-${RUN}`);
    expect(slugs).not.toContain(`racine-${RUN}`);
  });

  it('« Vouliez-vous dire » ne propose pas un service retiré', async () => {
    // Faute de frappe proche d'un titre retiré : ni résultat ni suggestion vers ce service.
    const res = await request(app).get(api(`/search?q=${encodeURIComponent('carreaux cachez seul')}&limit=50`));
    expect(res.status).toBe(200);
    expect(titles(res.body.data).join('|')).not.toMatch(/cache/i);
    expect(String(res.body.didYouMean ?? '')).not.toMatch(/cache/i);
  });

  it('carte : catégories retirées absentes des cartes, prestataire sans autre service absent', async () => {
    const res = await request(app).get(api('/providers/search')).query(GEO);
    expect(res.status).toBe(200);
    const rows = res.body.data as Array<{ id: string; categories: string[] }>;
    const a = rows.find((r) => r.id === usr.pA);
    expect(a?.categories).toEqual([`Plomberie ${RUN}`]);
    expect(rows.map((r) => r.id)).not.toContain(usr.pB);
    const filtered = await request(app).get(api('/providers/search')).query({ ...GEO, category_id: cat.parentOff });
    expect(filtered.body.data).toEqual([]);
    expect(filtered.body.meta.total).toBe(0);
  });

  it('fiche prestataire : services retirés masqués, « Réserver » impossible sans autre service', async () => {
    const a = await request(app).get(api(`/providers/${usr.pA}`));
    expect(a.status).toBe(200);
    expect(titles(a.body.services)).toEqual([`Depannage visible ${RUN}`]);
    expect(a.body.bookable).toBe(true);
    const b = await request(app).get(api(`/providers/${usr.pB}`));
    expect(b.status).toBe(200);
    expect(b.body.services).toEqual([]);
    expect(b.body.bookable).toBe(false);
  });

  it('recommandations : pas de rapprochement par une catégorie retirée', async () => {
    const res = await request(app).get(api(`/providers/${usr.pB}/similar`));
    expect(res.status).toBe(200);
    expect(res.body.items.map((p: { id: string }) => p.id)).not.toContain(usr.pA);
  });

  it('catalogue /services : services retirés absents de la liste et introuvables', async () => {
    const list = await request(app).get(api(`/services?q=${RUN}&limit=50`));
    expect(list.status).toBe(200);
    expect(titles(list.body.data)).toEqual([`Depannage visible ${RUN}`]);
    for (const id of [svc.inChildOff, svc.inParentOff, svc.inRootOff]) {
      expect((await request(app).get(api(`/services/${id}`))).status).toBe(404);
    }
    expect((await request(app).get(api(`/services/${svc.visible}`))).status).toBe(200);
  });

  it('catégorie publique : une sous-catégorie d’une catégorie retirée est introuvable', async () => {
    expect((await request(app).get(api(`/categories/sono-${RUN}`))).status).toBe(404);
    expect((await request(app).get(api(`/categories/plomb-${RUN}`))).status).toBe(200);
  });

  it('réservation refusée avec un code clair pour un service retiré, acceptée sinon', async () => {
    for (const serviceId of [svc.inChildOff, svc.inParentOff, svc.inRootOff]) {
      const res = await request(app).post(api('/bookings')).set(auth(usr.client)).send({
        providerId: usr.pA, serviceId, description: 'Demande de test pour une catégorie retirée', scheduledAt: FUTURE,
      });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('SERVICE_CATEGORY_INACTIVE');
      expect(res.body.error).toMatch(/n’est plus proposé|n'est plus proposé/);
    }
    expect(await prisma.booking.count({ where: { clientId: usr.client } })).toBe(0);
    const ok = await request(app).post(api('/bookings')).set(auth(usr.client)).send({
      providerId: usr.pA, serviceId: svc.visible, description: 'Demande de test pour une catégorie active', scheduledAt: FUTURE,
    });
    expect(ok.status).toBe(201);
    // Notification du prestataire écrite après la réponse : attendue avant le nettoyage (afterAll).
    expect(await countNotifications(prisma, { userId: usr.pA, type: 'booking.created' })).toBe(1);
  });

  it('prestataire : création impossible dans une sous-catégorie d’une catégorie retirée', async () => {
    const res = await request(app).post(api('/providers/me/services')).set(auth(usr.pB)).send({
      categoryId: cat.childOfParentOff, title: `Nouveau ${RUN}`, price: 1000,
    });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('CATEGORY_UNAVAILABLE');
  });
});
