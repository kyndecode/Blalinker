/**
 * Libellés français des valeurs techniques renvoyées par l'API (moyens de paiement, statuts).
 * Une valeur inconnue reste lisible (tirets bas remplacés), jamais affichée brute.
 */

/** Moyens de paiement (transactions et retraits). */
export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  wave: 'Wave',
  orange_money: 'Orange Money',
  free_money: 'Free Money',
  mtn_momo: 'MTN MoMo',
  cash: 'Espèces',
  bank_transfer: 'Virement bancaire',
};

/** Statuts d'une demande de retrait. */
export const PAYOUT_STATUS_LABELS: Record<string, string> = {
  pending: 'En attente',
  approved: 'Approuvé',
  paid: 'Payé',
  rejected: 'Rejeté',
};

/** Valeur technique inconnue rendue lisible : « moov_money » -> « Moov money ». */
export function humanize(value: string): string {
  const text = value.replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : value;
}

export function paymentMethodLabel(method: string | null | undefined): string {
  if (!method) return '-';
  return PAYMENT_METHOD_LABELS[method] ?? humanize(method);
}

export function payoutStatusLabel(status: string): string {
  return PAYOUT_STATUS_LABELS[status] ?? humanize(status);
}

/** État d'un paiement dans une phrase (« paiement encaissé »), en minuscules. */
export const PAYMENT_STATUS_PHRASES: Record<string, string> = {
  pending: 'en attente',
  processing: 'en cours',
  completed: 'encaissé',
  failed: 'échoué',
  refunded: 'remboursé',
};

export function paymentStatusPhrase(status: string): string {
  return PAYMENT_STATUS_PHRASES[status] ?? humanize(status).toLowerCase();
}
