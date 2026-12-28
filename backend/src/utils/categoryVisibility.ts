import { Prisma } from '@prisma/client';

/**
 * Catégorie visible du public (E1) : active, et sa catégorie principale aussi quand c'est une
 * sous-catégorie. Un service rangé ailleurs n'est ni listé, ni affiché, ni réservable.
 */
export const visibleCategoryWhere: Prisma.CategoryWhereInput = {
  isActive: true,
  OR: [{ parentId: null }, { parent: { is: { isActive: true } } }],
};

/** Même règle pour les requêtes SQL : `alias` est l'alias (constant) de la table `categories`. */
export function visibleCategorySql(alias: 'c' | 'sc'): Prisma.Sql {
  const c = Prisma.raw(alias);
  return Prisma.sql`(${c}.is_active = true AND (${c}.parent_id IS NULL OR EXISTS (
    SELECT 1 FROM categories visible_parent WHERE visible_parent.id = ${c}.parent_id AND visible_parent.is_active = true)))`;
}

/** Réservation refusée : le service est rangé dans une catégorie retirée du site. */
export const SERVICE_CATEGORY_INACTIVE = {
  error: 'Ce service n’est plus proposé : sa catégorie a été retirée du site. Choisissez un autre service.',
  code: 'SERVICE_CATEGORY_INACTIVE',
} as const;

/** Création ou modification d'un service dans une catégorie retirée ou inconnue. */
export const CATEGORY_UNAVAILABLE = {
  error: 'Catégorie introuvable ou inactive',
  code: 'CATEGORY_UNAVAILABLE',
} as const;
