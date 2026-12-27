/**
 * Recherche en anglais (C-D13, 2026-12-27) : les catégories sont enregistrées en français, le
 * site anglais propose pourtant « plumber », « hair salon »… Cette table relie les libellés
 * anglais du site (`frontend-web/src/i18n/en.json`, `home.categories` et `categories_sub`) et
 * les mots courants aux identifiants URL (slugs) des catégories par défaut.
 * Une catégorie principale inclut ses sous-catégories (filtre sur la catégorie parente).
 * Termes en minuscules, sans accents (même normalisation que la recherche).
 */
export const ENGLISH_CATEGORY_TERMS: Record<string, readonly string[]> = {
  // Construction
  batiment: ['construction', 'building', 'renovation', 'builder', 'contractor'],
  maconnerie: ['masonry', 'mason', 'bricklayer', 'bricklaying'],
  electricite: ['electrical work', 'electrician', 'electrical', 'electricity', 'wiring'],
  plomberie: ['plumbing', 'plumber', 'leak repair', 'pipe repair'],
  peinture: ['painting', 'painter', 'house painter', 'decorator'],
  menuiserie: ['carpentry', 'carpenter', 'joiner', 'joinery', 'woodwork'],
  climatisation: ['air conditioning', 'air conditioner', 'hvac', 'ac repair'],
  carrelage: ['tiling', 'tiler', 'tiles'],
  // Transport
  transport: ['transport', 'transportation'],
  'chauffeur-prive': ['private driver', 'driver', 'chauffeur'],
  taxi: ['taxi', 'cab'],
  livraison: ['delivery', 'courier', 'parcel delivery'],
  demenagement: ['moving', 'movers', 'mover', 'removal', 'removals', 'relocation', 'house moving'],
  'location-vehicule': ['vehicle rental', 'car rental', 'car hire', 'rental car'],
  // Beauty
  beaute: ['beauty', 'wellness', 'wellbeing', 'well-being'],
  coiffeur: ['hairdresser', 'hairdressing', 'hair salon', 'hairstylist', 'hair stylist', 'barber', 'haircut', 'braids', 'braiding'],
  'coiffeur-domicile': ['home hairdresser', 'mobile hairdresser', 'home haircut'],
  esthetique: ['beauty care', 'beautician', 'esthetician', 'aesthetician', 'manicure', 'pedicure', 'nails'],
  massage: ['massage', 'masseur', 'masseuse', 'massage therapist'],
  maquillage: ['make-up', 'makeup', 'make up', 'makeup artist'],
  // Education
  education: ['education', 'teaching', 'training'],
  'cours-domicile': ['home tutoring', 'tutor', 'tutoring', 'private lessons', 'home lessons', 'teacher'],
  'soutien-scolaire': ['school support', 'homework help', 'tutoring'],
  'formation-pro': ['professional training', 'vocational training', 'training course'],
  coaching: ['coaching', 'coach', 'life coach'],
  langues: ['foreign languages', 'languages', 'language lessons', 'english lessons', 'french lessons'],
  // Cleaning
  'nettoyage-menage': ['cleaning', 'cleaning services'],
  'menage-domicile': ['home cleaning', 'house cleaning', 'housekeeping', 'housekeeper', 'maid', 'cleaner'],
  nettoyage: ['cleaning', 'cleaner', 'cleaning services'],
  'nettoyage-bureaux': ['office cleaning', 'commercial cleaning'],
  pressing: ['dry cleaning', 'dry cleaner', 'laundry', 'ironing'],
  jardinage: ['gardening', 'gardener', 'garden'],
  'espaces-verts': ['landscaping', 'landscaper', 'lawn care', 'lawn mowing'],
  // Tech
  numerique: ['tech', 'it', 'digital', 'computer', 'it services'],
  'dev-web': ['web development', 'web developer', 'website', 'developer', 'web design', 'web designer'],
  'reparation-pc': ['computer repair', 'pc repair', 'laptop repair'],
  'installation-reseau': ['network installation', 'networking', 'wifi installation', 'network'],
  'community-manager': ['social media management', 'social media manager', 'community manager', 'social media'],
  informatique: ['it services', 'it support', 'computer services'],
  // Repair
  reparation: ['repair', 'repairs', 'maintenance', 'handyman'],
  mecanicien: ['mechanic', 'car mechanic', 'car repair', 'auto repair', 'garage'],
  'reparation-electromenager': ['appliance repair', 'fridge repair', 'washing machine repair'],
  'reparation-telephone': ['phone repair', 'smartphone repair', 'mobile phone repair', 'screen repair'],
  'maintenance-info': ['it maintenance', 'computer maintenance'],
  securite: ['security and alarms', 'security', 'alarm', 'alarms', 'cctv', 'security guard'],
  // Jobs
  emploi: ['jobs', 'job', 'employment', 'recruitment', 'hiring'],
  'recherche-emploi': ['job search', 'job seeker', 'job hunting', 'find a job'],
  'publication-offres': ['job postings', 'job posting', 'job offers', 'post a job'],
  freelance: ['freelance', 'freelancer', 'freelancing'],
  'assistance-rh': ['hr support', 'hr', 'human resources', 'payroll'],
};

/** Distance d'édition (fautes de frappe : « plumer », « hairdreser », « electricien »). */
function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Minuscules, sans accents ni ponctuation (« Make-up » -> « make up »). */
const clean = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();

function matches(query: string, term: string): boolean {
  const t = clean(term);
  if (!t || !query) return false;
  if (query === t) return true;
  // La saisie contient le terme entier (« plumber abidjan », « hair salon near me »).
  if (t.length >= 4 && ` ${query} `.includes(` ${t} `)) return true;
  // Début de saisie : « plumb » -> « plumber », « hair » -> « hairdresser ».
  if (query.length >= 4 && !query.includes(' ') && t.split(' ')[0].startsWith(query)) return true;
  // Faute de frappe sur un mot seul.
  if (!query.includes(' ') && !t.includes(' ') && query.length >= 5) {
    return editDistance(query, t) <= (query.length >= 8 ? 2 : 1);
  }
  return false;
}

/** Identifiants URL des catégories correspondant à une saisie en anglais (liste vide sinon). */
export function englishCategorySlugs(text: string): string[] {
  const query = clean(text);
  if (query.length < 2) return [];
  return Object.entries(ENGLISH_CATEGORY_TERMS)
    .filter(([, terms]) => terms.some((term) => matches(query, term)))
    .map(([slug]) => slug);
}
