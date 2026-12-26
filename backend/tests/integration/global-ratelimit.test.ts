/**
 * Limite globale par IP : les lectures (GET) ont un plafond large, car beaucoup d'utilisateurs
 * partagent une même IP (opérateurs mobiles, cybercafés) ; les écritures gardent le plafond
 * strict de 200 requêtes par 15 minutes. Valeurs RÉELLES (RATE_LIMITS_REAL=1).
 */
process.env.RATE_LIMITS_REAL = '1';

jest.mock('prom-client', () => {
  class Registry {
    contentType = 'text/plain';
    setDefaultLabels() { /* noop */ }
    metrics() { return Promise.resolve(''); }
  }
  return { Registry, collectDefaultMetrics: jest.fn() };
});

jest.mock('../../src/config/database', () => ({
  prisma: { $queryRaw: jest.fn().mockResolvedValue([{ ok: 1 }]) },
}));

jest.mock('../../src/config/redis', () => ({
  redis: { ping: jest.fn().mockResolvedValue('PONG'), get: jest.fn().mockResolvedValue(null), setex: jest.fn(), on: jest.fn(), status: 'ready' },
}));

import request from 'supertest';
import { app } from '../../src/app';
import { GLOBAL_RATE_LIMITS } from '../../src/middlewares/security.middleware';

afterAll(() => {
  delete process.env.RATE_LIMITS_REAL;
});

describe('limite globale : lectures larges, écritures strictes', () => {
  it('valeurs retenues : 3000 lectures et 200 écritures par 15 minutes et par IP', () => {
    expect(GLOBAL_RATE_LIMITS).toEqual({ windowMs: 15 * 60 * 1000, reads: 3000, writes: 200 });
  });

  it('une navigation normale (250 lectures depuis une IP partagée) n\'est jamais bloquée', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 250; i += 1) {
      statuses.push((await request(app).get('/').set('X-Forwarded-For', '203.0.113.20')).status);
    }
    expect(statuses.filter((s) => s === 429)).toHaveLength(0);
    const last = await request(app).get('/').set('X-Forwarded-For', '203.0.113.20');
    expect(last.headers['ratelimit-policy']).toBe('3000;w=900');
  });

  it('écritures : 429 RATE_LIMIT_EXCEEDED à la 201e requête depuis une IP', async () => {
    const statuses: number[] = [];
    let last: request.Response | undefined;
    for (let i = 0; i < 201; i += 1) {
      last = await request(app).post('/api/v1/route-inexistante').set('X-Forwarded-For', '203.0.113.21').send({});
      statuses.push(last.status);
    }
    expect(statuses.slice(0, 200).every((s) => s !== 429)).toBe(true);
    expect(statuses[200]).toBe(429);
    expect(last!.body.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('les écritures d\'une IP n\'épuisent pas ses lectures', async () => {
    const res = await request(app).get('/').set('X-Forwarded-For', '203.0.113.21');
    expect(res.status).toBe(200);
  });
});
