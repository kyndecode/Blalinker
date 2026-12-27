/**
 * Titre du service d'une réservation (P-D4).
 *
 * Le titre est copié dans la réservation au moment de la demande (`serviceTitle`), et dans les
 * réservations plus anciennes juste avant la réactivation d'un service archivé : il prime sur le
 * titre actuel du service, qui peut avoir été recréé depuis sous un autre nom. Les réservations
 * sans copie (antérieures à la colonne) gardent le titre actuel du service.
 */

type WithServiceTitle = {
  serviceTitle?: string | null;
  service?: { title: string } | null;
};

/** Titre à afficher : copie enregistrée, sinon titre actuel du service. */
export function bookingServiceTitle(booking: WithServiceTitle): string | null {
  return booking.serviceTitle ?? booking.service?.title ?? null;
}

/**
 * Réponse d'API inchangée : `service.title` porte le titre enregistré et le champ interne
 * `serviceTitle` est retiré.
 */
export function withRecordedServiceTitle<T extends WithServiceTitle>(booking: T): Omit<T, 'serviceTitle'> {
  const { serviceTitle, ...rest } = booking;
  if (!booking.service || !serviceTitle) return rest;
  return { ...rest, service: { ...booking.service, title: serviceTitle } } as unknown as Omit<T, 'serviceTitle'>;
}
