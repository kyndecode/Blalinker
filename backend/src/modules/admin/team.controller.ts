import { auditWhere } from './insights.controller';
import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';
import { getPaginationParams, getSkip, paginate } from '../../utils/pagination.util';
import { auditFromReq } from '../../utils/audit.util';
import { mfaService } from '../auth/mfa.service';
import {
  ALL_PERMISSIONS,
  ROLE_PRESETS,
  ROLE_LABELS,
  presetPermissions,
  sanitizePermissions,
} from '../../config/permissions';
import type { CreateAdminInput, UpdateAdminInput, ResetAdminPasswordInput } from './team.schemas';
import { disconnectUser } from '../../realtime/socketRegistry';
import { guardGrant, guardTeamAction, type TeamAction, type TeamActor, type TeamDenial } from './team.guard';

const ADMIN_ROLES = ['admin', 'super_admin'] as const;

export function actorOf(req: Request): TeamActor {
  return { id: req.user!.id, role: req.user!.role, permissions: req.user!.permissions ?? [], isOwner: Boolean(req.user!.isOwner) };
}

/** Un propriétaire est-il désigné (compte actif non supprimé) ? */
async function ownerDesignated(): Promise<boolean> {
  return (await prisma.user.count({ where: { isOwner: true, deletedAt: null } })) > 0;
}

/**
 * Permissions à enregistrer. La liste cochée fait foi quand elle est envoyée : le rôle
 * prédéfini ne sert qu'à pré-remplir (une permission décochée n'est jamais accordée).
 */
function resolvePermissions(preset?: string, explicit?: unknown): string[] {
  if (explicit !== undefined) return sanitizePermissions(explicit);
  return preset ? [...presetPermissions(preset)] : [];
}

function deny(res: Response, denial: TeamDenial) {
  return res.status(denial.status).json(denial.body);
}

/** Membre de l'équipe visé par une action, avec le contrôle des règles de protection. */
async function loadTarget(req: Request, res: Response, action: TeamAction) {
  const target = await prisma.user.findFirst({
    where: { id: req.params.id, role: { in: [...ADMIN_ROLES] }, deletedAt: null },
    select: { id: true, role: true, status: true, permissions: true, isOwner: true },
  });
  if (!target) {
    res.status(404).json({ error: 'Membre admin introuvable' });
    return null;
  }
  const denial = guardTeamAction(actorOf(req), target, action);
  if (denial) {
    await auditFromReq(req, 'admin.team.denied', { entity: 'user', entityId: target.id, newData: { action, code: denial.body.code } });
    deny(res, denial);
    return null;
  }
  return target;
}

export const teamController = {
  /** GET /admin/team/meta — catalogue des permissions + presets (pour l'UI) */
  async meta(_req: Request, res: Response) {
    return res.json({
      permissions: ALL_PERMISSIONS,
      presets: Object.entries(ROLE_PRESETS).map(([key, perms]) => ({
        key,
        label: ROLE_LABELS[key] ?? key,
        permissions: perms,
      })),
    });
  },

  /** GET /admin/team — liste des membres de l'équipe admin */
  async list(req: Request, res: Response) {
    const { page, limit } = getPaginationParams(req.query as Record<string, unknown>);
    const where = { role: { in: [...ADMIN_ROLES] }, deletedAt: null };
    try {
      const [rows, total] = await Promise.all([
        prisma.user.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: getSkip({ page, limit }),
          take: limit,
          select: {
            id: true, email: true, role: true, status: true, adminTitle: true,
            permissions: true, lastLoginAt: true, createdAt: true,
            profile: { select: { firstName: true, lastName: true } },
          },
        }),
        prisma.user.count({ where }),
      ]);
      return res.json(paginate(rows, total, { page, limit }));
    } catch (err) {
      logger.error('Erreur liste équipe admin', err);
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** POST /admin/team — créer un membre admin (Manager, Support, KYC…) */
  async create(req: Request, res: Response) {
    const data = req.body as CreateAdminInput;

    // Seul un super_admin crée un super_admin ou accorde la gestion des admins ;
    // les autres n'accordent que des permissions qu'ils détiennent (plafond de délégation).
    const wantsSuper = data.role === 'super_admin';
    const permissions = resolvePermissions(data.preset, data.permissions);
    try {
      const denial = guardGrant(actorOf(req), permissions, wantsSuper, wantsSuper && await ownerDesignated());
      if (denial) return deny(res, denial);

      const exists = await prisma.user.findFirst({ where: { email: data.email }, select: { id: true } });
      if (exists) return res.status(409).json({ error: 'Cet email est déjà utilisé' });

      const passwordHash = await bcrypt.hash(data.password, 12);
      const created = await prisma.user.create({
        data: {
          email: data.email,
          passwordHash,
          role: wantsSuper ? 'super_admin' : 'admin',
          status: 'active',
          // MFA actif dès la création : OTP e-mail jusqu'à la configuration de l'application.
          mfaEnabled: true,
          permissions,
          adminTitle: data.adminTitle || (data.preset ? ROLE_LABELS[data.preset] : undefined) || 'Administrateur',
          profile: { create: { firstName: data.firstName, lastName: data.lastName, country: 'CI', idVerified: true } },
        },
        select: { id: true, email: true, role: true, adminTitle: true, permissions: true },
      });

      await auditFromReq(req, 'admin.team.create', { entity: 'user', entityId: created.id, newData: { role: created.role, permissions } });
      return res.status(201).json({ message: 'Membre admin créé', member: created });
    } catch (err) {
      logger.error('Erreur création membre admin', err);
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** PATCH /admin/team/:id — modifier droits / titre / statut */
  async update(req: Request, res: Response) {
    const { id } = req.params;
    const data = req.body as UpdateAdminInput;

    // Ni auto-promotion ni auto-suspension : ses propres droits sont modifiés par un autre membre habilité.
    if (id === req.user!.id && (data.status !== undefined || data.preset !== undefined || data.permissions !== undefined)) {
      return res.status(400).json({ error: 'Vous ne pouvez pas modifier vos propres droits ni votre statut.' });
    }

    try {
      const target = await loadTarget(req, res, 'update');
      if (!target) return res;

      const update: Record<string, unknown> = {};
      if (data.adminTitle !== undefined) update.adminTitle = data.adminTitle;
      if (data.status !== undefined) update.status = data.status;
      if (data.preset !== undefined || data.permissions !== undefined) {
        const permissions = resolvePermissions(data.preset, data.permissions);
        const denial = guardGrant(actorOf(req), permissions);
        if (denial) return deny(res, denial);
        update.permissions = permissions;
      }

      // Au moins un super-administrateur ACTIF doit rester.
      if (target.role === 'super_admin' && data.status === 'suspended') {
        const otherActive = await prisma.user.count({
          where: { role: 'super_admin', status: 'active', deletedAt: null, id: { not: target.id } },
        });
        if (otherActive < 1) {
          return res.status(400).json({ error: 'Impossible de suspendre le dernier super administrateur actif.' });
        }
      }

      const updated = await prisma.user.update({
        where: { id },
        data: update,
        select: { id: true, email: true, role: true, status: true, adminTitle: true, permissions: true },
      });

      // Membre suspendu : ses sessions sont fermées immédiatement.
      if (data.status === 'suspended') {
        await prisma.userSession.deleteMany({ where: { userId: id } });
        disconnectUser(id);
      }

      await auditFromReq(req, 'admin.team.update', {
        entity: 'user', entityId: id,
        oldData: { role: target.role, status: target.status, permissions: target.permissions },
        newData: update,
      });
      return res.json({ message: 'Membre mis à jour', member: updated });
    } catch (err) {
      logger.error('Erreur mise à jour membre admin', err);
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** DELETE /admin/team/:id — supprimer (soft delete) un membre admin */
  async remove(req: Request, res: Response) {
    const { id } = req.params;
    if (id === req.user!.id) {
      return res.status(400).json({ error: 'Vous ne pouvez pas supprimer votre propre compte.' });
    }
    try {
      const target = await loadTarget(req, res, 'remove');
      if (!target) return res;

      if (target.role === 'super_admin') {
        // Défense en profondeur : seuls les super-administrateurs ACTIFS comptent.
        const otherActive = await prisma.user.count({
          where: { role: 'super_admin', status: 'active', deletedAt: null, id: { not: target.id } },
        });
        if (otherActive < 1) {
          return res.status(400).json({ error: 'Impossible de supprimer le dernier super administrateur actif.' });
        }
      }

      await prisma.$transaction([
        prisma.user.update({ where: { id }, data: { deletedAt: new Date(), status: 'suspended' } }),
        prisma.userSession.deleteMany({ where: { userId: id } }),
      ]);
      disconnectUser(id);

      await auditFromReq(req, 'admin.team.delete', { entity: 'user', entityId: id });
      return res.json({ message: 'Membre supprimé' });
    } catch (err) {
      logger.error('Erreur suppression membre admin', err);
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** POST /admin/team/:id/force-logout — révoque toutes les sessions du membre */
  async forceLogout(req: Request, res: Response) {
    const { id } = req.params;
    try {
      // Uniquement un membre de l'équipe ; un super_admin ne peut être déconnecté que par un super_admin.
      const target = await loadTarget(req, res, 'force_logout');
      if (!target) return res;

      const { count } = await prisma.userSession.deleteMany({ where: { userId: id } });
      disconnectUser(id);
      await auditFromReq(req, 'admin.team.force_logout', { entity: 'user', entityId: id, newData: { sessionsRevoked: count, result: 'success' } });
      return res.json({ message: 'Sessions révoquées' });
    } catch (err) {
      logger.error('Erreur force logout', err);
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** POST /admin/team/:id/reset-password — réinitialise le mot de passe d'un membre */
  async resetPassword(req: Request, res: Response) {
    const { id } = req.params;
    const data = req.body as ResetAdminPasswordInput;
    try {
      const target = await loadTarget(req, res, 'reset_password');
      if (!target) return res;

      const passwordHash = await bcrypt.hash(data.password, 12);
      const ops: Promise<unknown>[] = [
        prisma.user.update({ where: { id }, data: { passwordHash, loginAttempts: 0, lockedUntil: null } }),
      ];
      if (data.forceLogout) ops.push(prisma.userSession.deleteMany({ where: { userId: id } }));
      await Promise.all(ops);
      if (data.forceLogout) disconnectUser(id);

      await auditFromReq(req, 'admin.team.reset_password', { entity: 'user', entityId: id });
      return res.json({ message: 'Mot de passe réinitialisé' });
    } catch (err) {
      logger.error('Erreur reset password admin', err);
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /**
   * POST /admin/team/:id/reset-mfa — réinitialise l'application d'authentification
   * d'un membre (perte du téléphone). Le MFA reste actif (OTP e-mail jusqu'à une
   * nouvelle configuration) ; toutes ses sessions sont fermées ; action journalisée.
   */
  async resetMfa(req: Request, res: Response) {
    const { id } = req.params;
    if (id === req.user!.id) {
      return res.status(400).json({ error: 'Utilisez un code de récupération ou le code par e-mail pour votre propre compte.' });
    }
    try {
      const target = await loadTarget(req, res, 'reset_mfa');
      if (!target) return res;

      await mfaService.resetTotp(id, { actorId: req.user!.id, ip: req.ip, via: 'admin.team' });
      return res.json({ message: 'Application d\'authentification réinitialisée. Sessions du membre fermées.' });
    } catch (err) {
      logger.error('Erreur réinitialisation MFA', { error: err instanceof Error ? err.message : String(err) });
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** GET /admin/audit — journal d'audit */
  async auditLog(req: Request, res: Response) {
    const { page, limit } = getPaginationParams(req.query as Record<string, unknown>);
    // Filtres : action, entité, auteur (userId), période.
    const where = auditWhere(req.query as Record<string, unknown>);
    try {
      const [rows, total] = await Promise.all([
        prisma.auditLog.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: getSkip({ page, limit }),
          take: limit,
          include: { user: { select: { email: true, adminTitle: true } } },
        }),
        prisma.auditLog.count({ where }),
      ]);
      return res.json(paginate(rows, total, { page, limit }));
    } catch (err) {
      logger.error('Erreur journal audit', err);
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },
};
