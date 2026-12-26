import type { TFunction } from 'i18next';

/** Slug de la base -> clé de traduction `home.categories.<clé>` (identiques sauf exception). */
const LABEL_KEYS: Record<string, string> = { 'nettoyage-menage': 'nettoyage' };

/**
 * Nom affiché d'une catégorie : traduction par slug si elle existe (« Bâtiment » / « Construction »),
 * sinon le nom saisi dans l'administration (catégorie ajoutée plus tard).
 */
export function categoryLabel(t: TFunction, slug: string, fallback: string): string {
  const key = LABEL_KEYS[slug] ?? slug;
  return t(`home.categories.${key}.label`, { defaultValue: fallback });
}
