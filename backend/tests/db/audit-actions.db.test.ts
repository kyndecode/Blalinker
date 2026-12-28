/**
 * Journal d'audit des actions sensibles (RBAC §5.8) : réinitialisation du mot de passe réussie
 * journalisée, sans mot de passe ni code dans l'entrée.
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

import request from 'supertest';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';
import { hashOTP, otpExpiresAt } from '../../src/utils/otp.util';

const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

if (url && /supabase\.co|supabase\.com|pooler\.supabase|onrender\.com/i.test(url)) {
  throw new Error('TEST_DATABASE_URL pointe vers un hébergeur distant : refusé (base locale jetable uniquement).');
}

const RUN = `au${Date.now().toString(36)}`;
const EMAIL = `reset-${RUN}@diagnostic.invalid`;
const NEW_PASSWORD = 'Nouveau-Mot2Passe-Local';

describeDb('PostgreSQL réel — journal des actions sensibles', () => {
  let app: Express;
  let prisma: PrismaClient;
  let userId = '';

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    jest.resetModules();
    ({ app } = await import('../../src/app'));
    ({ prisma } = await import('../../src/config/database'));
    userId = (await prisma.user.create({
      data: { email: EMAIL, passwordHash: `$2b$12$AUDITHASHX${RUN}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`, role: 'client', status: 'active' },
    })).id;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ userId }, { entityId: userId }] } });
    await prisma.otpCode.deleteMany({ where: { userId } });
    await prisma.userSession.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it('réinitialisation du mot de passe réussie : journalisée, sans secret, IP hachée', async () => {
    await prisma.otpCode.create({ data: { userId, codeHash: await hashOTP('482913'), purpose: 'password_reset', expiresAt: otpExpiresAt(10) } });
    const res = await request(app).post('/api/v1/auth/reset-password').send({ email: EMAIL, code: '482913', password: NEW_PASSWORD });
    expect(res.status).toBe(200);
    const logs = await prisma.auditLog.findMany({ where: { userId, action: 'auth.password.reset' } });
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toMatch(/482913|Nouveau-Mot2Passe/);
    expect(logs[0].ipHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
