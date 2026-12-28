import { useState } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calendar, MapPin, FileText, CheckCircle, Wallet, AlertTriangle, Info } from 'lucide-react';
import api from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { useSiteConfig } from '../../hooks/useSiteConfig';
import { getApiErrorCode, getApiErrorMessage } from '../../utils/apiError';
import { CancelDialog, ConfirmDialog, DisputeDialog, RejectDialog, ReviewDialog } from '../../components/booking/BookingDialogs';
import { ReportDialog } from '../../components/report/ReportDialog';
import { FormMessage } from '../../components/common/FormMessage';
import { useTranslation } from 'react-i18next';
import { formatLocale } from '../../utils/locale';
import { formatDateTime } from '../../utils/dates';

type BookingStatus = 'pending' | 'accepted' | 'rejected' | 'in_progress' | 'completed' | 'validated' | 'cancelled' | 'disputed';

interface Person { id: string; firstName?: string; lastName?: string; avatarUrl?: string | null }
interface BookingData {
  id: string;
  clientId: string;
  providerId: string;
  status: BookingStatus;
  scheduledAt: string | null;
  clientAddress: string | null;
  description: string | null;
  amount: string | number | null;
  currency: string;
  cancellationReason: string | null;
  client?: Person;
  provider?: Person & { providerProfile?: { businessName?: string | null } | null };
  service?: { title?: string; name?: string } | null;
  transaction?: { status: string } | null;
  review?: { id: string; rating: number; status: 'pending' | 'published' | 'rejected' } | null;
}

// Libellés : booking.status.<statut> (traduits à l'affichage).
const STATUS_CONFIG: Record<BookingStatus, { color: string; bg: string }> = {
  pending:     { color: 'text-yellow-800 dark:text-yellow-300', bg: 'bg-yellow-50 dark:bg-yellow-900/20' },
  accepted:    { color: 'text-blue-800 dark:text-blue-300',     bg: 'bg-blue-50 dark:bg-blue-900/20' },
  in_progress: { color: 'text-blue-800 dark:text-blue-300',     bg: 'bg-blue-50 dark:bg-blue-900/20' },
  completed:   { color: 'text-green-800 dark:text-green-300',   bg: 'bg-green-50 dark:bg-green-900/20' },
  validated:   { color: 'text-green-800 dark:text-green-300',   bg: 'bg-green-50 dark:bg-green-900/20' },
  rejected:    { color: 'text-red-800 dark:text-red-300',       bg: 'bg-red-50 dark:bg-red-900/20' },
  cancelled:   { color: 'text-red-800 dark:text-red-300',       bg: 'bg-red-50 dark:bg-red-900/20' },
  disputed:    { color: 'text-orange-800 dark:text-orange-300', bg: 'bg-orange-50 dark:bg-orange-900/20' },
};

const TIMELINE: Array<{ status: BookingStatus; labelKey: string }> = [
  { status: 'pending', labelKey: 'booking_detail.step_request' },
  { status: 'accepted', labelKey: 'booking.status.accepted' },
  { status: 'in_progress', labelKey: 'booking.status.in_progress' },
  { status: 'completed', labelKey: 'booking.status.completed' },
  { status: 'validated', labelKey: 'booking.status.validated' },
];

type Transition = 'accept' | 'reject' | 'start' | 'complete' | 'validate';
/**
 * Fenêtres de confirmation : booking_detail.<action>_title, <action>_message, <action>.
 * « reject » a sa propre fenêtre, avec un motif facultatif transmis au client (P-D13).
 */
const CONFIRMATIONS: Partial<Record<Transition, { danger?: boolean }>> = {
  accept: {}, start: {}, complete: {}, validate: {},
};

function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`bg-gray-200 dark:bg-gray-700 rounded animate-pulse ${className}`} />;
}

function fullName(person: Person | undefined, fallback: string) {
  const name = `${person?.firstName ?? ''} ${person?.lastName ?? ''}`.trim();
  return name || fallback;
}

export default function BookingDetail() {
  const { t, i18n } = useTranslation();
  const locale = formatLocale(i18n.language);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const user = useAuthStore((state) => state.user);
  // Retour vers la liste : « Mes missions » pour un prestataire, « Mes réservations » sinon.
  const listLabel = user?.role === 'provider' ? t('dashboard.my_jobs') : t('nav.bookings');
  const siteConfig = useSiteConfig();
  const [dialog, setDialog] = useState<Transition | 'cancel' | 'dispute' | 'review' | 'report' | null>(null);
  const location = useLocation();
  // Confirmation transmise par la page précédente (ex. demande de réservation envoyée).
  const [notice, setNotice] = useState<string | null>(() => (location.state as { notice?: string } | null)?.notice ?? null);

  const { data: booking, isLoading, isError, error } = useQuery<BookingData>({
    queryKey: ['booking', id],
    queryFn: () => api.get(`/bookings/${id}`).then((r) => r.data?.data ?? r.data),
    enabled: !!id,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['booking', id] });
    qc.invalidateQueries({ queryKey: ['bookings-list'] });
    qc.invalidateQueries({ queryKey: ['notifications'] });
  };

  const action = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: object }) => api.put(`/bookings/${id}/${path}`, body ?? {}).then((r) => r.data),
    onSuccess: (_data, vars) => {
      setDialog(null);
      setNotice(vars.path === 'dispute' ? t('booking_detail.dispute_sent') : t('booking_detail.updated'));
      refresh();
    },
  });

  const review = useMutation({
    mutationFn: (v: { rating: number; comment: string }) =>
      api.post('/reviews', { bookingId: id, rating: v.rating, ...(v.comment ? { comment: v.comment } : {}) }).then((r) => r.data),
    onSuccess: (data) => {
      setDialog(null);
      setNotice(data?.message ?? t('booking_detail.review_thanks'));
      refresh();
    },
  });

  const pay = useMutation({
    mutationFn: () => api.post('/payments/initiate', {
      bookingId: id,
      provider: 'cinetpay',
      currency: booking?.currency || 'XOF',
      returnUrl: window.location.href,
    }).then((r) => r.data),
    onSuccess: (data) => {
      if (data?.paymentUrl && /^https:\/\//.test(data.paymentUrl)) {
        window.location.href = data.paymentUrl;
        return;
      }
      refresh();
    },
  });

  const openDialog = (name: typeof dialog) => {
    action.reset();
    review.reset();
    setNotice(null);
    setDialog(name);
  };

  if (isLoading) {
    return (
      <div className="max-w-lg mx-auto px-4 py-8 space-y-5" aria-busy="true">
        <SkeletonBlock className="h-5 w-20 mb-6" />
        <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm space-y-4">
          <SkeletonBlock className="h-6 w-40" />
          <SkeletonBlock className="h-4 w-24 rounded-full" />
          <SkeletonBlock className="h-4 w-full" />
          <SkeletonBlock className="h-4 w-3/4" />
        </div>
      </div>
    );
  }

  if (isError || !booking) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <p className="text-gray-600 dark:text-gray-300">{isError ? getApiErrorMessage(error, t('booking_detail.not_found')) : t('booking_detail.not_found')}</p>
        <button onClick={() => navigate('/bookings')} className="mt-4 text-green-700 dark:text-green-400 hover:underline text-sm font-medium">
          <span aria-hidden="true">← </span>{listLabel}
        </button>
      </div>
    );
  }

  const isClient = user?.id === booking.clientId;
  const isProvider = user?.id === booking.providerId;
  const status = booking.status;
  const statusCfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.pending;
  const currentStep = TIMELINE.findIndex((s) => s.status === status);
  const counterpart = isClient ? booking.provider : booking.client;
  const counterpartName = isClient
    ? booking.provider?.providerProfile?.businessName || fullName(booking.provider, t('auth.role_provider'))
    : fullName(booking.client, t('auth.role_client'));
  const paymentStatus = booking.transaction?.status ?? null;
  const paid = paymentStatus === 'completed' || paymentStatus === 'processing';
  const onlinePayment = siteConfig.data?.onlinePayment;
  const showPayment = isClient && (status === 'pending' || status === 'accepted') && !paid;
  const canCancel = (status === 'pending' || status === 'accepted') && (isProvider || (isClient && !paid));
  const canReview = isClient && (status === 'completed' || status === 'validated') && !booking.review;

  const scheduledAt = booking.scheduledAt ? formatDateTime(booking.scheduledAt, locale, { weekday: true }) : null;

  // P-D10 : une demande dont la date souhaitée est passée ne peut plus être acceptée (le serveur
  // répond 409 BOOKING_DATE_PASSED) ; seul le refus, motivé, reste proposé.
  const datePassed = status === 'pending' && !!booking.scheduledAt && new Date(booking.scheduledAt).getTime() < Date.now();

  const transitionButtons: Array<{ key: Transition; label: string; primary?: boolean; danger?: boolean }> = [];
  if (isProvider && status === 'pending') {
    if (!datePassed) transitionButtons.push({ key: 'accept', label: t('booking_detail.accept'), primary: true });
    transitionButtons.push({ key: 'reject', label: t('booking_detail.reject'), danger: true });
  }
  if (isProvider && status === 'accepted') transitionButtons.push({ key: 'start', label: t('booking_detail.start_title'), primary: true });
  if (isProvider && status === 'in_progress') transitionButtons.push({ key: 'complete', label: t('booking_detail.mark_completed'), primary: true });
  if (isClient && status === 'completed') transitionButtons.push({ key: 'validate', label: t('booking_detail.validate_title'), primary: true });

  const actionError = action.isError ? getApiErrorMessage(action.error) : null;
  const acceptDatePassed = dialog === 'accept' && action.isError && getApiErrorCode(action.error) === 'BOOKING_DATE_PASSED';

  return (
    <div className="max-w-lg mx-auto px-4 py-8">
      <button
        onClick={() => navigate('/bookings')}
        className="flex items-center gap-1.5 text-sm text-gray-600 dark:text-gray-300 hover:text-green-700 dark:hover:text-green-400 transition-colors mb-6"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        {listLabel}
      </button>

      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">
              {booking.service?.title ?? booking.service?.name ?? t('reviews.booking_fallback')}
            </h1>
            <p className="text-sm text-gray-600 dark:text-gray-300 mt-0.5">
              {t('booking_detail.counterpart', { role: isClient ? t('auth.role_provider') : t('auth.role_client') })} <span className="font-medium text-gray-800 dark:text-gray-100">{counterpartName}</span>
              {isClient && (
                <> · <Link to={`/provider/${booking.providerId}`} className="text-green-700 dark:text-green-400 underline underline-offset-2 hover:no-underline">{t('booking_detail.view_profile')}</Link></>
              )}
            </p>
          </div>
          <span className={`px-3 py-1 rounded-full text-xs font-semibold ${statusCfg.color} ${statusCfg.bg}`} data-testid="booking-status">
            {t(`booking.status.${status}`, { defaultValue: status })}
          </span>
        </div>

        <FormMessage tone="success">{notice}</FormMessage>

        {currentStep >= 0 && (
          <ol className="grid grid-cols-5" aria-label={t('booking_detail.progress')}>
            {TIMELINE.map((step, i) => {
              const done = i <= currentStep;
              const current = i === currentStep;
              return (
                <li key={step.status} className="relative flex flex-col items-center text-center" aria-current={current ? 'step' : undefined}>
                  {/* Trait vers l'étape suivante, du centre de ce rond au centre du suivant. */}
                  {i < TIMELINE.length - 1 && <span className={`absolute top-3.5 left-1/2 w-full h-0.5 ${i < currentStep ? 'bg-green-500' : 'bg-gray-200 dark:bg-gray-700'}`} aria-hidden="true" />}
                  <span
                    className={`relative w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${done ? 'bg-green-700 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300'} ${current ? 'ring-2 ring-green-400 ring-offset-2 dark:ring-offset-gray-800' : ''}`}
                    aria-hidden="true"
                  >
                    {done ? <CheckCircle className="w-4 h-4" /> : i + 1}
                  </span>
                  {/* Libellé visible de chaque étape (avant : seulement pour les lecteurs d'écran). */}
                  <span className={`mt-1.5 px-0.5 text-[11px] sm:text-xs leading-tight break-words ${current ? 'font-semibold text-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-300'}`}>
                    {t(step.labelKey)}
                    {done && <span className="sr-only">{t('booking_detail.step_done')}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        {datePassed && (isProvider || isClient) && (
          <p className="flex gap-2 rounded-lg bg-yellow-50 dark:bg-yellow-900/20 px-3 py-2 text-sm text-yellow-800 dark:text-yellow-300">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            {isProvider ? t('booking_detail.date_passed_notice') : t('booking_detail.date_passed_client')}
          </p>
        )}
        {status === 'disputed' && (
          <p className="flex gap-2 rounded-lg bg-orange-50 dark:bg-orange-900/20 px-3 py-2 text-sm text-orange-800 dark:text-orange-300">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            {t('booking_detail.dispute_pending')}
          </p>
        )}
        {(status === 'cancelled' || status === 'rejected') && booking.cancellationReason && (
          <p className="text-sm text-gray-600 dark:text-gray-300"><span className="font-medium">{t('booking_detail.reason')}</span> {booking.cancellationReason}</p>
        )}

        <div className="h-px bg-gray-100 dark:bg-gray-700" />

        <dl className="space-y-3">
          {scheduledAt && (
            <div>
              <dt className="flex items-center gap-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide"><Calendar className="w-4 h-4 text-green-700 dark:text-green-400 shrink-0" aria-hidden="true" />{t('booking_detail.date')}</dt>
              <dd className="pl-7 text-sm text-gray-800 dark:text-gray-200">{scheduledAt}</dd>
            </div>
          )}
          {booking.clientAddress && (
            <div>
              <dt className="flex items-center gap-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide"><MapPin className="w-4 h-4 text-green-700 dark:text-green-400 shrink-0" aria-hidden="true" />{t('booking_detail.location')}</dt>
              <dd className="pl-7 text-sm text-gray-800 dark:text-gray-200">{booking.clientAddress}</dd>
            </div>
          )}
          {booking.description && (
            <div>
              <dt className="flex items-center gap-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide"><FileText className="w-4 h-4 text-green-700 dark:text-green-400 shrink-0" aria-hidden="true" />{t('booking_detail.description')}</dt>
              <dd className="pl-7 text-sm text-gray-800 dark:text-gray-200 leading-relaxed">{booking.description}</dd>
            </div>
          )}
          {booking.amount != null && (
            <div>
              <dt className="flex items-center gap-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide"><Wallet className="w-4 h-4 text-green-700 dark:text-green-400 shrink-0" aria-hidden="true" />{t('payment.amount')}</dt>
              <dd className="pl-7 text-sm font-semibold text-gray-800 dark:text-gray-200">
                  {Number(booking.amount).toLocaleString(locale)} {booking.currency || 'XOF'}
                  {paymentStatus && <span className="ml-2 font-normal text-gray-600 dark:text-gray-300">· {t(`payment.status.${paymentStatus}`, { defaultValue: paymentStatus })}</span>}
                </dd>
            </div>
          )}
        </dl>

        {showPayment && (
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-4" data-testid="payment-block">
            {onlinePayment?.available ? (
              <>
                <button
                  onClick={() => pay.mutate()}
                  disabled={pay.isPending}
                  className="w-full rounded-xl bg-green-700 py-2.5 text-sm font-semibold text-white hover:bg-green-800 disabled:opacity-60"
                >
                  {pay.isPending ? t('booking_detail.redirecting') : t('booking_detail.pay_online')}
                </button>
                {onlinePayment.simulated && <p className="mt-2 text-xs text-gray-500">{t('booking_detail.payment_simulated')}</p>}
                {pay.isError && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{getApiErrorMessage(pay.error, t('booking_detail.payment_error'))}</p>}
              </>
            ) : (
              <p className="flex gap-2 text-sm text-gray-700 dark:text-gray-300">
                <Info className="w-4 h-4 mt-0.5 shrink-0 text-blue-600" aria-hidden="true" />
                {t('booking_detail.payment_unavailable')}
              </p>
            )}
          </div>
        )}

        {booking.review && (
          <p className="text-sm text-gray-700 dark:text-gray-300">
            {t('booking_detail.your_review')} <span className="text-yellow-500" role="img" aria-label={t('common.out_of_5', { rating: booking.review.rating })}>{'★'.repeat(booking.review.rating)}</span> · {t(`reviews.status_${booking.review.status}`)}
          </p>
        )}

        {(transitionButtons.length > 0 || canCancel || canReview || (isClient && (status === 'in_progress' || status === 'completed'))) && (
          <>
            <div className="h-px bg-gray-100 dark:bg-gray-700" />
            <div className="flex flex-col sm:flex-row flex-wrap gap-3">
              {transitionButtons.map((b) => (
                <button
                  key={b.key}
                  onClick={() => openDialog(b.key)}
                  className={`flex-1 rounded-xl py-2.5 text-sm font-semibold ${b.danger ? 'border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20' : 'bg-green-700 text-white hover:bg-green-800'}`}
                >
                  {b.label}
                </button>
              ))}
              {canReview && (
                <button onClick={() => openDialog('review')} className="flex-1 rounded-xl bg-green-700 py-2.5 text-sm font-semibold text-white hover:bg-green-800">
                  {t('booking_detail.rate_service')}
                </button>
              )}
              {isClient && (status === 'in_progress' || status === 'completed') && (
                <button onClick={() => openDialog('dispute')} className="flex-1 rounded-xl border border-orange-300 dark:border-orange-800 py-2.5 text-sm font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-900/20">
                  {t('booking_detail.report_problem')}
                </button>
              )}
              {canCancel && (
                <button onClick={() => openDialog('cancel')} className="flex-1 rounded-xl border border-red-300 dark:border-red-800 py-2.5 text-sm font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
                  {t('common.cancel')}
                </button>
              )}
            </div>
            {isClient && paid && (status === 'pending' || status === 'accepted') && (
              <p className="text-xs text-gray-600 dark:text-gray-400">{t('booking_detail.paid_cancel_before')} <Link to="/contact" className="underline">{t('booking_detail.paid_cancel_link')}</Link> {t('booking_detail.paid_cancel_after')}</p>
            )}
          </>
        )}

        {counterpart && (isClient || isProvider) && (
          <button onClick={() => openDialog('report')} className="text-xs text-gray-500 dark:text-gray-400 hover:text-red-600 hover:underline">
            {isClient ? t('booking_detail.report_provider') : t('booking_detail.report_client')}
          </button>
        )}
      </div>

      {dialog && dialog in CONFIRMATIONS && (
        <ConfirmDialog
          open
          onClose={() => setDialog(null)}
          busy={action.isPending}
          error={actionError}
          title={t(`booking_detail.${dialog}_title`)}
          message={t(`booking_detail.${dialog}_message`)}
          confirmLabel={t(`booking_detail.${dialog}`)}
          danger={CONFIRMATIONS[dialog as Transition]?.danger}
          onConfirm={() => action.mutate({ path: dialog as Transition })}
        >
          {acceptDatePassed && (
            <button type="button" onClick={() => openDialog('reject')}
              className="w-full rounded-xl border border-red-300 dark:border-red-800 py-2.5 text-sm font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
              {t('booking_detail.reject_title')}
            </button>
          )}
        </ConfirmDialog>
      )}
      <RejectDialog open={dialog === 'reject'} onClose={() => setDialog(null)} busy={action.isPending} error={actionError}
        onSubmit={(reason) => action.mutate({ path: 'reject', body: reason ? { reason } : {} })} />
      <CancelDialog open={dialog === 'cancel'} onClose={() => setDialog(null)} busy={action.isPending} error={actionError}
        onSubmit={(reason) => action.mutate({ path: 'cancel', body: reason ? { reason } : {} })} />
      <DisputeDialog open={dialog === 'dispute'} onClose={() => setDialog(null)} busy={action.isPending} error={actionError}
        onSubmit={(v) => action.mutate({ path: 'dispute', body: v })} />
      <ReviewDialog open={dialog === 'review'} onClose={() => setDialog(null)} busy={review.isPending}
        error={review.isError ? getApiErrorMessage(review.error) : null} onSubmit={(v) => review.mutate(v)} />
      {counterpart && (
        <ReportDialog open={dialog === 'report'} onClose={() => setDialog(null)} reportedId={isClient ? booking.providerId : booking.clientId}
          reportedName={counterpartName} bookingId={booking.id} />
      )}
    </div>
  );
}
