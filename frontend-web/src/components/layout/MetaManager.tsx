import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BRAND_NAME, SITE_URL } from '../../config/site';

/**
 * Balises de tête synchronisées avec la page ET la langue affichée (SEO-01, SEO-02, UX-02) :
 * <title>, <html lang>, description, robots, Open Graph (titre, description, url, og:locale),
 * Twitter et canonique propre à chaque page (l'adresse sans paramètre de recherche).
 *
 * Limite assumée (SEO-03) : une seule adresse sert les deux langues (la langue dépend du choix
 * enregistré ou du navigateur). Aucune balise hreflang n'est donc posée : elle exige une
 * adresse distincte par langue. Les robots sans JavaScript lisent le HTML statique, en français.
 */
type Lang = 'fr' | 'en';

// [motif, clé meta.page.*, indexable]
const PAGES: Array<[RegExp, string, boolean]> = [
  [/^\/$/, 'home', true], [/^\/search$/, 'search', true], [/^\/about$/, 'about', true],
  [/^\/help$/, 'help', true], [/^\/contact$/, 'contact', true], [/^\/legal-notice$/, 'legal_notice', true],
  [/^\/privacy$/, 'privacy', true], [/^\/terms$/, 'terms', true],
  [/^\/provider\/[^/]+$/, 'provider', true], [/^\/page\/[^/]+$/, 'content', true],
  [/^\/login$/, 'login', false], [/^\/register$/, 'register', false],
  [/^\/forgot-password$/, 'forgot_password', false], [/^\/reset-password$/, 'reset_password', false],
  [/^\/verify$/, 'verify', false], [/^\/dashboard$/, 'dashboard', false],
  [/^\/bookings$/, 'bookings', false], [/^\/bookings\/new$/, 'booking_new', false],
  [/^\/bookings\/[^/]+$/, 'booking_detail', false], [/^\/profile$/, 'profile', false],
  [/^\/notifications$/, 'notifications', false],
];

function upsert(selector: string, make: () => HTMLElement, set: (el: HTMLElement) => void) {
  let el = document.head.querySelector<HTMLElement>(selector);
  if (!el) { el = make(); document.head.appendChild(el); }
  set(el);
}

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  upsert(`meta[${attr}="${key}"]`, () => {
    const m = document.createElement('meta');
    m.setAttribute(attr, key);
    return m;
  }, (m) => m.setAttribute('content', content));
}

function setCanonical(href: string) {
  upsert('link[rel="canonical"]', () => {
    const l = document.createElement('link');
    l.rel = 'canonical';
    return l;
  }, (l) => l.setAttribute('href', href));
}

export function applyMeta(o: { title: string; description: string; lang: Lang; path: string; noindex: boolean }) {
  const url = SITE_URL + (o.path === '/' ? '/' : o.path.replace(/\/+$/, ''));
  document.title = o.title;
  document.documentElement.lang = o.lang;
  setMeta('name', 'description', o.description);
  setMeta('name', 'robots', o.noindex ? 'noindex, follow' : 'index, follow');
  setMeta('property', 'og:title', o.title);
  setMeta('property', 'og:description', o.description);
  setMeta('property', 'og:url', url);
  setMeta('property', 'og:locale', o.lang === 'en' ? 'en_GB' : 'fr_FR');
  setMeta('property', 'og:locale:alternate', o.lang === 'en' ? 'fr_FR' : 'en_GB');
  setMeta('name', 'twitter:title', o.title);
  setMeta('name', 'twitter:description', o.description);
  setCanonical(url);
}

export function useLang(): Lang {
  const { i18n } = useTranslation();
  return (i18n?.resolvedLanguage ?? i18n?.language ?? 'fr').startsWith('en') ? 'en' : 'fr';
}

export default function MetaManager() {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const lang = useLang();

  useEffect(() => {
    const match = PAGES.find(([re]) => re.test(pathname));
    const key = match?.[1] ?? 'not_found';
    const title = key === 'home'
      ? t('meta.home_title', { brand: BRAND_NAME })
      : t('meta.title_pattern', { page: t(`meta.page.${key}`), brand: BRAND_NAME });
    // Profil prestataire : description posée par la page (nom connu) ; ailleurs, propre à la page.
    const own = key === 'provider' ? '' : t(`meta.description.${key}`, { brand: BRAND_NAME, defaultValue: '' });
    const description = own || t('meta.default_description', { brand: BRAND_NAME });
    applyMeta({ title, description, lang, path: pathname, noindex: !match?.[2] });
  }, [pathname, lang, t]);

  return null;
}

/**
 * Pages dynamiques (profil prestataire, page de contenu, 404) : complète les valeurs génériques.
 * Effet exécuté après celui de MetaManager (placé avant <main>), y compris au changement de langue.
 */
export function usePageMeta(o: { title?: string; description?: string; noindex?: boolean }) {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const lang = useLang();

  useEffect(() => {
    if (!o.title && !o.noindex) return;
    const title = o.title ? t('meta.title_pattern', { page: o.title, brand: BRAND_NAME }) : document.title;
    const description = o.description ?? t('meta.default_description', { brand: BRAND_NAME });
    applyMeta({ title, description, lang, path: pathname, noindex: !!o.noindex });
  }, [o.title, o.description, o.noindex, lang, pathname, t]);
}
