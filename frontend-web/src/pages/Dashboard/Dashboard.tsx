import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '../../store/authStore';
import { SkeletonCard } from '../../components/common/Skeleton';
import api from '../../services/api';
import MyReviews from '../../components/reviews/MyReviews';
import ProviderVisibilitySteps from '../../components/provider/ProviderVisibilitySteps';
import { CalendarDays, ClipboardList, Compass, Inbox, Search, Settings, User } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatLocale } from '../../utils/locale';

interface Booking {
  id: string;
  status: string;
  scheduledAt: string;
  provider?: { firstName: string; lastName: string };
  client?:   { firstName: string; lastName: string };
  service?:  { name: string };
}

const STATUS_COLORS: Record<string, string> = {
  pending:     'badge-orange',
  accepted:    'badge-blue',
  in_progress: 'badge-blue',
  completed:   'badge-green',
  validated:   'badge-green',
  cancelled:   'badge-gray',
  rejected:    'badge-red',
  disputed:    'badge-red',
};

// Libellés traduits (clés), choisis à l'affichage selon la langue.
const QUICK_ACTIONS_CLIENT = [
  { to: '/search', icon: Search, labelKey: 'dashboard.find_provider', color: 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800' },
  { to: '/bookings', icon: ClipboardList, labelKey: 'nav.bookings', color: 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800' },
  { to: '/profile', icon: User, labelKey: 'nav.profile', color: 'bg-purple-50 dark:bg-purple-900/20 border-purple-200 dark:border-purple-800' },
];

const QUICK_ACTIONS_PROVIDER = [
  { to: '/bookings', icon: ClipboardList, labelKey: 'dashboard.my_jobs', color: 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800' },
  { to: '/profile', icon: Settings, labelKey: 'nav.profile', color: 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800' },
  { to: '/search', icon: Compass, labelKey: 'dashboard.explore_services', color: 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800' },
];

function greetingKey() {
  const h = new Date().getHours();
  if (h < 12) return 'dashboard.greeting_morning';
  if (h < 18) return 'dashboard.greeting_afternoon';
  return 'dashboard.greeting_evening';
}

export default function Dashboard() {
  const { t, i18n } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const isProvider = user?.role === 'provider';
  const quickActions = isProvider ? QUICK_ACTIONS_PROVIDER : QUICK_ACTIONS_CLIENT;

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading]   = useState(true);

  useEffect(() => {
    api.get('/bookings?limit=5')
      .then((r) => {
        const payload = r.data;
        const rows = Array.isArray(payload?.bookings)
          ? payload.bookings
          : Array.isArray(payload?.data)
            ? payload.data
            : Array.isArray(payload)
              ? payload
              : [];
        setBookings(rows);
      })
      .catch(() => setBookings([]))
      .finally(() => setLoading(false));
  }, []);

  // Prénom du compte (même requête que l'en-tête) ; sans prénom, la salutation seule (avant :
  // « Bonjour, Client » car la session ne contient ni nom ni e-mail).
  const { data: me } = useQuery({
    queryKey: ['session-me'],
    queryFn: () => api.get('/users/me').then((r) => r.data as { firstName?: string; isVerified?: boolean }),
    staleTime: 5 * 60_000,
  });
  const firstName = me?.firstName?.trim();

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      {/* Welcome */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          {t(greetingKey())}{firstName && <>, <span className="text-green-700 dark:text-green-400">{firstName}</span></>}
        </h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1">
          {isProvider ? t('dashboard.subtitle_provider') : t('dashboard.subtitle_client')}
        </p>
      </div>

      {isProvider && me && <ProviderVisibilitySteps verified={Boolean(me.isVerified)} />}

      {/* Quick actions */}
      <section aria-labelledby="quick-actions-title" className="mb-8">
        <h2 id="quick-actions-title" className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
          {t('dashboard.quick_actions')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {quickActions.map((a) => (
            <Link
              key={a.to}
              to={a.to}
              className={`flex sm:flex-col items-center sm:justify-center gap-3 sm:gap-2 p-4 sm:p-5 rounded-2xl border ${a.color} hover:scale-[1.02] transition-transform duration-150`}
            >
              <a.icon aria-hidden="true" className="h-7 w-7 text-gray-700 dark:text-gray-200" strokeWidth={1.75} />
              <span className="text-sm sm:text-xs font-semibold text-gray-700 dark:text-gray-200 sm:text-center">{t(a.labelKey)}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Recent bookings */}
      <section aria-labelledby="recent-title">
        <div className="flex items-center justify-between mb-3">
          <h2 id="recent-title" className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            {isProvider ? t('dashboard.recent_jobs') : t('dashboard.recent_bookings')}
          </h2>
          <Link to="/bookings" className="text-sm text-green-700 dark:text-green-400 hover:underline font-medium">
            {t('dashboard.see_all')}
          </Link>
        </div>

        {loading ? (
          <div className="flex flex-col gap-3">
            {[1, 2, 3].map((i) => <SkeletonCard key={i} />)}
          </div>
        ) : bookings.length === 0 ? (
          <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-8 text-center">
            {isProvider
              ? <Inbox aria-hidden="true" className="mx-auto h-10 w-10 text-gray-400" strokeWidth={1.5} />
              : <CalendarDays aria-hidden="true" className="mx-auto h-10 w-10 text-gray-400" strokeWidth={1.5} />}
            <p className="text-gray-500 dark:text-gray-400 mt-3 mb-4">
              {isProvider ? t('dashboard.no_jobs') : t('dashboard.no_bookings')}
            </p>
            {!isProvider && (
              <Link to="/search" className="btn-primary inline-flex">
                {t('dashboard.find_provider')}
              </Link>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {bookings.map((b) => {
              const other = isProvider ? b.client : b.provider;
              const name = other ? `${other.firstName} ${other.lastName}` : t('common.not_provided');
              return (
                <Link
                  key={b.id}
                  to={`/bookings/${b.id}`}
                  className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-xl p-4 flex items-center gap-4 hover:border-green-200 dark:hover:border-green-800 transition-colors"
                >
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-gray-900 dark:text-white truncate">
                      {b.service?.name || t('common.service')} · {name}
                    </p>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                      {b.scheduledAt ? new Date(b.scheduledAt).toLocaleDateString(formatLocale(i18n.language), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : t('booking.date_tbd')}
                    </p>
                  </div>
                  <span className={`badge ${STATUS_COLORS[b.status] || 'badge-gray'} shrink-0`}>
                    {t(`booking.status.${b.status}`, { defaultValue: b.status })}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <div className="mt-8">
        <MyReviews isProvider={isProvider} />
      </div>
    </div>
  );
}
