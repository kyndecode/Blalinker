jest.mock('../../src/config/env', () => ({
  env: {
    NODE_ENV: 'test',
    PORT: 3000,
    APP_URL: 'http://localhost:3000',
    CORS_ORIGIN: 'http://localhost:5173',
    DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    REDIS_URL: 'redis://localhost:6379',
    JWT_PRIVATE_KEY: 'test-private-key',
    JWT_PUBLIC_KEY: 'test-public-key',
    JWT_ACCESS_EXPIRY: '15m',
    JWT_REFRESH_EXPIRY: '30d',
    ENCRYPTION_KEY: 'a'.repeat(64),
    BREVO_FROM_EMAIL: 'contact@blalinker.com',
    BREVO_FROM_NAME: 'BLA Services',
    ADMIN_EMAIL: 'contact@blalinker.com',
    ADMIN_PASSWORD: 'BlaAdmin2024!',
    AI_SERVICE_URL: 'http://localhost:8000',
    MFA_ENABLED: true,
  },
}));

jest.mock('../../src/config/database', () => ({
  prisma: {
    user: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    userSession: {
      create: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    },
    otpCode: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), create: jest.fn(), findFirst: jest.fn(), update: jest.fn(), deleteMany: jest.fn() },
    profile: { upsert: jest.fn() },
    providerProfile: { upsert: jest.fn() },
  },
}));

jest.mock('../../src/config/redis', () => ({
  redis: { set: jest.fn(), get: jest.fn(), del: jest.fn(), setex: jest.fn() },
}));

jest.mock('../../src/config/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('../../src/config/email', () => ({
  sendEmail: jest.fn().mockResolvedValue(true),
  emailTemplates: {
    otpRegister: jest.fn().mockReturnValue({ subject: 'OTP', html: '<p>test</p>' }),
    otpLogin: jest.fn().mockReturnValue({ subject: 'OTP', html: '<p>test</p>' }),
    otpPasswordReset: jest.fn().mockReturnValue({ subject: 'OTP', html: '<p>test</p>' }),
  },
}));

jest.mock('../../src/utils/sms.util', () => ({
  sendSMS: jest.fn().mockResolvedValue(true),
  // Configuration réelle actuelle : aucun fournisseur SMS.
  isSmsConfigured: jest.fn().mockReturnValue(false),
}));

jest.mock('../../src/utils/jwt.util', () => ({
  signAccessToken: jest.fn().mockReturnValue('mock-access-token'),
  signRefreshToken: jest.fn().mockReturnValue('mock-refresh-token'),
  verifyRefreshToken: jest.fn(),
  revokeToken: jest.fn().mockResolvedValue(undefined),
  generateTokenFamily: jest.fn().mockReturnValue('mock-family'),
}));

jest.mock('../../src/utils/otp.util', () => ({
  generateOTP: jest.fn().mockReturnValue('123456'),
  hashOTP: jest.fn().mockResolvedValue('$2b$10$hashed'),
  verifyOTP: jest.fn().mockResolvedValue(true),
  otpExpiresAt: jest.fn().mockReturnValue(new Date(Date.now() + 600_000)),
}));

jest.mock('bcryptjs', () => ({
  hash: jest.fn().mockResolvedValue('$2b$12$hashed-password'),
  compare: jest.fn().mockResolvedValue(true),
}));

import { prisma } from '../../src/config/database';
import { redis } from '../../src/config/redis';
import { AuthService } from '../../src/modules/auth/auth.service';

const authService = new AuthService();

const mockUser = prisma.user as jest.Mocked<typeof prisma.user>;
const mockSession = prisma.userSession as jest.Mocked<typeof prisma.userSession>;
const mockOtp = prisma.otpCode as jest.Mocked<typeof prisma.otpCode>;
const mockRedis = redis as jest.Mocked<typeof redis>;

const USER_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SESSION_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

const fakeUser = {
  id: USER_ID,
  phone: '+221770000000',
  email: 'client@example.com',
  passwordHash: '$2b$12$hashed-password',
  role: 'client' as const,
  status: 'active' as const,
  mfaEnabled: false,
  deletedAt: null,
  lockedUntil: null,
  loginAttempts: 0,
};

const fakeOtp = {
  id: 'otp-id',
  userId: USER_ID,
  codeHash: '$2b$10$hashed',
  purpose: 'registration' as const,
  expiresAt: new Date(Date.now() + 600_000),
  usedAt: null,
  attempts: 0,
};

describe('AuthService', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('register()', () => {
    const input = {
      firstName: 'Awa',
      lastName: 'Ndiaye',
      countryCode: 'SN',
      phone: '+221770000000',
      email: 'new@test.com',
      password: 'Secret123!',
      role: 'client' as const,
    };

    it('creates account and sends OTP', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue(null);
      (mockUser.create as jest.Mock).mockResolvedValue({ id: USER_ID, role: 'client' });
      (mockOtp.create as jest.Mock).mockResolvedValue({});

      const result = await authService.register(input, '127.0.0.1');

      expect(result.message).toMatch(/Compte/);
      expect(mockUser.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          phone: input.phone,
          email: input.email,
          role: 'client',
          profile: {
            create: {
              firstName: input.firstName,
              lastName: input.lastName,
              country: input.countryCode,
            },
          },
        }),
      }));
    });

    it('throws 409 if phone already exists', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, phone: input.phone });

      await expect(authService.register(input, '127.0.0.1')).rejects.toMatchObject({ status: 409 });
      expect(mockUser.create).not.toHaveBeenCalled();
    });

    it('throws 409 if email already exists', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, phone: null, email: input.email });

      await expect(authService.register(input, '127.0.0.1')).rejects.toMatchObject({ status: 409 });
      expect(mockUser.create).not.toHaveBeenCalled();
    });

    it('resends OTP when existing account is pending', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, status: 'pending' });
      (mockOtp.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });
      (mockOtp.create as jest.Mock).mockResolvedValue({});

      const result = await authService.register(input, '127.0.0.1');

      expect(result.message).toMatch(/nouveau code de vérification/);
      expect(mockUser.create).not.toHaveBeenCalled();
      expect(mockOtp.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: USER_ID,
            purpose: 'registration',
            usedAt: null,
          }),
        })
      );
      expect(mockOtp.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('login()', () => {
    const credentials = { phone: '+221770000000', password: 'Secret123!' };

    it('returns tokens when MFA disabled', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, mfaEnabled: false });
      (mockUser.update as jest.Mock).mockResolvedValue(fakeUser);
      (mockSession.create as jest.Mock).mockResolvedValue({ id: SESSION_ID });

      const result = await authService.login(credentials, '127.0.0.1');

      expect(result.mfaRequired).toBe(false);
      expect(result).toHaveProperty('accessToken');
    });

    it('returns mfaRequired when MFA enabled', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, mfaEnabled: true });
      (mockUser.update as jest.Mock).mockResolvedValue(fakeUser);
      (mockOtp.create as jest.Mock).mockResolvedValue({});
      (mockRedis.setex as jest.Mock).mockResolvedValue('OK');

      const result = await authService.login(credentials, '127.0.0.1');

      expect(result.mfaRequired).toBe(true);
      expect(result).toHaveProperty('tempToken');
    });

    it('throws 401 when user is not found', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(authService.login(credentials, '127.0.0.1')).rejects.toMatchObject({ status: 401 });
    });

    it('throws 401 when password is wrong', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue(fakeUser);
      const bcrypt = require('bcryptjs');
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(false);
      (mockUser.update as jest.Mock).mockResolvedValue(fakeUser);

      await expect(authService.login(credentials, '127.0.0.1')).rejects.toMatchObject({ status: 401 });
    });

    it('throws 423 when account is locked', async () => {
      const lockedUser = { ...fakeUser, lockedUntil: new Date(Date.now() + 30 * 60_000) };
      (mockUser.findFirst as jest.Mock).mockResolvedValue(lockedUser);

      await expect(authService.login(credentials, '127.0.0.1')).rejects.toMatchObject({ status: 423 });
    });
  });

  describe('verifyRegistration()', () => {
    it('activates user and returns tokens with valid OTP', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, status: 'pending' });
      (mockOtp.findFirst as jest.Mock).mockResolvedValue(fakeOtp);
      (mockOtp.update as jest.Mock).mockResolvedValue({});
      (mockUser.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
      (mockSession.create as jest.Mock).mockResolvedValue({ id: SESSION_ID });

      const result = await authService.verifyRegistration(fakeUser.phone, undefined, '123456');

      expect(result).toHaveProperty('accessToken');
      // Activation conditionnelle : seul un compte encore « en attente » passe à « actif ».
      expect(mockUser.updateMany).toHaveBeenCalledWith({ where: { id: USER_ID, status: 'pending' }, data: { status: 'active' } });
    });

    it('throws 404 when user is not found', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(authService.verifyRegistration('+221770000000', undefined, '000000'))
        .rejects.toMatchObject({ status: 404 });
    });
  });

  describe('resendOtp()', () => {
    it('sends a new OTP for pending account', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, status: 'pending' });
      (mockOtp.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });
      (mockOtp.create as jest.Mock).mockResolvedValue({});

      const result = await authService.resendOtp(fakeUser.phone, undefined, 'registration', '127.0.0.1');

      expect(result.message).toMatch(/Nouveau code/);
      expect(mockOtp.deleteMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ userId: USER_ID, purpose: 'registration' }),
      }));
      expect(mockOtp.create).toHaveBeenCalledTimes(1);
    });

    it('throws 409 when account is already active', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, status: 'active' });

      await expect(authService.resendOtp(fakeUser.phone, undefined, 'registration', '127.0.0.1'))
        .rejects.toMatchObject({ status: 409 });

      expect(mockOtp.create).not.toHaveBeenCalled();
    });

    it('throws 404 when user is not found', async () => {
      (mockUser.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(authService.resendOtp('+221790000000', undefined, 'registration', '127.0.0.1'))
        .rejects.toMatchObject({ status: 404 });
    });
  });

  describe('refreshTokens()', () => {
    it('throws 401 on invalid refresh token', async () => {
      const { verifyRefreshToken } = require('../../src/utils/jwt.util');
      (verifyRefreshToken as jest.Mock).mockImplementationOnce(() => {
        throw new Error('Token expiré');
      });

      await expect(authService.refreshTokens('invalid-token')).rejects.toMatchObject({ status: 401 });
    });

    it('throws 401 when session is missing', async () => {
      const { verifyRefreshToken } = require('../../src/utils/jwt.util');
      (verifyRefreshToken as jest.Mock).mockReturnValueOnce({ userId: USER_ID, sessionId: SESSION_ID });
      (mockSession.findFirst as jest.Mock).mockResolvedValue(null);
      (mockSession.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });

      await expect(authService.refreshTokens('stolen-token')).rejects.toMatchObject({ status: 401 });
    });
  });
});

describe('AuthService : canal réel du code (UX-07)', () => {
  beforeEach(() => jest.clearAllMocks());
  const input = {
    firstName: 'Awa', lastName: 'Ndiaye', countryCode: 'SN', phone: '+221770000000',
    email: 'awa.ndiaye@example.com', password: 'Secret123!', role: 'client' as const,
  };

  it('inscription : la réponse indique le canal utilisé (e-mail, SMS non configuré) et l\'adresse masquée', async () => {
    (mockUser.findFirst as jest.Mock).mockResolvedValue(null);
    (mockUser.create as jest.Mock).mockResolvedValue({ id: USER_ID, role: 'client' });
    (mockOtp.create as jest.Mock).mockResolvedValue({ id: 'otp-1' });

    const result = await authService.register(input, '127.0.0.1') as { delivery?: unknown };

    expect(result.delivery).toEqual({ channels: ['email'], email: 'aw***@example.com' });
    expect(JSON.stringify(result)).not.toContain(input.phone);
  });

  it('renvoi de code : même indication du canal', async () => {
    (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, status: 'pending' });
    (mockOtp.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });
    (mockOtp.create as jest.Mock).mockResolvedValue({ id: 'otp-2' });

    const result = await authService.resendOtp(fakeUser.phone, undefined, 'registration', '127.0.0.1') as { delivery?: unknown };

    expect(result.delivery).toEqual({ channels: ['email'], email: 'cl***@example.com' });
  });

  it('SMS configuré et envoyé : le canal SMS est annoncé avec le numéro masqué', async () => {
    const sms = jest.requireMock('../../src/utils/sms.util') as { isSmsConfigured: jest.Mock };
    sms.isSmsConfigured.mockReturnValueOnce(true);
    (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, status: 'pending' });
    (mockOtp.create as jest.Mock).mockResolvedValue({ id: 'otp-3' });

    const result = await authService.resendOtp(fakeUser.phone, undefined, 'registration', '127.0.0.1') as { delivery?: unknown };

    expect(result.delivery).toEqual({ channels: ['sms', 'email'], phone: '+22*******000', email: 'cl***@example.com' });
  });

  it('connexion avec code : le canal est indiqué', async () => {
    (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, mfaEnabled: true });
    (mockUser.update as jest.Mock).mockResolvedValue(fakeUser);
    (mockOtp.create as jest.Mock).mockResolvedValue({ id: 'otp-4' });
    (mockRedis.setex as jest.Mock).mockResolvedValue('OK');

    const result = await authService.login({ phone: fakeUser.phone, password: 'Secret123!' }, '127.0.0.1') as { delivery?: unknown };

    expect(result.delivery).toEqual({ channels: ['email'], email: 'cl***@example.com' });
  });
});

describe('AuthService : adresse ou numéro déjà utilisé (E2E-13)', () => {
  beforeEach(() => jest.clearAllMocks());
  const input = {
    firstName: 'Awa', lastName: 'Ndiaye', countryCode: 'SN', phone: '+221770000000',
    email: 'new@test.com', password: 'Secret123!', role: 'client' as const,
  };

  it('e-mail déjà utilisé : 409 EMAIL_TAKEN, champ email, message accentué', async () => {
    (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, phone: '+221779999999', email: input.email });
    await expect(authService.register(input, '127.0.0.1')).rejects.toMatchObject({
      status: 409, code: 'EMAIL_TAKEN', field: 'email', message: 'Cette adresse e-mail est déjà utilisée.',
    });
  });

  it('téléphone déjà utilisé : 409 PHONE_TAKEN, champ phone', async () => {
    (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, phone: input.phone, email: 'autre@test.com' });
    await expect(authService.register(input, '127.0.0.1')).rejects.toMatchObject({
      status: 409, code: 'PHONE_TAKEN', field: 'phone', message: 'Ce numéro de téléphone est déjà utilisé.',
    });
  });

  it('compte en attente : message accentué, sans « OTP »', async () => {
    (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, status: 'pending' });
    (mockOtp.create as jest.Mock).mockResolvedValue({ id: 'otp-5' });
    const result = await authService.register(input, '127.0.0.1');
    expect(result.message).toBe('Compte déjà créé mais non vérifié. Un nouveau code de vérification a été envoyé.');
  });
});

describe('AuthService : un compte banni ou suspendu ne se réactive jamais par un code d\'inscription (SEC-01)', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each(['banned', 'suspended'] as const)('renvoi d\'un code d\'inscription refusé pour un compte %s', async (status) => {
    (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, status });
    await expect(authService.resendOtp(fakeUser.phone, undefined, 'registration', '127.0.0.1'))
      .rejects.toMatchObject({ status: 409 });
    expect(mockOtp.create).not.toHaveBeenCalled();
  });

  it.each(['banned', 'suspended', 'active'] as const)('vérification d\'inscription refusée pour un compte %s : statut inchangé, aucun jeton', async (status) => {
    (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, status });
    (mockOtp.findFirst as jest.Mock).mockResolvedValue(fakeOtp);
    await expect(authService.verifyRegistration(fakeUser.phone, undefined, '123456')).rejects.toMatchObject({ status: 409 });
    expect(mockUser.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'active' } }));
    expect(mockUser.updateMany).not.toHaveBeenCalled();
    expect(mockSession.create).not.toHaveBeenCalled();
  });
});

describe('AuthService : verrouillage sans révéler l\'existence d\'un compte (SEC-09)', () => {
  const store = new Map<string, { n: number; exp: number }>();
  const r = redis as unknown as Record<string, jest.Mock>;
  beforeEach(() => {
    jest.clearAllMocks();
    store.clear();
    r.incr = jest.fn(async (k: string) => { const e = store.get(k) ?? { n: 0, exp: 0 }; e.n += 1; store.set(k, e); return e.n; });
    r.expire = jest.fn(async (k: string, s: number) => { const e = store.get(k); if (e) e.exp = Date.now() + s * 1000; return 1; });
    r.get = jest.fn(async (k: string) => (store.has(k) ? String(store.get(k)!.n) : null));
    r.ttl = jest.fn(async (k: string) => { const e = store.get(k); return e ? Math.ceil((e.exp - Date.now()) / 1000) : -2; });
  });

  async function attempts(n: number, email: string) {
    const out: Array<{ status?: number; message?: string }> = [];
    for (let i = 0; i < n; i += 1) {
      try { await authService.login({ email, password: 'Faux-Mot2Passe' }, '127.0.0.1'); out.push({ status: 200 }); }
      catch (e) { out.push(e as { status?: number; message?: string }); }
    }
    return out;
  }

  it('adresse inconnue : 5 refus 401 puis la même réponse 423 qu\'un compte verrouillé', async () => {
    (mockUser.findFirst as jest.Mock).mockResolvedValue(null);
    const out = await attempts(6, 'inconnu@example.com');
    expect(out.slice(0, 5).map((e) => e.status)).toEqual([401, 401, 401, 401, 401]);
    expect(out[5].status).toBe(423);
    expect(out[5].message).toMatch(/^Compte temporairement verrouillé\. Réessayez dans \d+ minutes\.$/);

    (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, lockedUntil: new Date(Date.now() + 30 * 60_000), loginAttempts: 5 });
    const [locked] = await attempts(1, fakeUser.email);
    expect(locked.status).toBe(423);
    expect(locked.message).toMatch(/^Compte temporairement verrouillé\. Réessayez dans \d+ minutes\.$/);
  }, 15_000);

  it('verrou expiré : un seul échec ne reverrouille pas le compte pour 30 minutes', async () => {
    const bcrypt = jest.requireMock('bcryptjs') as { compare: jest.Mock };
    bcrypt.compare.mockResolvedValueOnce(false);
    (mockUser.findFirst as jest.Mock).mockResolvedValue({ ...fakeUser, lockedUntil: new Date(Date.now() - 60_000), loginAttempts: 5 });
    (mockUser.update as jest.Mock).mockResolvedValue(fakeUser);

    await expect(authService.login({ email: fakeUser.email, password: 'Faux' }, '127.0.0.1')).rejects.toMatchObject({ status: 401 });

    const data = (mockUser.update as jest.Mock).mock.calls[0][0].data as { loginAttempts: number; lockedUntil?: Date };
    expect(data.loginAttempts).toBe(1);
    expect(data.lockedUntil).toBeUndefined();
  });
});
