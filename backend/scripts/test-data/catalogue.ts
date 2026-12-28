/**
 * Catalogue RÉEL des catégories, identique à `prisma/seed.ts` (8 parents, 42 sous-catégories).
 * Un test vérifie que les slugs restent identiques à ceux de `prisma/seed.ts`.
 *
 * Le jeu de test réutilise les catégories déjà présentes (jamais modifiées). Une catégorie
 * absente de la base est créée avec son vrai nom et son vrai slug, et une description marquée
 * `[TEST QA]` : le nettoyage la retire ensuite (sauf si une vraie donnée l'utilise).
 */

export interface CatalogueParent { name: string; slug: string; iconUrl: string; sortOrder: number }
export interface CatalogueChild { name: string; slug: string; sortOrder: number; parentSlug: string }

export const CATALOGUE_PARENTS: readonly CatalogueParent[] = [
  { name: 'Bâtiment & Travaux', slug: 'batiment', iconUrl: '🏗️', sortOrder: 1 },
  { name: 'Transport & Déplacement', slug: 'transport', iconUrl: '🚗', sortOrder: 2 },
  { name: 'Beauté & Bien-être', slug: 'beaute', iconUrl: '💇', sortOrder: 3 },
  { name: 'Éducation & Formation', slug: 'education', iconUrl: '🎓', sortOrder: 4 },
  { name: 'Nettoyage & Services', slug: 'nettoyage-menage', iconUrl: '🧹', sortOrder: 5 },
  { name: 'Informatique & Digital', slug: 'numerique', iconUrl: '💻', sortOrder: 6 },
  { name: 'Réparation & Maintenance', slug: 'reparation', iconUrl: '🔧', sortOrder: 7 },
  { name: 'Recrutement & Emploi', slug: 'emploi', iconUrl: '💼', sortOrder: 8 },
];

const CHILDREN: Record<string, Array<[name: string, slug: string]>> = {
  batiment: [
    ['Maçonnerie', 'maconnerie'], ['Électricité', 'electricite'], ['Plomberie', 'plomberie'], ['Peinture', 'peinture'],
    ['Menuiserie', 'menuiserie'], ['Climatisation', 'climatisation'], ['Carrelage', 'carrelage'],
  ],
  transport: [
    ['Chauffeur privé', 'chauffeur-prive'], ['Taxi', 'taxi'], ['Livraison', 'livraison'], ['Déménagement', 'demenagement'],
    ['Location de véhicule', 'location-vehicule'],
  ],
  beaute: [
    ['Coiffeur', 'coiffeur'], ['Coiffeur à domicile', 'coiffeur-domicile'], ['Esthétique', 'esthetique'], ['Massage', 'massage'],
    ['Maquillage', 'maquillage'],
  ],
  education: [
    ['Cours à domicile', 'cours-domicile'], ['Soutien scolaire', 'soutien-scolaire'], ['Formation pro', 'formation-pro'],
    ['Coaching', 'coaching'], ['Langues étrangères', 'langues'],
  ],
  'nettoyage-menage': [
    ['Ménage à domicile', 'menage-domicile'], ['Nettoyage', 'nettoyage'], ['Nettoyage de bureaux', 'nettoyage-bureaux'],
    ['Pressing', 'pressing'], ['Jardinage', 'jardinage'], ['Espaces verts', 'espaces-verts'],
  ],
  numerique: [
    ['Développement web', 'dev-web'], ['Réparation PC', 'reparation-pc'], ['Installation réseau', 'installation-reseau'],
    ['Community manager', 'community-manager'], ['Informatique', 'informatique'],
  ],
  reparation: [
    ['Mécanicien', 'mecanicien'], ['Réparation électroménager', 'reparation-electromenager'],
    ['Réparation téléphone', 'reparation-telephone'], ['Maintenance informatique', 'maintenance-info'], ['Sécurité / Alarme', 'securite'],
  ],
  emploi: [
    ["Recherche d'emploi", 'recherche-emploi'], ["Publication d'offres", 'publication-offres'], ['Freelance', 'freelance'],
    ['Assistance RH', 'assistance-rh'],
  ],
};

export const CATALOGUE_CHILDREN: readonly CatalogueChild[] = Object.entries(CHILDREN).flatMap(([parentSlug, list]) =>
  list.map(([name, slug], i) => ({ name, slug, sortOrder: i + 1, parentSlug })));

export const CATALOGUE_SLUGS: readonly string[] = [
  ...CATALOGUE_PARENTS.map((p) => p.slug),
  ...CATALOGUE_CHILDREN.map((c) => c.slug),
];
