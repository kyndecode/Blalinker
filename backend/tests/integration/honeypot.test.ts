/**
 * Champ piège anti-robot « website » (caché aux humains par le site) : rempli, la requête est
 * ignorée avec une réponse neutre identique à un succès, rien n'est créé ni envoyé, et le
 * journal ne contient aucune donnée personnelle.
 */
jest.mock('prom-client', () => {
  class Registry {
    contentType = 'text/plain';
    setDefaultLabels() { /* noop */ }
    metrics() { return Promise.resolve(''); }
  }
  return { Registry, collectDefaultMetrics: jest.fn() };
});

const db = {
  $queryRaw: jest.fn().mockResolvedValue([{ ok: 1 }]),
  user: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
  contactRequest: { create: jest.fn().mockResolvedValue({ id: 'req-1' }), count: jest.fn().mockResolvedValue(0) },
  notification: { createMany: jest.fn() },
  otpCode: { create: jest.fn().mockResolvedValue({ id: 'otp-1' }), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
};
jest.mock('../../src/config/database', () => ({ prisma: db }));
jest.mock('../../src/config/redis', () => ({
  redis: { ping: jest.fn().mockResolvedValue('PONG'), get: jest.fn().mockResolvedValue(null), set: jest.fn(), setex: jest.fn(), on: jest.fn(), status: 'ready' },
}));
jest.mock('../../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), http: jest.fn() } }));

import request from 'supertest';
import { app } from '../../src/app';
import { logger } from '../../src/config/logger';

const register = {
  firstName: 'Awa', lastName: 'Ndiaye', countryCode: 'SN', phone: '+221771234567',
  email: 'robot.inscription@example.test', password: 'Secret123!', role: 'client',
};
const contact = {
  firstName: 'Awa', lastName: 'Ndiaye', email: 'robot.contact@example.test', phone: '+221771234567',
  countryCode: 'SN', subject: 'other', message: 'Bonjour, ceci est un message de test.',
};

beforeEach(() => jest.clearAllMocks());

describe('champ piège « website »', () => {
  it('inscription avec le champ rempli : 201 neutre, aucun compte créé, aucun code envoyé', async () => {
    const res = await request(app).post('/api/v1/auth/register').set('X-Forwarded-For', '192.0.2.1').send({ ...register, website: 'https://spam.example' });
    expect(res.status).toBe(201);
    expect(res.body.message).toMatch(/Compte créé/);
    expect(db.user.findFirst).not.toHaveBeenCalled();
    expect(db.user.create).not.toHaveBeenCalled();
    expect(db.otpCode.create).not.toHaveBeenCalled();
  });

  it('contact avec le champ rempli : 201 neutre, aucune demande enregistrée', async () => {
    const res = await request(app).post('/api/v1/contact').set('X-Forwarded-For', '192.0.2.2').send({ ...contact, website: 'x' });
    expect(res.status).toBe(201);
    expect(res.body.message).toMatch(/bien été enregistrée/);
    expect(res.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(db.contactRequest.create).not.toHaveBeenCalled();
  });

  it('refus journalisé sans adresse, téléphone, nom ni IP', async () => {
    await request(app).post('/api/v1/contact').set('X-Forwarded-For', '192.0.2.3').send({ ...contact, website: 'x' });
    const logs = JSON.stringify((logger.warn as jest.Mock).mock.calls);
    expect(logs).toMatch(/piège/);
    for (const value of [contact.email, contact.phone, contact.firstName, '192.0.2.3']) expect(logs).not.toContain(value);
  });

  it('champ vide (humain) : traitement normal', async () => {
    const res = await request(app).post('/api/v1/contact').set('X-Forwarded-For', '192.0.2.4').send({ ...contact, website: '' });
    expect(res.status).toBe(201);
    expect(db.contactRequest.create).toHaveBeenCalledTimes(1);
  });
});
