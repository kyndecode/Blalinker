import type { TFunction } from 'i18next';

/** Traduction fournie par le serveur (contrat D1, C-D10 / P-D16) : clé = type, paramètres du texte. */
export interface NotificationI18n {
  key: string;
  params?: Record<string, string> | null;
}

interface NotificationLike {
  title: string | null;
  body: string | null;
  i18n?: NotificationI18n | null;
}

/** Variante du texte selon les paramètres (décision, statut, motif, nature du signalement). */
function variants(key: string, params: Record<string, string>): { title: string; body: string } {
  const withReason = params.reason ? '_reason' : '';
  switch (key) {
    case 'booking.rejected':
    case 'booking.cancelled':
      return { title: 'title', body: `body${withReason}` };
    case 'booking.dispute_resolved':
      return { title: 'title', body: `body_${params.outcome}` };
    case 'report.created':
      return { title: `title_${params.kind === 'dispute' ? 'dispute' : 'report'}`, body: `body_${params.kind === 'dispute' ? 'dispute' : 'report'}` };
    case 'report.updated':
      return { title: 'title', body: `body_${params.status}${withReason}` };
    case 'contact_status':
      return { title: 'title', body: params.subject ? 'body' : 'body_no_subject' };
    default:
      return { title: 'title', body: 'body' };
  }
}

/**
 * Titre et texte d'une notification dans la langue du site : le serveur enregistre un texte
 * français ; s'il fournit `i18n`, le texte vient des traductions (notifications.types.<clé>),
 * avec les valeurs codées traduites (objet de la demande, statut). Sans `i18n` (ancienne
 * notification, type non traduisible) ou sans traduction : texte enregistré.
 */
export function notificationText(t: TFunction, n: NotificationLike): { title: string; body: string | null } {
  const stored = { title: n.title ?? t('notifications.fallback_title'), body: n.body };
  const key = n.i18n?.key;
  if (!key || !/^[a-z_]+(\.[a-z_]+)?$/.test(key)) return stored;
  const params: Record<string, string> = { ...(n.i18n?.params ?? {}) };
  if (key === 'contact_status') {
    if (params.subject) params.subject = t(`contact.subject_options.${params.subject}`, { defaultValue: params.subject });
    if (params.status) params.status = t(`notifications.contact_status_values.${params.status}`, { defaultValue: params.status });
  }
  const { title: titleKey, body: bodyKey } = variants(key, params);
  const base = `notifications.types.${key}`;
  const title = t(`${base}.${titleKey}`, { ...params, defaultValue: '' });
  const body = t(`${base}.${bodyKey}`, { ...params, defaultValue: '' });
  return title && body ? { title, body } : stored;
}
