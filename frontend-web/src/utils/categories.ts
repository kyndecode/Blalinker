import type { TFunction } from 'i18next';

/** Slug de la base -> clé de traduction `home.categories.<clé>` (identiques sauf exception). */
const LABEL_KEYS: Record<string, string> = { 'nettoyage-menage': 'nettoyage' };

/**
 * Nom affiché d'une sous-catégorie : traduction par slug (`categories_sub.<slug>`, « Plomberie » /
 * « Plumbing »), sinon le nom saisi dans l'administration (sous-catégorie ajoutée plus tard).
 */
export function subcategoryLabel(t: TFunction, slug: string, fallback: string): string {
  return t(`categories_sub.${slug}`, { defaultValue: fallback });
}

/**
 * Nom affiché d'une catégorie : traduction par slug si elle existe (« Bâtiment » / « Construction »),
 * puis nom de sous-catégorie (niveau inconnu : suggestions, résultats de recherche), sinon le nom
 * saisi dans l'administration.
 */
export function categoryLabel(t: TFunction, slug: string, fallback: string): string {
  const key = LABEL_KEYS[slug] ?? slug;
  const top = t(`home.categories.${key}.label`, { defaultValue: '' });
  return top || subcategoryLabel(t, slug, fallback);
}
