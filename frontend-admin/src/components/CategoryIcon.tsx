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

/** Vrai si la valeur est une image (adresse https), affichée telle quelle. */
export function isCategoryImage(value: string | null | undefined): value is string {
  return Boolean(value && /^https:\/\//.test(value));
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
  if (isCategoryImage(value)) {
    return <img src={value} alt="" className={`${className} rounded-lg object-cover`} loading="lazy" />;
  }
  const Icon = resolveCategoryIcon(value, slug);
  return <Icon aria-hidden="true" focusable="false" strokeWidth={1.75} className={className} />;
}
