import {
  Briefcase, Car, GraduationCap, HardHat, Laptop, Scissors, SprayCan, Tag, Wrench, type LucideIcon,
} from 'lucide-react';

/**
 * Icône d'une catégorie : MÊME logique que le site public
 * (frontend-web/src/components/common/CategoryIcon.tsx), pour que l'administration montre
 * exactement l'icône vue par les visiteurs. Toujours un dessin vectoriel (lucide-react), jamais
 * le texte brut de `iconUrl` (clé « building », « transport »… créée par le serveur, ou émoji
 * du seed dont le rendu dépend du système).
 * Ordre : adresse https -> image ; clé d'icône connue ; slug connu ; émoji connu ; sinon Tag.
 */
export const BY_KEY: Record<string, LucideIcon> = {
  building: HardHat, transport: Car, beauty: Scissors, education: GraduationCap,
  cleaning: SprayCan, digital: Laptop, repair: Wrench, jobs: Briefcase,
};
export const BY_SLUG: Record<string, LucideIcon> = {
  batiment: HardHat, transport: Car, beaute: Scissors, education: GraduationCap,
  'nettoyage-menage': SprayCan, nettoyage: SprayCan, numerique: Laptop, reparation: Wrench, emploi: Briefcase,
};
// Émojis du seed (écrits en séquences d'échappement : aucun émoji dans le code source).
export const BY_EMOJI: Record<string, LucideIcon> = {
  '\u{1F3D7}': HardHat, '\u{1F697}': Car, '\u{1F487}': Scissors, '\u{1F393}': GraduationCap,
  '\u{1F9F9}': SprayCan, '\u{1F4BB}': Laptop, '\u{1F527}': Wrench, '\u{1F4BC}': Briefcase,
};

/** Icônes proposées dans le formulaire de l'administration (valeurs = clés du site public). */
export const ICON_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'building', label: 'Bâtiment' }, { key: 'transport', label: 'Transport' },
  { key: 'beauty', label: 'Beauté' }, { key: 'education', label: 'Éducation' },
  { key: 'cleaning', label: 'Nettoyage' }, { key: 'digital', label: 'Numérique' },
  { key: 'repair', label: 'Réparation' }, { key: 'jobs', label: 'Emploi' },
];

/** Vrai si la valeur est une image (adresse https), affichée telle quelle. */
export function isCategoryImage(value: string | null | undefined): boolean {
  return Boolean(value && /^https:\/\//.test(value));
}

/**
 * Choix du formulaire pour une valeur enregistrée : '' (aucune), clé du site (émoji du seed
 * converti en sa clé), 'image' (adresse https) ou 'custom' (valeur inconnue, conservée telle quelle).
 */
export function iconChoiceOf(value: string | null | undefined): string {
  const v = (value ?? '').trim();
  if (!v) return '';
  if (isCategoryImage(v)) return 'image';
  const key = v.toLowerCase();
  if (BY_KEY[key]) return key;
  const icon = BY_EMOJI[v.replace(/\uFE0F/g, '')];
  const fromEmoji = icon ? Object.keys(BY_KEY).find((k) => BY_KEY[k] === icon) : undefined;
  return fromEmoji ?? 'custom';
}

export function resolveCategoryIcon(value: string | null | undefined, slug?: string): LucideIcon {
  const v = (value ?? '').trim();
  const key = v.toLowerCase();
  return BY_KEY[key] ?? (slug ? BY_SLUG[slug] : undefined) ?? BY_EMOJI[v.replace(/\uFE0F/g, '')] ?? Tag;
}

export default function CategoryIcon({ value, slug, className = 'h-8 w-8' }: {
  value?: string | null;
  slug?: string;
  className?: string;
}) {
  if (value && isCategoryImage(value)) {
    return <img src={value} alt="" className={`${className} rounded-lg object-cover`} loading="lazy" />;
  }
  const Icon = resolveCategoryIcon(value, slug);
  return <Icon aria-hidden="true" focusable="false" strokeWidth={1.75} className={className} />;
}
