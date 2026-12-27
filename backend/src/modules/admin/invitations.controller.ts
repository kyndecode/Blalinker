/**
 * Invitations de l'équipe d'administration (RBAC multi-admin).
 *
 * - Jeton aléatoire de 32 octets, transmis UNIQUEMENT dans le lien envoyé par e-mail (fragment
 *   `#t=`, jamais envoyé au serveur dans l'adresse ni dans l'en-tête Referer) ; seul son SHA-256
 *   est stocké. Usage unique, 48 h maximum (contrainte CHECK en base), révocable en un clic.
 * - Jamais de super-administrateur par invitation ; plafond de délégation (on n'accorde que ce
 *   que l'on détient) ; une adresse déjà utilisée n'est jamais promue.
 * - L'acceptation crée le compte sans ouvrir de session : la première connexion passe par le
 *   second facteur (code e-mail), preuve de possession de la boîte.
 */
import type { Request, Response } from 'express';
import { createHash, randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { emailTemplates, sendEmail } from '../../config/email';
import { ROLE_LABELS, presetPermissions, sanitizePermissions } from '../../config/permissions';
import { auditFromReq, writeAudit } from '../../utils/audit.util';
import { maskEmail } from '../../utils/mask.util';
import { guardGrant } from './team.guard';
import { actorOf } from './team.controller';
import type { AcceptInvitationInput, CreateInvitationInput } from './invitations.schemas';

export const INVITATION_TTL_MS = 48 * 60 * 60 * 1000;

type InvitationStatus = 'pending' | 'expired' | 'accepted' | 'revoked';

const INVALID = {
  error: 'Ce lien d’invitation n’est plus valable (déjà utilisé, révoqué ou expiré). Demandez une nouvelle invitation.',
  code: 'INVITATION_INVALID',
};

class InvitationError extends Error {
  constructor(public status: number, public body: { error: string; code: string }) {
    super(body.code);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = { error: 'Invitation introuvable', code: 'NOT_FOUND' };

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function newToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashInvitationToken(token) };
}

function adminAppUrl(): string {
  const base = env.ADMIN_APP_URL ?? (env.NODE_ENV === 'production' ? 'https://admin.blalinker.com' : 'http://localhost:5174');
  return base.replace(/\/+$/, '');
}

function invitationLink(token: string): string {
  return `${adminAppUrl()}/invitation#t=${token}`;
}

function statusOf(inv: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now = new Date()): InvitationStatus {
  if (inv.acceptedAt) return 'accepted';
  if (inv.revokedAt) return 'revoked';
  return inv.expiresAt.getTime() <= now.getTime() ? 'expired' : 'pending';
}

function roleLabel(preset: string | null, adminTitle: string | null): string {
  return adminTitle || (preset ? ROLE_LABELS[preset] : undefined) || 'Administrateur';
}

const invitationSelect = {
  id: true, email: true, preset: true, adminTitle: true, permissions: true, expiresAt: true,
  emailSentAt: true, acceptedAt: true, revokedAt: true, createdAt: true,
  invitedBy: { select: { email: true } },
} as const;

type InvitationRow = {
  id: string; email: string; preset: string | null; adminTitle: string | null; permissions: unknown;
  expiresAt: Date; emailSentAt: Date | null; acceptedAt: Date | null; revokedAt: Date | null; createdAt: Date;
  invitedBy?: { email: string | null } | null;
};

/** Vue d'administration : jamais le jeton ni son empreinte. */
function view(inv: InvitationRow) {
  return {
    id: inv.id,
    email: inv.email,
    preset: inv.preset,
    adminTitle: inv.adminTitle,
    permissions: sanitizePermissions(inv.permissions),
    status: statusOf(inv),
    expiresAt: inv.expiresAt,
    emailSentAt: inv.emailSentAt,
    acceptedAt: inv.acceptedAt,
    revokedAt: inv.revokedAt,
    createdAt: inv.createdAt,
    invitedBy: inv.invitedBy?.email ?? null,
  };
}

/** Envoie le lien ; si l'e-mail ne part pas, le lien est rendu UNE fois pour copie manuelle. */
async function deliver(req: Request, inv: InvitationRow, token: string) {
  const link = invitationLink(token);
  const template = emailTemplates.adminInvitation(link, roleLabel(inv.preset, inv.adminTitle), inv.expiresAt);
  let sent = false;
  try {
    sent = await sendEmail({ to: inv.email, subject: template.subject, html: template.html });
  } catch (err) {
    logger.error('Invitation : envoi de l’e-mail impossible', { error: err instanceof Error ? err.message : String(err) });
  }
  if (sent) {
    const updated = await prisma.adminInvitation.update({ where: { id: inv.id }, data: { emailSentAt: new Date() }, select: invitationSelect });
    return { invitation: view(updated), emailSent: true as const };
  }
  await auditFromReq(req, 'admin.invitation.link_shown', { entity: 'admin_invitation', entityId: inv.id, newData: { email: maskEmail(inv.email) } });
  return { invitation: view(inv), emailSent: false as const, link };
}

export const invitationsController = {
  /** GET /admin/team/invitations */
  async list(_req: Request, res: Response) {
    try {
      const rows = await prisma.adminInvitation.findMany({ orderBy: { createdAt: 'desc' }, take: 100, select: invitationSelect });
      return res.json({ data: rows.map(view) });
    } catch (err) {
      logger.error('Invitations : liste indisponible', { error: err instanceof Error ? err.message : String(err) });
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** POST /admin/team/invitations */
  async create(req: Request, res: Response) {
    const data = req.body as CreateInvitationInput;
    const permissions = data.permissions !== undefined
      ? sanitizePermissions(data.permissions)
      : data.preset ? [...presetPermissions(data.preset)] : [];
    const denial = guardGrant(actorOf(req), permissions);
    if (denial) {
      await auditFromReq(req, 'admin.invitation.denied', { entity: 'admin_invitation', newData: { code: denial.body.code } });
      return res.status(denial.status).json(denial.body);
    }

    try {
      const taken = await prisma.user.findFirst({ where: { email: data.email }, select: { id: true } });
      if (taken) {
        return res.status(409).json({ error: 'Cette adresse e-mail est déjà utilisée par un compte.', code: 'EMAIL_TAKEN', field: 'email' });
      }

      const { token, tokenHash } = newToken();
      const now = new Date();
      const invitation = await prisma.$transaction(async (tx) => {
        // Une seule invitation en attente par adresse : la précédente est révoquée.
        await tx.adminInvitation.updateMany({
          where: { email: data.email, acceptedAt: null, revokedAt: null },
          data: { revokedAt: now, revokedById: req.user!.id },
        });
        return tx.adminInvitation.create({
          data: {
            email: data.email,
            tokenHash,
            preset: data.preset ?? null,
            permissions,
            adminTitle: data.adminTitle ?? (data.preset ? ROLE_LABELS[data.preset] : null) ?? null,
            invitedById: req.user!.id,
            createdAt: now,
            expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
          },
          select: invitationSelect,
        });
      });

      await auditFromReq(req, 'admin.invitation.created', {
        entity: 'admin_invitation', entityId: invitation.id,
        newData: { email: maskEmail(invitation.email), preset: invitation.preset, permissions },
      });
      return res.status(201).json(await deliver(req, invitation, token));
    } catch (err) {
      logger.error('Invitations : création impossible', { error: err instanceof Error ? err.message : String(err) });
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** POST /admin/team/invitations/:id/revoke */
  async revoke(req: Request, res: Response) {
    if (!UUID.test(req.params.id)) return res.status(404).json(NOT_FOUND);
    try {
      const { count } = await prisma.adminInvitation.updateMany({
        where: { id: req.params.id, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date(), revokedById: req.user!.id },
      });
      if (count === 0) {
        const exists = await prisma.adminInvitation.findUnique({ where: { id: req.params.id }, select: { id: true } });
        if (!exists) return res.status(404).json(NOT_FOUND);
        return res.status(409).json({ error: 'Cette invitation est déjà acceptée ou révoquée.', code: 'INVITATION_CLOSED' });
      }
      await auditFromReq(req, 'admin.invitation.revoked', { entity: 'admin_invitation', entityId: req.params.id });
      return res.json({ message: 'Invitation révoquée' });
    } catch (err) {
      logger.error('Invitations : révocation impossible', { error: err instanceof Error ? err.message : String(err) });
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** POST /admin/team/invitations/:id/resend : nouveau jeton (l'ancien devient invalide), nouvelle échéance. */
  async resend(req: Request, res: Response) {
    if (!UUID.test(req.params.id)) return res.status(404).json(NOT_FOUND);
    try {
      const current = await prisma.adminInvitation.findUnique({ where: { id: req.params.id }, select: invitationSelect });
      if (!current) return res.status(404).json(NOT_FOUND);
      if (current.acceptedAt || current.revokedAt) {
        return res.status(409).json({ error: 'Cette invitation est déjà acceptée ou révoquée.', code: 'INVITATION_CLOSED' });
      }
      const denial = guardGrant(actorOf(req), sanitizePermissions(current.permissions));
      if (denial) return res.status(denial.status).json(denial.body);

      const { token, tokenHash } = newToken();
      const now = new Date();
      const { count } = await prisma.adminInvitation.updateMany({
        where: { id: current.id, acceptedAt: null, revokedAt: null },
        data: { tokenHash, createdAt: now, expiresAt: new Date(now.getTime() + INVITATION_TTL_MS), emailSentAt: null },
      });
      if (count === 0) return res.status(409).json({ error: 'Cette invitation est déjà acceptée ou révoquée.', code: 'INVITATION_CLOSED' });
      const renewed = await prisma.adminInvitation.findUniqueOrThrow({ where: { id: current.id }, select: invitationSelect });
      await auditFromReq(req, 'admin.invitation.resent', { entity: 'admin_invitation', entityId: current.id });
      return res.json(await deliver(req, renewed, token));
    } catch (err) {
      logger.error('Invitations : renvoi impossible', { error: err instanceof Error ? err.message : String(err) });
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** POST /auth/invitations/inspect (public) : adresse masquée, rôle, échéance. */
  async inspect(req: Request, res: Response) {
    const { token } = req.body as { token: string };
    try {
      const inv = await prisma.adminInvitation.findFirst({
        where: { tokenHash: hashInvitationToken(token), acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { email: true, preset: true, adminTitle: true, expiresAt: true },
      });
      if (!inv) return res.status(410).json(INVALID);
      return res.json({ email: maskEmail(inv.email), role: roleLabel(inv.preset, inv.adminTitle), expiresAt: inv.expiresAt });
    } catch (err) {
      logger.error('Invitations : lecture impossible', { error: err instanceof Error ? err.message : String(err) });
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** POST /auth/invitations/accept (public) : crée le compte, sans ouvrir de session. */
  async accept(req: Request, res: Response) {
    const data = req.body as AcceptInvitationInput;
    const tokenHash = hashInvitationToken(data.token);
    try {
      const passwordHash = await bcrypt.hash(data.password, 12);
      const created = await prisma.$transaction(async (tx) => {
        const now = new Date();
        // Réservation atomique du jeton : deux acceptations simultanées ne créent qu'un compte.
        const claim = await tx.adminInvitation.updateMany({
          where: { tokenHash, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
          data: { acceptedAt: now },
        });
        if (claim.count !== 1) throw new InvitationError(410, INVALID);
        const inv = await tx.adminInvitation.findUniqueOrThrow({ where: { tokenHash } });
        const taken = await tx.user.findFirst({ where: { email: inv.email }, select: { id: true } });
        if (taken) {
          throw new InvitationError(409, { error: 'Cette adresse e-mail est déjà utilisée par un compte.', code: 'EMAIL_TAKEN' });
        }
        const user = await tx.user.create({
          data: {
            email: inv.email,
            passwordHash,
            role: 'admin',
            status: 'active',
            mfaEnabled: true,
            permissions: sanitizePermissions(inv.permissions),
            adminTitle: roleLabel(inv.preset, inv.adminTitle),
            profile: { create: { firstName: data.firstName, lastName: data.lastName, idVerified: true } },
          },
          select: { id: true },
        });
        await tx.adminInvitation.update({ where: { id: inv.id }, data: { acceptedUserId: user.id } });
        return { userId: user.id, invitationId: inv.id };
      });

      await writeAudit({
        userId: created.userId,
        action: 'admin.invitation.accepted',
        entity: 'admin_invitation',
        entityId: created.invitationId,
        ip: req.ip,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 500) : undefined,
      });
      return res.status(201).json({
        message: 'Compte créé. Connectez-vous à l’administration avec votre adresse e-mail et ce mot de passe ; un code de vérification vous sera envoyé.',
      });
    } catch (err) {
      if (err instanceof InvitationError) return res.status(err.status).json(err.body);
      logger.error('Invitations : acceptation impossible', { error: err instanceof Error ? err.message : String(err) });
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },
};
