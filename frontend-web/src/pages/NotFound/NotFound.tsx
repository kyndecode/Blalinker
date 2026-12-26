import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import { usePageMeta } from '../../components/layout/MetaManager';

/** Adresse inconnue : page traduite, titre propre et noindex (la réécriture SPA répond 200). */
export default function NotFound() {
  const { t } = useTranslation();
  usePageMeta({ title: t('meta.page.not_found'), noindex: true });

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4">
      <p className="text-6xl font-extrabold text-green-700 dark:text-green-400" aria-hidden="true">404</p>
      <h1 className="mt-4 text-2xl font-bold text-gray-900 dark:text-gray-100">
        {t('notFound.title')}
      </h1>
      <p className="mt-2 max-w-md text-sm text-gray-600 dark:text-gray-400">
        {t('notFound.description')}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          to="/"
          className="inline-flex min-h-11 items-center rounded-lg bg-green-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-green-800"
        >
          {t('notFound.backHome')}
        </Link>
        <Link
          to="/search"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-100 dark:hover:bg-gray-800"
        >
          <Search aria-hidden="true" className="h-4 w-4" />
          {t('notFound.search')}
        </Link>
      </div>
    </div>
  );
}
