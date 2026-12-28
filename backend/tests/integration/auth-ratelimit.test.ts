/**
 * Limites dédiées aux routes qui envoient un e-mail ou un code (inscription, mot de passe
 * oublié, réinitialisation, renvoi de code, secours MFA par e-mail). Elles comptent TOUTES les
 * requêtes (réussies comprises) : une réponse générique « 200 » ne doit pas permettre
 * d'épuiser le quota d'envoi gratuit. Valeurs réelles, magasin mémoire propre à ce fichier.
 */
jest.mock('prom-client', () => {
  class Registry {
    contentType = 'text/plain';
    setDefaultLabels() { /* noop */ }
    metrics() { return Promise.resolve(''); }
  }
  return { Registry, collectDefaultMetrics: jest.fn() };
});

// Aucun compte trouvé : « mot de passe oublié » répond le message générique sans rien envoyer.
jest.mock('../../src/config/database', () => ({
  prisma: {
    $queryRaw: jest.fn().mockResolvedValue([{ ok: 1 }]),
    user: { findFirst: jest.fn().mockResolvedValue(null) },
  },
}));

jest.mock('../../src/config/redis', () => ({
  redis: {
    ping: jest.fn().mockResolvedValue('PONG'),
    get: jest.fn().mockResolvedValue(null),
    setex: jest.fn(),
    on: jest.fn(),
    status: 'ready',
  },
}));

import request from 'supertest';
import { app } from '../../src/app';

let ipCounter = 10;
/** Adresse IP distincte par scénario (l'API fait confiance à un relais, comme sur Render). */
const nextIp = () => `198.51.100.${ipCounter++}`;

async function burst(path: string, body: (i: number) => Record<string, unknown>, n: number, ip: (i: number) => string) {
  const statuses: number[] = [];
  let last: request.Response | undefined;
  for (let i = 0; i < n; i += 1) {
    last = await request(app).post(path).set('X-Forwarded-For', ip(i)).send(body(i));
    statuses.push(last.status);
  }
  return { statuses, last: last! };
}

describe('limites dédiées aux envois d\'e-mails et de codes', () => {
  it('inscription : 10 par heure et par IP, puis 429 REGISTER_RATE_LIMIT avec un message lisible', async () => {
    const ip = nextIp();
    const { statuses, last } = await burst('/api/v1/auth/register', (i) => ({ email: `r${i}@example.test` }), 11, () => ip);
    expect(statuses.slice(0, 10).every((s) => s !== 429)).toBe(true);
    expect(statuses[10]).toBe(429);
    expect(last.body.code).toBe('REGISTER_RATE_LIMIT');
    expect(last.body.error).toMatch(/Réessayez/);
  });

  it('mot de passe oublié : la réponse générique 200 est comptée, 429 à la 11e demande depuis une IP', async () => {
    const ip = nextIp();
    const { statuses, last } = await burst('/api/v1/auth/forgot-password', (i) => ({ email: `f${i}@example.test` }), 11, () => ip);
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(200));
    expect(statuses[10]).toBe(429);
    expect(last.body.code).toBe('EMAIL_RATE_LIMIT');
  });

  it('même adresse visée depuis plusieurs IP : 429 à la 4e demande dans l\'heure (même réponse, compte existant ou non)', async () => {
    const { statuses } = await burst('/api/v1/auth/forgot-password', () => ({ email: '  Victime@Example.test ' }), 4, () => nextIp());
    expect(statuses.slice(0, 3)).toEqual([200, 200, 200]);
    expect(statuses[3]).toBe(429);
  });

  it('renvoi de code : 429 à la 4e demande pour la même adresse', async () => {
    const { statuses, last } = await burst('/api/v1/auth/resend-otp', () => ({ email: 'renvoi@example.test' }), 4, () => nextIp());
    expect(statuses[3]).toBe(429);
    expect(last.body.code).toBe('EMAIL_RATE_LIMIT');
  });

  it('réinitialisation du mot de passe : 429 à la 11e tentative depuis une IP', async () => {
    const ip = nextIp();
    const { statuses, last } = await burst('/api/v1/auth/reset-password', (i) => ({ email: `z${i}@example.test`, code: '000000', newPassword: 'Nouveau-Mot2Passe' }), 11, () => ip);
    expect(statuses[10]).toBe(429);
    expect(last.body.code).toBe('RESET_RATE_LIMIT');
  });

  it('secours MFA par e-mail : 429 à la 11e demande depuis une IP', async () => {
    const ip = nextIp();
    const { statuses } = await burst('/api/v1/auth/login/mfa/email', () => ({ tempToken: 'inconnu' }), 11, () => ip);
    expect(statuses[10]).toBe(429);
  });

  it('les limites sont séparées par IP : une autre connexion n\'est pas bloquée', async () => {
    const res = await request(app).post('/api/v1/auth/forgot-password').set('X-Forwarded-For', nextIp()).send({ email: 'autre@example.test' });
    expect(res.status).toBe(200);
  });
});
