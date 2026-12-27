import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';

/**
 * Notifications dans l'application (cloche du site et de l'administration).
 *
 * Règles :
 * - une notification ne doit JAMAIS faire échouer l'action métier qui l'émet :
 *   toute erreur est journalisée puis ignorée ;
 * - `data` ne contient que des identifiants, un lien interne et les paramètres du texte
 *   (statut, décision, motif saisi par l'équipe ou la contrepartie) : jamais de donnée
 *   personnelle de la contrepartie (e-mail, téléphone, adresse) ;
 * - `title` / `body` restent écrits en français (repli) ; le site affiche le texte de sa langue
 *   à partir de `type` et des paramètres de `data` (voir `notificationI18n`).
 */

export const NOTIFICATION_TYPES = [
  'booking.created',
  'booking.accepted',
  'booking.rejected',
  'booking.started',
  'booking.completed',
  'booking.validated',
  'booking.cancelled',
  'booking.disputed',
  'booking.dispute_resolved',
  'review.published',
  'review.received',
  'review.rejected',
  'report.created',
  'report.updated',
  'kyc.approved',
  'kyc.rejected',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationInput {
  type: NotificationType;
  title: string;
  body?: string;
  /** Lien interne relatif (ex. « /bookings/<id> »), jamais d'URL externe. */
  link?: string;
  data?: Record<string, string | number | boolean | null>;
}

const MAX_TITLE = 200;
const MAX_BODY = 1000;

function toRow(userId: string, input: NotificationInput): Prisma.NotificationCreateManyInput {
  const link = input.link && input.link.startsWith('/') && !input.link.startsWith('//') ? input.link : undefined;
  return {
    userId,
    type: input.type,
    title: input.title.slice(0, MAX_TITLE),
    body: input.body ? input.body.slice(0, MAX_BODY) : null,
    data: { ...(input.data ?? {}), ...(link ? { link } : {}) },
  };
}

/**
 * Traduction côté site (C-D10 / P-D16) : clé = type, paramètres lus dans `data`.
 * Un paramètre obligatoire absent (notification antérieure à ce contrat) ou une valeur hors liste
 * donnent `null` : le site affiche alors `title` / `body` tels qu'enregistrés.
 */
type ParamSpec = { required?: Record<string, readonly string[] | null>; optional?: readonly string[] };
const ANY = null;
const I18N_SPEC: Record<string, ParamSpec> = {
  'booking.created': {},
  'booking.accepted': {},
  'booking.rejected': { optional: ['reason'] },
  'booking.started': {},
  'booking.completed': {},
  'booking.validated': {},
  'booking.cancelled': { optional: ['reason'] },
  'booking.disputed': {},
  'booking.dispute_resolved': { required: { outcome: ['validate', 'cancel'] } },
  'review.published': {},
  'review.received': {},
  'review.rejected': { required: { reason: ANY } },
  'report.created': {},
  'report.updated': { required: { status: ['resolved', 'dismissed'] }, optional: ['reason'] },
  'kyc.approved': {},
  'kyc.rejected': { required: { reason: ANY } },
  contact_status: {
    required: { status: ['new', 'read', 'answered', 'done', 'closed'] },
    optional: ['subject'],
  },
};

export interface NotificationI18n {
  key: string;
  params: Record<string, string>;
}

export function notificationI18n(notification: { type: string; data: unknown }): NotificationI18n | null {
  const spec = I18N_SPEC[notification.type];
  if (!spec) return null;
  const data = notification.data && typeof notification.data === 'object' && !Array.isArray(notification.data)
    ? (notification.data as Record<string, unknown>)
    : {};
  const params: Record<string, string> = {};
  for (const [name, allowed] of Object.entries(spec.required ?? {})) {
    const value = data[name];
    if (typeof value !== 'string' || !value.trim()) return null;
    if (allowed && !allowed.includes(value)) return null;
    params[name] = value;
  }
  for (const name of spec.optional ?? []) {
    const value = data[name];
    if (typeof value === 'string' && value.trim()) params[name] = value;
  }
  // Signalement reçu par l'équipe : litige sur une réservation ou signalement simple.
  if (notification.type === 'report.created') params.kind = typeof data.bookingId === 'string' ? 'dispute' : 'report';
  return { key: notification.type, params };
}

/** Notifie un ou plusieurs utilisateurs. Ne lève jamais d'exception. */
export async function notifyUsers(userIds: Array<string | null | undefined>, input: NotificationInput): Promise<number> {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return 0;
  try {
    const { count } = await prisma.notification.createMany({ data: ids.map((id) => toRow(id, input)) });
    return count;
  } catch (err) {
    logger.error('Notification non enregistrée', {
      type: input.type,
      recipients: ids.length,
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }
}

export function notifyUser(userId: string | null | undefined, input: NotificationInput): Promise<number> {
  return notifyUsers([userId], input);
}

/**
 * Notifie les membres actifs de l'équipe qui détiennent la permission donnée
 * (le super-administrateur détient toutes les permissions).
 */
export async function notifyStaff(permission: string, input: NotificationInput): Promise<number> {
  try {
    const staff = await prisma.user.findMany({
      where: { role: { in: ['admin', 'super_admin'] }, status: 'active', deletedAt: null },
      select: { id: true, role: true, permissions: true },
    });
    const recipients = staff
      .filter((member) => member.role === 'super_admin'
        || (Array.isArray(member.permissions) && (member.permissions as unknown[]).includes(permission)))
      .map((member) => member.id);
    return await notifyUsers(recipients, input);
  } catch (err) {
    logger.error('Notification équipe non enregistrée', {
      type: input.type,
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }
}
