import { Router } from 'express';
import { authenticate } from '../../middlewares/auth.middleware';
import { validate } from '../../middlewares/validate.middleware';
import { dedicatedLimiter } from '../../middlewares/security.middleware';
import { usersController } from './users.controller';
import { updateMeSchema } from './users.schemas';

const router = Router();

/**
 * Mot de passe actuel refusé lors d'un changement d'adresse : 5 essais par 15 minutes et par
 * compte (un jeton d'accès volé ne permet pas d'essayer des mots de passe en série).
 */
const currentPasswordLimiter = dedicatedLimiter({
  prefix: 'rl:me-password:',
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => `user:${req.user?.id ?? 'anonyme'}`,
  countOnly: (_req, res) => res.statusCode === 403,
  code: 'PROFILE_RATE_LIMIT',
  message: 'Trop d’essais de mot de passe. Pour votre sécurité, réessayez dans 15 minutes.',
});

router.get('/me', authenticate, usersController.getMe);
router.patch('/me', authenticate, currentPasswordLimiter, validate(updateMeSchema), usersController.updateMe);

export default router;
