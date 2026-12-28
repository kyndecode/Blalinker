/**
 * Catégories créées au démarrage, UNIQUEMENT si la table est vide (nouvelle base).
 * Une base qui a déjà des catégories (production comprise) n'est jamais modifiée : les
 * corrections passent par l'administration.
 * - Slugs identiques au seed (`prisma/seed.ts`).
 * - `iconUrl` = clé d'icône reconnue par le site (`frontend-web/src/components/common/CategoryIcon.tsx`),
 *   affichée en dessin vectoriel, jamais en texte.
 */
import type { PrismaClient } from '@prisma/client';

export const DEFAULT_CATEGORIES = [
  { name: 'Bâtiment & Travaux', slug: 'batiment', sortOrder: 1, iconUrl: 'building' },
  { name: 'Transport & Déplacement', slug: 'transport', sortOrder: 2, iconUrl: 'transport' },
  { name: 'Beauté & Bien-être', slug: 'beaute', sortOrder: 3, iconUrl: 'beauty' },
  { name: 'Éducation & Formation', slug: 'education', sortOrder: 4, iconUrl: 'education' },
  { name: 'Nettoyage & Services', slug: 'nettoyage-menage', sortOrder: 5, iconUrl: 'cleaning' },
  { name: 'Informatique & Digital', slug: 'numerique', sortOrder: 6, iconUrl: 'digital' },
  { name: 'Réparation & Maintenance', slug: 'reparation', sortOrder: 7, iconUrl: 'repair' },
  { name: 'Recrutement & Emploi', slug: 'emploi', sortOrder: 8, iconUrl: 'jobs' },
] as const;

/** Crée les catégories par défaut sur une base vide ; renvoie le nombre de lignes créées. */
export async function ensureDefaultCategories(prisma: Pick<PrismaClient, 'category'>): Promise<number> {
  const existing = await prisma.category.count();
  if (existing > 0) return 0;
  const { count } = await prisma.category.createMany({
    data: DEFAULT_CATEGORIES.map((c) => ({ ...c, isActive: true })),
    skipDuplicates: true,
  });
  return count;
}
