/**
 * Dates des réservations : un seul format pour tout le site (liste, tableau de bord, détail).
 * Jour, mois en toutes lettres, année, heure et minutes, jamais les secondes ; le jour de la
 * semaine en option (détail). Le texte de la langue est gardé tel quel : pas de majuscule forcée
 * (« mercredi 30 décembre 2026 à 09:00 », « Wednesday 30 December 2026 at 09:00 »).
 */
export function formatDateTime(value: string | number | Date, locale: string, options: { weekday?: boolean } = {}): string {
  return new Date(value).toLocaleString(locale, {
    ...(options.weekday ? { weekday: 'long' as const } : {}),
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
