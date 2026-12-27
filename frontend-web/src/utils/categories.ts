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

/** Catégorie de l'arbre public (GET /categories), avec ses sous-catégories. */
export interface CategoryTreeNode {
  name: string;
  slug: string;
  children?: Array<{ name: string; slug: string }>;
}

/**
 * Traduction d'un nom de catégorie reçu SANS son slug (cartes de la recherche sur carte : la
 * réponse ne donne que les noms en base) : le slug est retrouvé dans l'arbre des catégories.
 * Nom inconnu de l'arbre : affiché tel quel.
 */
export function categoryNameLabeler(t: TFunction, tree: readonly CategoryTreeNode[]): (name: string) => string {
  const slugByName = new Map<string, string>();
  for (const parent of tree) {
    slugByName.set(parent.name, parent.slug);
    for (const child of parent.children ?? []) slugByName.set(child.name, child.slug);
  }
  return (name) => {
    const slug = slugByName.get(name);
    return slug ? categoryLabel(t, slug, name) : name;
  };
}
