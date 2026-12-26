/**
 * Réponses d'erreur de l'authentification (câblage HTTP réel, persistance simulée) :
 * - adresse ou numéro déjà utilisé : code stable + champ, pour un affichage sous le champ ;
 * - erreur inattendue (base injoignable…) : 500 « Erreur serveur », sans aucun détail technique.
 */
jest.mock('prom-client', () => {
  class Registry {
    contentType = 'text/plain';
    setDefaultLabels() { /* noop */ }
    metrics() { return Promise.resolve(''); }
  }
  return { Registry, collectDefaultMetrics: jest.fn() };
});

const findFirst = jest.fn();
jest.mock('../../src/config/database', () => ({
  prisma: { $queryRaw: jest.fn().mockResolvedValue([{ ok: 1 }]), user: { findFirst: (...a: unknown[]) => findFirst(...a) } },
}));

jest.mock('../../src/config/redis', () => ({
  redis: { ping: jest.fn().mockResolvedValue('PONG'), get: jest.fn().mockResolvedValue(null), setex: jest.fn(), on: jest.fn(), status: 'ready' },
}));

import request from 'supertest';
import { app } from '../../src/app';

const body = {
  firstName: 'Awa', lastName: 'Ndiaye', countryCode: 'SN', phone: '+221771234567',
  email: 'awa@example.test', password: 'Secret123!', role: 'client',
};

describe('authentification : réponses d\'erreur', () => {
  beforeEach(() => findFirst.mockReset());

  it('inscription, e-mail déjà utilisé : 409 EMAIL_TAKEN rattaché au champ email', async () => {
    findFirst.mockResolvedValue({ id: 'u1', status: 'active', phone: '+221779999999', email: body.email });
    const res = await request(app).post('/api/v1/auth/register').send(body);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: 'Cette adresse e-mail est déjà utilisée.',
      code: 'EMAIL_TAKEN',
      field: 'email',
      errors: { email: ['Cette adresse e-mail est déjà utilisée.'] },
    });
  });

  it('inscription, numéro déjà utilisé : 409 PHONE_TAKEN rattaché au champ phone', async () => {
    findFirst.mockResolvedValue({ id: 'u1', status: 'active', phone: body.phone, email: 'autre@example.test' });
    const res = await request(app).post('/api/v1/auth/register').send(body);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PHONE_TAKEN');
    expect(res.body.errors).toEqual({ phone: ['Ce numéro de téléphone est déjà utilisé.'] });
  });

  it.each([
    ['/api/v1/auth/register', body],
    ['/api/v1/auth/login', { email: 'awa@example.test', password: 'x' }],
    ['/api/v1/auth/resend-otp', { email: 'awa@example.test' }],
    ['/api/v1/auth/verify-otp', { email: 'awa@example.test', code: '123456' }],
  ])('%s, erreur interne : 500 « Erreur serveur » sans détail technique', async (path, payload) => {
    findFirst.mockRejectedValue(new Error('Invalid `prisma.user.findFirst()` invocation: Can\'t reach database server at `10.0.0.5:5432`'));
    const res = await request(app).post(path).send(payload);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Erreur serveur' });
  });
});
