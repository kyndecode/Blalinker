import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { fetchSiteStats, fetchTestimonials, type PublicStat } from '../../services/site';
import api from '../../services/api';
import { contentLocale, settingText, useSiteSettings } from '../../hooks/useSiteContent';
import { CalendarCheck, Hammer, RefreshCw, ShieldCheck, Star } from 'lucide-react';
import CategoryIcon from '../../components/common/CategoryIcon';
import { categoryLabel, subcategoryLabel } from '../../utils/categories';

/** Catégorie active publiée par l'administration (GET /categories). */
interface ApiCategory { id: string; name: string; slug: string; iconUrl: string | null; children?: Array<{ id: string; name: string; slug: string }> }
/**
 * Styles des cartes de catégories (cycle de 8 couleurs). Aucune liste de catégories intégrée :
 * seules les catégories réellement publiées (GET /categories) sont affichées, pour ne jamais
 * proposer un lien vers une catégorie inexistante.
 */
const CARD_STYLES = [
  { card: 'bg-orange-50 dark:bg-orange-950/40 border-orange-100 dark:border-orange-900', icon: 'text-orange-700 dark:text-orange-300' },
  { card: 'bg-blue-50 dark:bg-blue-950/40 border-blue-100 dark:border-blue-900', icon: 'text-blue-700 dark:text-blue-300' },
  { card: 'bg-pink-50 dark:bg-pink-950/40 border-pink-100 dark:border-pink-900', icon: 'text-pink-700 dark:text-pink-300' },
  { card: 'bg-violet-50 dark:bg-violet-950/40 border-violet-100 dark:border-violet-900', icon: 'text-violet-700 dark:text-violet-300' },
  { card: 'bg-teal-50 dark:bg-teal-950/40 border-teal-100 dark:border-teal-900', icon: 'text-teal-700 dark:text-teal-300' },
  { card: 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-100 dark:border-indigo-900', icon: 'text-indigo-700 dark:text-indigo-300' },
  { card: 'bg-amber-50 dark:bg-amber-950/40 border-amber-100 dark:border-amber-900', icon: 'text-amber-700 dark:text-amber-300' },
  { card: 'bg-green-50 dark:bg-green-950/40 border-green-100 dark:border-green-900', icon: 'text-green-700 dark:text-green-300' },
];

/** Colonnes de la bande d'indicateurs selon leur nombre (classes Tailwind statiques). */
const STATS_GRID: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3' };

/**
 * Garanties affichées sous la recherche, toutes vraies côté serveur :
 * - identité vérifiée : seuls les prestataires dont la pièce d'identité est validée sont visibles
 *   et réservables (DATA-04 : search, providers, services, bookings) ;
 * - réservation en ligne : POST /bookings depuis la fiche du prestataire ;
 * - avis après prestation : un avis n'est accepté que du client, une fois la mission terminée
 *   (reviews.controller, 409 BOOKING_NOT_FINISHED), puis modéré avant publication.
 */
const TRUST = [
  { labelKey: 'home.trust_identity', Icon: ShieldCheck },
  { labelKey: 'home.trust_booking', Icon: CalendarCheck },
  { labelKey: 'home.trust_reviews', Icon: Star },
];

const STEPS = [
  {
    n: '1',
    titleKey: 'home.step1_title',
    descKey: 'home.step1_desc',
    color: 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300',
  },
  {
    n: '2',
    titleKey: 'home.step2_title',
    descKey: 'home.step2_desc',
    color: 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300',
  },
  {
    n: '3',
    titleKey: 'home.step3_title',
    descKey: 'home.step3_desc',
    color: 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300',
  },
];


export default function Home() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  // Données réelles uniquement ; en cas d'absence ou d'erreur, la section est masquée.
  const locale = contentLocale(i18n?.language);
  const { data: settings } = useSiteSettings();
  // Catégories gérées depuis l'administration, et elles seules : pendant le chargement un
  // squelette de même taille (aucun saut de mise en page), en cas d'échec un bouton « Réessayer ».
  const {
    data: apiCategories = [], isPending: categoriesPending, isError: categoriesError,
    isFetching: categoriesFetching, refetch: refetchCategories,
  } = useQuery<ApiCategory[]>({
    queryKey: ['home-categories'],
    queryFn: () => api.get('/categories').then((r) => (Array.isArray(r.data) ? r.data : [])),
    staleTime: 5 * 60_000,
  });
  const heroTitle = settingText(settings, 'home.heroTitle', locale);
  const heroSubtitle = settingText(settings, 'home.heroSubtitle', locale);
  const homeCategories = apiCategories.slice(0, 8).map((c, i) => ({
    slug: c.slug,
    label: categoryLabel(t, c.slug, c.name),
    icon: c.iconUrl,
    style: CARD_STYLES[i % CARD_STYLES.length],
    subs: (c.children ?? []).slice(0, 3).map((child) => ({ slug: child.slug, label: subcategoryLabel(t, child.slug, child.name) })),
  }));
  const categoriesLoading = categoriesPending || (categoriesError && categoriesFetching);
  // Raccourcis : sous-catégories réellement publiées (aucun raccourci vers une catégorie absente,
  // ni requête figée dans une langue) ; masqués s'il n'y en a pas.
  const quickLinks = apiCategories.flatMap((c) => c.children ?? []).slice(0, 4);
  const { data: stats = [] } = useQuery({
    queryKey: ['site-stats'],
    queryFn: fetchSiteStats,
    staleTime: 5 * 60_000,
  });
  const { data: testimonials = [] } = useQuery({
    queryKey: ['site-testimonials'],
    queryFn: fetchTestimonials,
    staleTime: 5 * 60_000,
  });

  const formatStat = (stat: PublicStat) => {
    const locale = i18n.language === 'en' ? 'en-US' : 'fr-FR';
    if (stat.key === 'average_rating') {
      return {
        value: `${stat.value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}/5`,
        label: t('home.stats_average_rating', { count: stat.count }),
      };
    }
    return {
      value: stat.value.toLocaleString(locale),
      label: t(stat.key === 'verified_providers' ? 'home.stats_verified_providers' : 'home.stats_completed_missions'),
    };
  };

  const handleSearch = (event: FormEvent) => {
    event.preventDefault();
    navigate(`/search?q=${encodeURIComponent(query.trim())}`);
  };

  return (
    <div className="bg-white dark:bg-gray-950">
      <section className="relative overflow-hidden bg-gradient-to-br from-green-800 via-green-700 to-green-900">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-32 -right-32 h-[500px] w-[500px] rounded-full bg-white/[0.04]" />
          <div className="absolute -bottom-20 -left-20 h-80 w-80 rounded-full bg-orange-400/[0.08]" />
        </div>

        {/* Haut de page compact : le début des catégories reste visible sans défiler (1440 x 900). */}
        <div className="relative mx-auto max-w-4xl px-4 py-8 sm:py-10 lg:py-12 text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/30 px-4 py-1.5 text-xs font-medium text-white" data-testid="home-countries">
            <span aria-hidden="true" className="h-1.5 w-1.5 motion-safe:animate-pulse rounded-full bg-orange-400" />
            {t('home.available_in')}
          </div>

          <h1 className="mb-3 text-4xl font-extrabold leading-[1.1] tracking-tight text-white sm:text-5xl lg:text-6xl">
            {heroTitle ?? (
              <>
                {t('app.tagline')}
                <br />
                <span className="text-orange-300">{t('app.tagline2')}</span>
              </>
            )}
          </h1>

          <p className="mx-auto mb-6 max-w-3xl text-balance text-base text-green-100 sm:text-lg">
            {heroSubtitle ?? t('home.hero_subtitle')}
          </p>

          <form
            onSubmit={handleSearch}
            className="mx-auto flex max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl shadow-black/20 dark:bg-gray-800"
            role="search"
          >
            <div className="relative flex-1">
              <svg aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('home.search_placeholder')}
                className="w-full bg-transparent py-4 pl-12 pr-4 text-base text-gray-900 placeholder-gray-400 focus:outline-none dark:text-white"
                aria-label={t('home.search_aria')}
              />
            </div>
            <button
              type="submit"
              className="m-1.5 rounded-xl bg-orange-700 px-7 py-3 text-sm font-bold text-white transition-colors hover:bg-orange-800 active:bg-orange-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
            >
              {t('home.search_btn')}
            </button>
          </form>

          {quickLinks.length > 0 && (
            <nav aria-label={t('home.quick_aria')} className="mt-3 flex flex-wrap justify-center gap-2">
              {quickLinks.map((sub) => (
                <Link
                  key={sub.id}
                  to={`/search?category=${encodeURIComponent(sub.slug)}`}
                  className="tap rounded-full border border-white/30 px-3 py-1 text-xs text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  {subcategoryLabel(t, sub.slug, sub.name)}
                </Link>
              ))}
            </nav>
          )}

          {/* Texte blanc plein (UX-09) : 4,9:1 au minimum mesuré sur le dégradé, de 360 à 1440 px. */}
          <ul
            aria-label={t('home.trust_aria')}
            data-testid="home-trust"
            className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-xs font-medium text-white sm:text-sm"
          >
            {TRUST.map(({ labelKey, Icon }) => (
              <li key={labelKey} className="inline-flex items-center gap-1.5">
                <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-orange-300" strokeWidth={2} />
                {t(labelKey)}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {stats.length > 0 && (
        <section
          aria-label={t('home.stats_aria')}
          data-testid="home-stats"
          className="border-b border-gray-100 bg-white dark:border-gray-800 dark:bg-gray-900"
        >
          <div className={`mx-auto grid max-w-4xl ${STATS_GRID[stats.length] ?? 'grid-cols-3'} divide-x divide-gray-100 dark:divide-gray-800`}>
            {stats.map((stat) => {
              const shown = formatStat(stat);
              return (
                <div key={stat.key} className="px-4 py-5 text-center sm:py-6">
                  <p className="text-3xl font-extrabold text-green-700 dark:text-green-400 sm:text-4xl">{shown.value}</p>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 sm:text-sm">{shown.label}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="px-4 pt-10 pb-16 sm:pt-12 sm:pb-20">
        <div className="mx-auto max-w-5xl">
          <div className="mb-8 text-center">
            <h2 className="text-2xl font-extrabold text-gray-900 dark:text-white sm:text-3xl">
              {t('home.categories_title')}
            </h2>
            <p className="mt-2 text-gray-500 dark:text-gray-400">{t('home.categories_sub')}</p>
          </div>

          {categoriesLoading ? (
            <div
              className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4"
              data-testid="home-categories-loading"
              aria-busy="true"
              aria-label={t('home.categories_loading')}
            >
              {Array.from({ length: 8 }).map((_, index) => (
                <div key={index} className="min-h-28 animate-pulse rounded-2xl border border-gray-100 bg-gray-100 dark:border-gray-800 dark:bg-gray-800" />
              ))}
            </div>
          ) : categoriesError ? (
            <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-gray-200 bg-gray-50 p-6 text-center dark:border-gray-800 dark:bg-gray-900" role="status">
              <p className="text-sm text-gray-700 dark:text-gray-300">{t('home.categories_error')}</p>
              <button
                type="button"
                onClick={() => { void refetchCategories(); }}
                className="inline-flex items-center gap-2 rounded-xl bg-green-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-green-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500"
              >
                <RefreshCw aria-hidden="true" className="h-4 w-4" />
                {t('home.categories_retry')}
              </button>
            </div>
          ) : homeCategories.length === 0 ? (
            <p className="text-center text-sm text-gray-600 dark:text-gray-400">{t('home.categories_empty')}</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
              {homeCategories.map((category) => (
                // Toute la carte mène à la catégorie (lien étendu par ::after) ; chaque sous-catégorie
                // est son propre lien, au-dessus (C-D6). Aucun lien imbriqué dans un autre.
                <li
                  key={category.slug}
                  className={`group relative flex min-h-28 flex-col items-start gap-2 rounded-2xl border p-4 sm:p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${category.style.card}`}
                >
                  <Link
                    to={`/search?category=${encodeURIComponent(category.slug)}`}
                    className="flex flex-col items-start gap-2 focus-visible:outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-green-500"
                  >
                    <span className={`transition-transform duration-200 group-hover:scale-110 ${category.style.icon}`}>
                      <CategoryIcon value={category.icon} slug={category.slug} />
                    </span>
                    <span className="text-sm font-bold text-gray-900 dark:text-white">{category.label}</span>
                  </Link>
                  {category.subs.length > 0 && (
                    <div className="hidden sm:flex flex-wrap gap-1 mt-0.5">
                      {category.subs.map((sub) => (
                        <Link
                          key={sub.slug}
                          to={`/search?category=${encodeURIComponent(sub.slug)}`}
                          className="relative z-10 text-xs text-gray-600 dark:text-gray-400 bg-white/60 dark:bg-black/20 rounded-full px-2 py-1 hover:underline hover:text-gray-900 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500"
                        >
                          {sub.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="bg-gray-50 px-4 py-16 dark:bg-gray-900 sm:py-20">
        <div className="mx-auto max-w-4xl">
          <div className="mb-12 text-center">
            <h2 className="text-2xl font-extrabold text-gray-900 dark:text-white sm:text-3xl">
              {t('home.how_title')}
            </h2>
            <p className="mt-2 text-gray-500 dark:text-gray-400">{t('home.how_sub')}</p>
          </div>

          <div className="grid gap-6 sm:grid-cols-3">
            {STEPS.map((step, index) => (
              <div key={step.n} className="relative rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-950">
                {index < STEPS.length - 1 && (
                  <div className="absolute -right-3 top-1/2 z-10 hidden -translate-y-1/2 sm:block">
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-gray-200 dark:bg-gray-700">
                      <svg className="h-3 w-3 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                      </svg>
                    </div>
                  </div>
                )}
                <div className={`mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl text-base font-extrabold ${step.color}`}>
                  {step.n}
                </div>
                <h3 className="mb-2 font-bold text-gray-900 dark:text-white">{t(step.titleKey)}</h3>
                <p className="text-sm leading-relaxed text-gray-500 dark:text-gray-400">{t(step.descKey)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="px-4 py-16 sm:py-20">
        <div className="mx-auto max-w-3xl overflow-hidden rounded-3xl bg-gradient-to-br from-green-700 to-green-900 shadow-xl">
          <div className="px-8 py-12 text-center sm:px-12">
            <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 text-white">
              <Hammer aria-hidden="true" className="h-8 w-8" strokeWidth={1.75} />
            </div>
            <h2 className="mb-3 text-2xl font-extrabold text-white sm:text-3xl">{t('home.cta_title')}</h2>
            <p className="mx-auto mb-8 max-w-md text-base text-green-100">{t('home.cta_desc')}</p>
            <Link
              to="/register?role=provider"
              className="inline-flex items-center gap-2 rounded-xl bg-orange-700 px-8 py-3.5 text-sm font-bold text-white shadow-lg transition-colors hover:bg-orange-800 active:bg-orange-900"
            >
              {t('home.cta_btn')}
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" />
              </svg>
            </Link>
          </div>
        </div>
      </section>

      {testimonials.length > 0 && (
        <section data-testid="home-testimonials" className="bg-gray-50 px-4 py-16 dark:bg-gray-900 sm:py-20">
          <div className="mx-auto max-w-5xl">
            <div className="mb-10 text-center">
              <h2 className="text-2xl font-extrabold text-gray-900 dark:text-white sm:text-3xl">
                {t('home.testimonials_title')}
              </h2>
            </div>

            <div className="grid gap-5 sm:grid-cols-3">
              {testimonials.map((item) => (
                <figure
                  key={item.id}
                  className="flex flex-col rounded-2xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-950"
                >
                  <div className="mb-3 flex gap-0.5" role="img" aria-label={`${item.rating}/5`}>
                    {Array.from({ length: Math.max(0, Math.min(5, item.rating)) }).map((_, index) => (
                      <svg key={index} aria-hidden="true" className="h-4 w-4 text-yellow-400" fill="currentColor" viewBox="0 0 20 20">
                        <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                      </svg>
                    ))}
                  </div>

                  <blockquote className="mb-5 flex-1 text-sm leading-relaxed text-gray-600 dark:text-gray-400">
                    « {item.comment} »
                  </blockquote>

                  <figcaption className="flex items-center gap-3">
                    <div aria-hidden="true" className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-green-500 to-green-700 text-sm font-bold text-white">
                      {item.authorName.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">{item.authorName}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {item.city ? t('home.testimonials.client_in', { city: item.city }) : t('home.testimonials.client')}
                      </p>
                    </div>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
