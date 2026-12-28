/**
 * Pré-vérification CORS (OPTIONS) : mise en cache 2 h par le navigateur pour une origine
 * autorisée, sans élargir les origines ni les en-têtes acceptés.
 */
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

describe('CORS : pré-vérification mise en cache', () => {
  it('origine autorisée : Access-Control-Max-Age = 7200', async () => {
    const res = await request(app)
      .options('/api/v1/categories')
      .set('Origin', 'https://www.blalinker.com')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'content-type,x-auth-mode');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('https://www.blalinker.com');
    expect(res.headers['access-control-max-age']).toBe('7200');
  });

  it('en-têtes et origines autorisés inchangés', async () => {
    const res = await request(app)
      .options('/api/v1/auth/login')
      .set('Origin', 'https://admin.blalinker.com')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-headers']).toBe('Content-Type,Authorization,x-admin-request,X-Admin-Request,X-Auth-Mode');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('origine non autorisée : aucune autorisation CORS, même en pré-vérification', async () => {
    const res = await request(app)
      .options('/api/v1/categories')
      .set('Origin', 'https://blalinker.vercel.app')
      .set('Access-Control-Request-Method', 'GET');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
