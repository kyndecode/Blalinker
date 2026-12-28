import { Router, type Request } from 'express';
import { createHash } from 'node:crypto';
import { authController } from './auth.controller';
import { validate } from '../../middlewares/validate.middleware';
import { authenticate, requireAdmin } from '../../middlewares/auth.middleware';
import { captchaGuard } from '../../middlewares/captcha.middleware';
import { dedicatedLimiter } from '../../middlewares/security.middleware';
import { honeypot } from '../../middlewares/honeypot.middleware';
import { invitationsController } from '../admin/invitations.controller';
import { acceptInvitationSchema, invitationTokenSchema } from '../admin/invitations.schemas';
import {
  registerSchema,
  verifyOtpSchema,
  loginSchema,
  loginMfaSchema,
  mfaEmailFallbackSchema,
  totpSetupSchema,
  totpCodeSchema,
  googleLoginSchema,
  refreshTokenSchema,
  resendOtpSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from './auth.schemas';

const router = Router();

// ─── Limites dédiées aux routes qui envoient un e-mail ou un code ───
// Elles comptent TOUTES les requêtes (réponses génériques comprises) et passent avant la
// validation : le quota d'envoi gratuit (Brevo) ne peut plus être épuisé depuis une connexion.
// Les valeurs par IP restent larges car beaucoup d'utilisateurs partagent une même IP
// (opérateurs mobiles, cybercafés) ; la limite par adresse visée protège chaque boîte.
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** Adresse (e-mail ou téléphone) visée par la demande, hachée : jamais en clair dans Redis. */
function targetKey(req: Request): string {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.replace(/\s+/g, '') : '';
  const target = email || phone;
  return target ? createHash('sha256').update(target).digest('hex') : '';
}
const noTarget = (req: Request) => targetKey(req) === '';

const perIp = (name: string, windowMs: number, max: number, code: string, message: string) =>
  dedicatedLimiter({ prefix: `rl:${name}:ip:`, windowMs, max, code, message });
const perTarget = (name: string, windowMs: number, max: number, code: string, message: string) =>
  dedicatedLimiter({ prefix: `rl:${name}:to:`, windowMs, max, code, message, keyGenerator: targetKey, skip: noTarget });

const TOO_MANY_FROM_CONNECTION = 'Trop de demandes depuis cette connexion. Réessayez dans 15 minutes.';
const TOO_MANY_FOR_ADDRESS = 'Trop de demandes pour cette adresse. Vérifiez votre boîte de réception (et les indésirables), puis réessayez dans une heure.';

const registerLimits = [
  perIp('register', HOUR, 10, 'REGISTER_RATE_LIMIT', 'Trop d’inscriptions depuis cette connexion. Réessayez dans une heure.'),
  perTarget('register', HOUR, 3, 'REGISTER_RATE_LIMIT', TOO_MANY_FOR_ADDRESS),
];
const forgotLimits = [
  perIp('forgot', 15 * MINUTE, 10, 'EMAIL_RATE_LIMIT', TOO_MANY_FROM_CONNECTION),
  perTarget('forgot', HOUR, 3, 'EMAIL_RATE_LIMIT', TOO_MANY_FOR_ADDRESS),
];
const resendLimits = [
  perIp('resend', 15 * MINUTE, 10, 'EMAIL_RATE_LIMIT', TOO_MANY_FROM_CONNECTION),
  perTarget('resend', HOUR, 3, 'EMAIL_RATE_LIMIT', TOO_MANY_FOR_ADDRESS),
];
const resetLimits = [
  perIp('reset', 15 * MINUTE, 10, 'RESET_RATE_LIMIT', 'Trop de tentatives de réinitialisation depuis cette connexion. Réessayez dans 15 minutes.'),
  perTarget('reset', 15 * MINUTE, 5, 'RESET_RATE_LIMIT', 'Trop de tentatives pour cette adresse. Demandez un nouveau code dans 15 minutes.'),
];
const mfaEmailLimits = [
  perIp('mfa-email', 15 * MINUTE, 10, 'EMAIL_RATE_LIMIT', TOO_MANY_FROM_CONNECTION),
];

// POST /api/v1/auth/register
router.post('/register',
  ...registerLimits,
  // Champ piège rempli : réponse identique à une inscription réussie, rien n'est créé.
  honeypot((_req, res) => res.status(201).json({
    message: 'Compte créé. Saisissez le code de vérification reçu pour l’activer.',
  })),
  captchaGuard(),
  validate(registerSchema),
  authController.register
);

// POST /api/v1/auth/verify-otp
router.post('/verify-otp',
  validate(verifyOtpSchema),
  authController.verifyOtp
);

// POST /api/v1/auth/resend-otp
router.post('/resend-otp',
  ...resendLimits,
  validate(resendOtpSchema),
  authController.resendOtp
);

// POST /api/v1/auth/login
router.post('/login',
  validate(loginSchema),
  authController.login
);

// POST /api/v1/auth/login/verify-mfa
router.post('/login/verify-mfa',
  validate(loginMfaSchema),
  authController.verifyMfa
);

// POST /api/v1/auth/login/mfa/email — secours « pas accès à mon application »
router.post('/login/mfa/email',
  ...mfaEmailLimits,
  validate(mfaEmailFallbackSchema),
  authController.requestMfaEmail
);

// ─── Double authentification par application (administration) ───
// GET /api/v1/auth/mfa/status
router.get('/mfa/status', authenticate, authController.mfaStatus);

// POST /api/v1/auth/mfa/totp/setup
router.post('/mfa/totp/setup',
  authenticate, requireAdmin,
  validate(totpSetupSchema),
  authController.totpSetup
);

// POST /api/v1/auth/mfa/totp/activate
router.post('/mfa/totp/activate',
  authenticate, requireAdmin,
  validate(totpCodeSchema),
  authController.totpActivate
);

// POST /api/v1/auth/mfa/recovery-codes
router.post('/mfa/recovery-codes',
  authenticate, requireAdmin,
  validate(totpCodeSchema),
  authController.regenerateRecoveryCodes
);

// POST /api/v1/auth/google
router.post('/google',
  validate(googleLoginSchema),
  authController.googleLogin
);

// POST /api/v1/auth/forgot-password
router.post('/forgot-password',
  ...forgotLimits,
  validate(forgotPasswordSchema),
  authController.forgotPassword
);

// POST /api/v1/auth/reset-password
router.post('/reset-password',
  ...resetLimits,
  validate(resetPasswordSchema),
  authController.resetPassword
);

// POST /api/v1/auth/refresh-token
router.post('/refresh-token',
  validate(refreshTokenSchema),
  authController.refreshToken
);

// POST /api/v1/auth/logout — sans jeton d'accès obligatoire (voir authController.logout)
router.post('/logout',
  authController.logout
);

// Invitations de l'équipe d'administration (public, sans session) : 10 essais / 15 min / IP.
const invitationPublicLimiter = dedicatedLimiter({
  prefix: 'rl:invite-public:',
  windowMs: 15 * 60 * 1000,
  max: 10,
  code: 'INVITATION_RATE_LIMIT',
  message: 'Trop de tentatives. Réessayez dans quelques minutes.',
});
router.post('/invitations/inspect', invitationPublicLimiter, validate(invitationTokenSchema), invitationsController.inspect);
router.post('/invitations/accept', invitationPublicLimiter, validate(acceptInvitationSchema), invitationsController.accept);

export default router;
