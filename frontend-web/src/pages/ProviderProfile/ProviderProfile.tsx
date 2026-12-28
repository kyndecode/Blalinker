import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../../store/authStore';
import { ReportDialog } from '../../components/report/ReportDialog';
import SimilarProviders from '../../components/provider/SimilarProviders';
import { AlertTriangle, MapPin, Star, CheckCircle, MessageSquare, Calendar } from 'lucide-react';
import api from '../../services/api';
import { formatLocale } from '../../utils/locale';
import { usePageMeta } from '../../components/layout/MetaManager';
import { BRAND_NAME } from '../../config/site';
import { categoryLabel } from '../../utils/categories';

type ProviderCategory = {
  id?: string | number;
  name?: string;
  slug?: string;
  category?: { name?: string; slug?: string };
};

/** Avis publié (GET /providers/:id/reviews) : nom abrégé de l'auteur, jamais son identifiant. */
type ProviderReview = {
  id: string;
  rating: number;
  comment: string | null;
  response: string | null;
  createdAt: string;
  reviewerName: string;
};

type ProviderData = {
  profile?: {
    firstName?: string;
    lastName?: string;
    avatarUrl?: string;
    bio?: string;
    city?: string;
  };
  firstName?: string;
  lastName?: string;
  avatarUrl?: string;
  bio?: string;
  city?: string;
  rating?: number;
  reviewCount?: number;
  _count?: {
    reviews?: number;
  };
  categories?: ProviderCategory[];
  services?: ProviderCategory[];
  isVerified?: boolean;
  /** Contrat D1 (C-D9) : absents sur une API plus ancienne (alors : réservable). */
  isAvailable?: boolean;
  bookable?: boolean;
};

function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`bg-gray-200 dark:bg-gray-700 rounded animate-pulse ${className}`} />;
}

export default function ProviderProfile() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();

  const { data, isLoading, isError } = useQuery<ProviderData | { data: ProviderData }>({
    queryKey: ['provider', id],
    queryFn: () => api.get(`/providers/${id}`).then((r) => r.data),
    enabled: !!id,
  });

  const provider = (data && 'data' in data ? data.data : data) ?? null;
  const profile = provider?.profile ?? provider;
  const firstName = profile?.firstName ?? '';
  const lastName = profile?.lastName ?? '';
  const initials = `${firstName[0] ?? ''}${lastName[0] ?? ''}`.toUpperCase() || '?';
  const rating = provider?.rating ?? 0;
  const reviewCount = provider?.reviewCount ?? provider?._count?.reviews ?? 0;
  const bio = profile?.bio ?? provider?.bio ?? '';
  const city = profile?.city ?? provider?.city ?? '';
  const categories: ProviderCategory[] = provider?.categories ?? provider?.services ?? [];
  // Prestataire indisponible ou sans service réservable : « Réserver » désactivé ET expliqué
  // (avant : le refus n'arrivait qu'après l'envoi du formulaire complet).
  const notBookable = provider?.bookable === false;
  const bookingNotice = notBookable
    ? t(provider?.isAvailable === false ? 'provider_page.unavailable_notice' : 'provider_page.not_bookable_notice')
    : '';
  // Une étiquette par catégorie (deux services de plomberie : « Plomberie » une seule fois),
  // dans la langue du site (le nom en base est en français).
  const categoryTags = Array.from(new Map(categories.flatMap((cat) => {
    const name = cat.category?.name ?? cat.name;
    const slug = cat.category?.slug ?? cat.slug;
    if (!name) return [];
    return [[slug ?? name, slug ? categoryLabel(t, slug, name) : name] as const];
  })));
  const reviewsQuery = useQuery<{ data: ProviderReview[]; meta: { total: number } }>({
    queryKey: ['provider-reviews', id],
    queryFn: () => api.get(`/providers/${id}/reviews`, { params: { limit: 10 } }).then((r) => r.data),
    enabled: !!id,
  });
  const reviews: ProviderReview[] = reviewsQuery.data?.data ?? [];
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [reportOpen, setReportOpen] = useState(false);
  const metaName = `${firstName} ${lastName}`.trim();
  usePageMeta({
    title: metaName ? t('meta.page.provider_named', { name: metaName }) : undefined,
    description: metaName ? t('meta.description.provider', { name: metaName, brand: BRAND_NAME }) : undefined,
    noindex: !isLoading && (isError || !provider),
  });

  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm flex gap-5">
          <SkeletonBlock className="w-24 h-24 rounded-2xl shrink-0" />
          <div className="flex-1 space-y-3 pt-1">
            <SkeletonBlock className="h-6 w-48" />
            <SkeletonBlock className="h-4 w-32" />
            <SkeletonBlock className="h-4 w-full" />
            <SkeletonBlock className="h-4 w-3/4" />
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm space-y-3">
          <SkeletonBlock className="h-5 w-32" />
          <div className="flex gap-2 flex-wrap">
            {Array.from({ length: 4 }).map((_, i) => (
              <SkeletonBlock key={i} className="h-7 w-20 rounded-full" />
            ))}
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm space-y-4">
          <SkeletonBlock className="h-5 w-24" />
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <SkeletonBlock className="h-4 w-40" />
              <SkeletonBlock className="h-3 w-full" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isError || !provider) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <p className="text-gray-500 dark:text-gray-400 text-lg">{t('provider_page.not_found')}</p>
        <button
          onClick={() => navigate(-1)}
          className="mt-4 text-green-700 dark:text-green-400 hover:underline text-sm font-medium"
        >
          <span aria-hidden="true">← </span>{t('provider_page.back')}
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-5">
      {/* Header card */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex flex-col sm:flex-row gap-5">
          {/* Avatar */}
          <div className="shrink-0">
            {profile?.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={`${firstName} ${lastName}`}
                className="w-24 h-24 rounded-2xl object-cover"
              />
            ) : (
              <div className="w-24 h-24 rounded-2xl bg-green-100 dark:bg-green-900/30 flex items-center justify-center text-2xl font-bold text-green-700 dark:text-green-400">
                {initials}
              </div>
            )}
          </div>

          {/* Info */}
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <h1 className="text-xl font-bold text-gray-900 dark:text-white">
                {firstName} {lastName}
              </h1>
              {provider?.isVerified && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-900/30 px-2 py-0.5 rounded-full">
                  <CheckCircle className="w-3 h-3" />
                  {t('provider_page.verified')}
                </span>
              )}
            </div>

            {/* Rating */}
            {reviewCount > 0 && (
              <div className="flex items-center gap-1.5 mb-2">
                <div className="flex">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      className={`w-4 h-4 ${
                        i < Math.round(rating)
                          ? 'text-yellow-400 fill-yellow-400'
                          : 'text-gray-300 dark:text-gray-600'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  {Number(rating).toFixed(1)}
                </span>
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  ({t('provider.reviews', { count: reviewCount })})
                </span>
              </div>
            )}

            {/* City */}
            {city && (
              <div className="flex items-center gap-1 text-sm text-gray-500 dark:text-gray-400 mb-3">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                {city}
              </div>
            )}

            {/* Bio */}
            {bio && (
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed line-clamp-3">
                {bio}
              </p>
            )}
          </div>
        </div>

        {/* Book button */}
        <div className="mt-5 pt-5 border-t border-gray-100 dark:border-gray-700 flex flex-col sm:flex-row gap-3">
          <button
            onClick={() => navigate(`/bookings/new?provider=${id}`)}
            disabled={notBookable}
            aria-describedby={notBookable ? 'provider-booking-notice' : undefined}
            className="flex-1 flex items-center justify-center gap-2 bg-green-700 hover:bg-green-800 active:bg-green-900 disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-green-700 text-white font-semibold py-2.5 px-5 rounded-xl transition-colors"
          >
            <Calendar className="w-4 h-4" aria-hidden="true" />
            {t('provider.book')}
          </button>
          <button
            onClick={() => navigate(`/contact?subject=support_booking&providerId=${id}`)}
            className="flex items-center justify-center gap-2 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 font-medium py-2.5 px-5 rounded-xl transition-colors"
          >
            <MessageSquare className="w-4 h-4" />
            {t('provider_page.message')}
          </button>
        </div>
        {notBookable && (
          <p id="provider-booking-notice" className="mt-3 flex items-start gap-2 rounded-xl border border-yellow-200 dark:border-yellow-800 bg-yellow-50 dark:bg-yellow-900/20 p-3 text-sm text-yellow-800 dark:text-yellow-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{bookingNotice}</span>
          </p>
        )}
      </div>

      {/* Categories / Services */}
      {categoryTags.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-gray-700">
          <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wide mb-3">
            {t('provider_page.services')}
          </h2>
          <div className="flex flex-wrap gap-2">
            {categoryTags.map(([key, label]) => (
              <span
                key={key}
                className="px-3 py-1 rounded-full text-sm font-medium bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border border-green-100 dark:border-green-800"
              >
                {label}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Reviews */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-gray-700">
        <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wide mb-4">
          {t('provider_page.reviews_title')} {reviewCount > 0 && <span className="font-normal normal-case text-gray-500 dark:text-gray-400">({reviewCount})</span>}
        </h2>

        {reviews.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">{t('provider_page.no_reviews')}</p>
        ) : (
          <div className="space-y-4">
            {reviews.map((rev) => (
              <div key={rev.id} className="pb-4 border-b border-gray-100 dark:border-gray-700 last:border-0 last:pb-0">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-sm font-medium text-gray-800 dark:text-gray-200">
                    {rev.reviewerName}
                  </span>
                  <div className="flex">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`w-3.5 h-3.5 ${
                          i < Math.round(Number(rev.rating ?? 0))
                            ? 'text-yellow-400 fill-yellow-400'
                            : 'text-gray-300 dark:text-gray-600'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                {rev.comment && (
                  <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                    {rev.comment}
                  </p>
                )}
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  {new Date(rev.createdAt).toLocaleDateString(formatLocale(i18n.language))}
                </p>
                {rev.response && (
                  <p className="mt-2 border-l-2 border-green-500 pl-3 text-sm text-gray-600 dark:text-gray-400">
                    <span className="font-medium">{t('provider_page.provider_reply')}</span> {rev.response}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {id && <SimilarProviders providerId={id} />}

      {isAuthenticated && user?.id !== id && id && (
        <div className="text-center">
          <button onClick={() => setReportOpen(true)} className="text-xs text-gray-500 dark:text-gray-400 hover:text-red-600 hover:underline">
            {t('provider_page.report')}
          </button>
          <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} reportedId={id} reportedName={`${firstName} ${lastName}`.trim() || t('provider_page.this_provider')} />
        </div>
      )}
    </div>
  );
}
