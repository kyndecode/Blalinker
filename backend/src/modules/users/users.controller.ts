import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';
import { sendEmail, emailTemplates } from '../../config/email';
import { maskEmail } from '../../utils/mask.util';
import { auditFromReq } from '../../utils/audit.util';
import type { UpdateMeInput } from './users.schemas';

/**
 * Changer l'adresse e-mail du compte exige le mot de passe actuel : un jeton d'accès seul ne
 * doit pas suffire (l'adresse sert ensuite au « mot de passe oublié » et au code de secours).
 * Les comptes créés par Google n'ont pas de mot de passe connu : le message l'indique.
 */
export const CURRENT_PASSWORD_REQUIRED_MESSAGE =
  'Pour changer d’adresse e-mail, saisissez votre mot de passe actuel. '
  + 'Si vous vous connectez avec Google, créez d’abord un mot de passe avec « Mot de passe oublié », puis recommencez.';
export const INVALID_CURRENT_PASSWORD_MESSAGE =
  'Mot de passe actuel incorrect. L’adresse e-mail n’a pas été modifiée.';

export const usersController = {
  async getMe(req: Request, res: Response) {
    if (!req.user?.id) {
      return res.status(401).json({ error: 'Authentification requise' });
    }

    try {
      const user = await prisma.user.findUnique({
        where: { id: req.user.id },
        include: {
          profile: {
            select: {
              firstName: true,
              lastName: true,
              bio: true,
              city: true,
              country: true,
              avatarUrl: true,
              idVerified: true,
            },
          },
        },
      });

      if (!user || user.deletedAt) {
        return res.status(404).json({ error: 'Utilisateur introuvable' });
      }

      return res.json({
        id: user.id,
        role: user.role,
        email: user.email ?? '',
        phone: user.phone ?? '',
        firstName: user.profile?.firstName ?? '',
        lastName: user.profile?.lastName ?? '',
        bio: user.profile?.bio ?? '',
        city: user.profile?.city ?? '',
        country: user.profile?.country ?? '',
        avatarUrl: user.profile?.avatarUrl ?? '',
        isVerified: user.profile?.idVerified ?? false,
        // Permissions de l'équipe (pour afficher le menu de l'administration) ; jamais pour les clients.
        ...(user.role === 'admin' || user.role === 'super_admin'
          ? { permissions: Array.isArray(user.permissions) ? user.permissions : [] }
          : {}),
      });
    } catch {
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  async updateMe(req: Request, res: Response) {
    if (!req.user?.id) {
      return res.status(401).json({ error: 'Authentification requise' });
    }

    const payload = req.body as UpdateMeInput;

    try {
      const current = await prisma.user.findFirst({
        where: { id: req.user.id, deletedAt: null },
        select: { email: true, passwordHash: true },
      });
      if (!current) {
        return res.status(404).json({ error: 'Utilisateur introuvable' });
      }

      // Le formulaire de profil renvoie toujours l'adresse : seul un VRAI changement est contrôlé.
      const previousEmail = current.email ?? null;
      const emailChanges = payload.email !== undefined && payload.email !== (previousEmail ?? '').toLowerCase();

      if (emailChanges) {
        if (!payload.currentPassword) {
          return res.status(403).json({ error: CURRENT_PASSWORD_REQUIRED_MESSAGE, code: 'CURRENT_PASSWORD_REQUIRED' });
        }
        const passwordOk = await bcrypt.compare(payload.currentPassword, current.passwordHash);
        if (!passwordOk) {
          return res.status(403).json({ error: INVALID_CURRENT_PASSWORD_MESSAGE, code: 'INVALID_CURRENT_PASSWORD' });
        }

        const duplicate = await prisma.user.findFirst({
          where: {
            email: payload.email,
            id: { not: req.user.id },
            deletedAt: null,
          },
          select: { id: true },
        });

        if (duplicate) {
          return res.status(409).json({ error: 'Cet email est déjà utilisé' });
        }
      }

      const profileData: Record<string, string | null> = {};
      if (payload.firstName !== undefined) profileData.firstName = payload.firstName;
      if (payload.lastName !== undefined) profileData.lastName = payload.lastName;
      if (payload.bio !== undefined) profileData.bio = payload.bio || null;
      if (payload.city !== undefined) profileData.city = payload.city || null;
      if (payload.country !== undefined) profileData.country = payload.country || 'CI';

      await prisma.$transaction(async (tx) => {
        if (emailChanges) {
          await tx.user.update({
            where: { id: req.user!.id },
            data: { email: payload.email },
          });
        }

        if (Object.keys(profileData).length > 0) {
          await tx.profile.upsert({
            where: { userId: req.user!.id },
            update: profileData,
            create: {
              userId: req.user!.id,
              firstName: profileData.firstName ?? 'Client',
              lastName: profileData.lastName ?? 'BLA',
              bio: profileData.bio ?? null,
              city: profileData.city ?? null,
              country: profileData.country ?? 'CI',
            },
          });
        }
      });

      if (emailChanges) {
        await auditFromReq(req, 'user.email.changed', {
          entity: 'user',
          entityId: req.user.id,
          oldData: { email: maskEmail(previousEmail) },
          newData: { email: maskEmail(payload.email) },
        });
        // Avis à l'ancienne adresse : son titulaire est prévenu si ce n'est pas lui.
        if (previousEmail) {
          void sendEmail({ to: previousEmail, ...emailTemplates.emailChanged(maskEmail(payload.email)) })
            .catch((err) => logger.error('Échec de l’avis de changement d’adresse', {
              userId: req.user?.id,
              error: err instanceof Error ? err.message : String(err),
            }));
        }
      }

      return res.json({ message: 'Profil mis à jour' });
    } catch {
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },
};
