/**
 * Nombre suivi de son nom accordé (A-D16, E4), selon les règles de la langue : en français, 0 et
 * 1 au singulier (« 0 réservation », « 1 prestataire », « 2 prestataires ») ; en anglais, 1 seul
 * (« 0 bookings », « 1 booking »). Nombre formaté à la manière de la langue (« 1 200 »).
 */
import type { LoginLang } from './login';

/** Nom au singulier (`one`) et au pluriel (`other`). */
export interface CountNoun {
  one: string;
  other: string;
}

const LOCALES: Record<LoginLang, string> = { fr: 'fr-FR', en: 'en-GB' };

export function countLabel(count: number, noun: CountNoun, lang: LoginLang = 'fr'): string {
  const locale = LOCALES[lang];
  const form = new Intl.PluralRules(locale).select(count) === 'one' ? noun.one : noun.other;
  return `${count.toLocaleString(locale)} ${form}`;
}
