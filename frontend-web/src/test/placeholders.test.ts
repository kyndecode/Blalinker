/**
 * Textes indicatifs courts (UX-13) : ils étaient coupés sur mobile (accueil, recherche) et à
 * toutes les tailles sur la connexion (« +221 77 000 00 00 ou email@exemple.com »). Avec des
 * champs à 16 px sur mobile, environ 24 caractères tiennent dans le champ le plus étroit.
 * Aucun indicatif de pays dans un exemple (« partout en Afrique »).
 */
import { describe, expect, it } from 'vitest';
import fr from '../i18n/fr.json';
import en from '../i18n/en.json';

const KEYS = ['auth.phone_or_email_placeholder', 'home.search_placeholder', 'text_search.what_placeholder'];
const get = (json: unknown, key: string) => key.split('.').reduce<unknown>((n, p) => (n as Record<string, unknown>)[p], json) as string;

describe('textes indicatifs', () => {
  it.each(KEYS)('%s : 24 caractères au plus, sans indicatif de pays', (key) => {
    for (const json of [fr, en]) {
      const value = get(json, key);
      expect(value.length).toBeLessThanOrEqual(24);
      expect(value).not.toMatch(/\+\d{2,3}/);
    }
  });
});
