import type { TFunction } from 'i18next';

/** Canal réellement utilisé par le serveur pour envoyer le code (réponse « delivery »). */
export interface OtpDelivery {
  channels: Array<'email' | 'sms'>;
  email?: string;
  phone?: string;
}

export function parseDelivery(value: unknown): OtpDelivery | null {
  const d = value as { channels?: unknown; email?: unknown; phone?: unknown } | null | undefined;
  if (!d || !Array.isArray(d.channels)) return null;
  const channels = d.channels.filter((c): c is 'email' | 'sms' => c === 'email' || c === 'sms');
  if (channels.length === 0) return null;
  return {
    channels,
    email: typeof d.email === 'string' ? d.email : undefined,
    phone: typeof d.phone === 'string' ? d.phone : undefined,
  };
}

/**
 * Phrase « code envoyé » fidèle au canal réel (destination masquée par le serveur). Sans
 * information (page rechargée), texte neutre : on n'annonce jamais un SMS qui n'est pas parti.
 */
export function deliveryText(t: TFunction, delivery: OtpDelivery | null): string {
  const email = delivery?.channels.includes('email') ? delivery.email : undefined;
  const phone = delivery?.channels.includes('sms') ? delivery.phone : undefined;
  if (email && phone) return t('auth.otp_sent_both', { email, phone });
  if (email) return t('auth.otp_sent_email', { email });
  if (phone) return t('auth.otp_sent_sms', { phone });
  return t('auth.otp_sent_unknown');
}
