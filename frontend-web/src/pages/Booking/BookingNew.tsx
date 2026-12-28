import { useEffect, useMemo, useState } from 'react';
import { getApiErrorCode, getApiErrorMessage } from '../../utils/apiError';
import { applyServerFieldErrors } from '../../utils/formErrors';
import { FormMessage } from '../../components/common/FormMessage';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Calendar, Clock, MapPin, FileText, ArrowLeft, Loader2, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatLocale } from '../../utils/locale';
import { categoryLabel } from '../../utils/categories';
import api from '../../services/api';
import { Input } from '../../components/common/Input';

interface BookingForm {
  serviceId: string;
  scheduledAt: string;
  address: string;
  description: string;
}

interface ProviderService {
  id: string;
  title: string;
  description?: string | null;
  price?: number | string | null;
  priceType?: string | null;
  category?: { name?: string; slug?: string };
}

/** Champs renvoyés par le serveur → champs du formulaire. */
const BOOKING_SERVER_FIELDS = { serviceId: 'serviceId', scheduledAt: 'scheduledAt', description: 'description', clientAddress: 'address' } as const;

/** Identifiant de la demande déjà en attente (réponse 409 BOOKING_DUPLICATE). */
function duplicateId(error: unknown): string | undefined {
  const id = (error as { response?: { data?: { bookingId?: unknown } } } | null)?.response?.data?.bookingId;
  return typeof id === 'string' ? id : undefined;
}

/** Date au format d'un champ datetime-local (« 2026-12-01T10:00 »), en heure locale. */
function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function BookingNew() {
  const { t, i18n } = useTranslation();
  const locale = formatLocale(i18n.language);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const providerId = params.get('provider');

  const { data: providerData, isError: providerMissing } = useQuery({
    queryKey: ['provider', providerId],
    queryFn: () => api.get(`/providers/${providerId}`).then((r) => r.data),
    enabled: !!providerId,
  });

  const provider = providerData?.data ?? providerData;
  // Contrat D1 (C-D9) : prestataire indisponible ou sans service réservable, annoncé AVANT la
  // saisie ; une API sans `bookable` garde le comportement précédent.
  const notBookable = provider?.bookable === false;
  const bookingNotice = notBookable
    ? t(provider?.isAvailable === false ? 'provider_page.unavailable_notice' : 'provider_page.not_bookable_notice')
    : '';
  const profile = provider?.profile ?? provider;
  const firstName = profile?.firstName ?? '';
  const lastName = profile?.lastName ?? '';
  const selectedServiceFromParams = params.get('service');
  const providerServices = useMemo(() => {
    return Array.isArray(provider?.services) ? (provider.services as ProviderService[]) : [];
  }, [provider?.services]);

  const selectedService = useMemo(() => {
    return providerServices.find((service) => service.id === selectedServiceFromParams);
  }, [providerServices, selectedServiceFromParams]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    formState: { errors },
  } = useForm<BookingForm>({ mode: 'onTouched' });
  // Erreur générale affichée seulement si le serveur n'a pas désigné de champ précis.
  const [generalError, setGeneralError] = useState<unknown>(null);
  const descriptionLength = (watch('description') ?? '').trim().length;
  const selectedServiceId = watch('serviceId');
  const activeService = providerServices.find((service) => service.id === selectedServiceId) ?? selectedService;
  const activeServicePrice = activeService?.price !== null && activeService?.price !== undefined
    ? Number(activeService.price)
    : null;

  useEffect(() => {
    if (selectedService?.id) {
      setValue('serviceId', selectedService.id);
      return;
    }
    if (providerServices.length === 1) {
      setValue('serviceId', providerServices[0].id);
    }
  }, [selectedService?.id, providerServices, setValue]);

  const mutation = useMutation({
    mutationFn: (form: BookingForm) =>
      api.post('/bookings', {
        providerId,
        serviceId: form.serviceId,
        // Champ datetime-local (« 2026-12-01T10:00 », heure locale) → date ISO complète exigée par
        // l'API. Avant : valeur brute refusée (« Date invalide »), aucune réservation possible.
        scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : undefined,
        description: form.description.trim(),
        clientAddress: form.address.trim(),
        amount: activeServicePrice ?? undefined,
      }).then((r) => r.data),
    onSuccess: (data) => {
      const bookingId = data?.data?.id ?? data?.id;
      // Confirmation affichée sur la page suivante, uniquement après la réponse du serveur.
      navigate(bookingId ? `/bookings/${bookingId}` : '/dashboard', {
        state: { notice: t('booking_new.sent_notice') },
      });
    },
    onError: (error) => {
      if (applyServerFieldErrors(error, setError, BOOKING_SERVER_FIELDS) === 0) setGeneralError(error);
    },
  });

  const onSubmit = (form: BookingForm) => {
    if (mutation.isPending) return;
    setGeneralError(null);
    mutation.mutate(form);
  };

  // Heure minimale du sélecteur : maintenant + 1 h, en heure LOCALE (le champ datetime-local
  // est en heure locale ; toISOString donnait l'heure UTC, fausse hors UTC+0) (E2E-12).
  const minDate = toLocalDateTimeInput(new Date(Date.now() + 60 * 60 * 1000));

  // Sans prestataire, ou prestataire introuvable : pas de formulaire vide trompeur (E2E-18).
  if (!providerId || providerMissing) {
    return (
      <div className="max-w-lg mx-auto px-4 py-8">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-6 text-center">
          <h1 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{t('booking_new.no_provider_title')}</h1>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-5">{t('booking_new.no_provider_text')}</p>
          <Link to="/search" className="btn-primary">
            <Search aria-hidden="true" className="w-4 h-4" />
            {t('booking_new.find_provider')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto px-4 py-8">
      {/* Back */}
      <button
        onClick={() => navigate(providerId ? `/provider/${providerId}` : '/search')}
        className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400 hover:text-green-700 dark:hover:text-green-400 transition-colors mb-6"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        {t('common.back')}
      </button>

      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-6">
        <h1 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
          {t('booking.new')}
        </h1>
        {(firstName || lastName) && (
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
            {t('booking_new.with', { name: `${firstName} ${lastName}`.trim() })}
          </p>
        )}

        {notBookable ? (
          <p id="booking-provider-notice" className="mb-4 flex items-start gap-2 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-xl p-3 text-sm text-yellow-800 dark:text-yellow-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{bookingNotice}</span>
          </p>
        ) : providerServices.length === 0 && (
          <div className="mb-4 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-xl p-3 text-sm text-yellow-800 dark:text-yellow-300">
            {t('booking_new.no_services')}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          {/* Service */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="booking-service" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {t('common.service')}
              <span className="text-red-500 ml-0.5" aria-hidden="true">*</span>
            </label>
            <select
              id="booking-service"
              aria-invalid={Boolean(errors.serviceId)}
              aria-describedby={errors.serviceId ? 'booking-service-error' : undefined}
              className={`input ${errors.serviceId ? 'input-error' : ''}`}
              {...register('serviceId', { required: t('booking_new.service_required') })}
            >
              <option value="">{t('booking_new.choose_service')}</option>
              {providerServices.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.title} - {service.price ? `${Number(service.price).toLocaleString(locale)} XOF` : t('booking.price_tbd')}
                </option>
              ))}
            </select>
            {errors.serviceId && (
              <p id="booking-service-error" className="text-xs text-red-600 dark:text-red-400" role="alert">
                {errors.serviceId.message}
              </p>
            )}
            {activeService && (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {activeService.category?.name
                  ? `${activeService.category.slug ? categoryLabel(t, activeService.category.slug, activeService.category.name) : activeService.category.name} • `
                  : ''}
                {activeServicePrice ? `${activeServicePrice.toLocaleString(locale)} XOF` : t('booking.price_tbd')}
              </p>
            )}
          </div>

          {/* Date & time */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="booking-date" className="flex items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-gray-300">
              <Calendar className="w-4 h-4 text-green-700 dark:text-green-400" aria-hidden="true" />
              {t('booking.scheduled_at')}
              <span className="text-red-500 ml-0.5" aria-hidden="true">*</span>
            </label>
            <input
              id="booking-date"
              type="datetime-local"
              min={minDate}
              aria-invalid={Boolean(errors.scheduledAt)}
              aria-describedby={errors.scheduledAt ? 'booking-date-error booking-date-help' : 'booking-date-help'}
              className={`input ${errors.scheduledAt ? 'input-error' : ''}`}
              {...register('scheduledAt', {
                required: t('booking_new.date_required'),
                validate: (v) => !v || new Date(v).getTime() > Date.now() || t('booking_new.date_future'),
              })}
            />
            <p id="booking-date-help" className="text-xs text-gray-500 dark:text-gray-400">
              {t('booking_new.date_help')}
            </p>
            {errors.scheduledAt && (
              <p id="booking-date-error" className="text-xs text-red-600 dark:text-red-400" role="alert">
                {errors.scheduledAt.message}
              </p>
            )}
          </div>

          {/* Address */}
          <div className="relative">
            <Input
              id="booking-address"
              label={t('booking.address')}
              requiredMark
              placeholder={t('booking_new.address_placeholder')}
              helperText={t('booking_new.address_help')}
              error={errors.address?.message}
              {...register('address', {
                required: t('booking_new.address_required'),
                minLength: { value: 5, message: t('booking_new.address_too_short') },
              })}
            />
            <MapPin aria-hidden="true" className="absolute right-3 top-[34px] w-4 h-4 text-gray-400 pointer-events-none" />
          </div>

          {/* Description */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="booking-description" className="flex items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-gray-300">
              <FileText className="w-4 h-4 text-green-700 dark:text-green-400" aria-hidden="true" />
              {t('booking_new.description_label')}
              <span className="text-red-500 ml-0.5" aria-hidden="true">*</span>
            </label>
            <textarea
              id="booking-description"
              rows={4}
              maxLength={1000}
              placeholder={t('booking_new.description_placeholder')}
              aria-invalid={Boolean(errors.description)}
              aria-describedby={errors.description ? 'booking-description-error booking-description-help' : 'booking-description-help'}
              className={`input resize-none ${errors.description ? 'input-error' : ''}`}
              {...register('description', {
                required: t('booking_new.description_required'),
                minLength: { value: 10, message: t('booking_new.description_too_short') },
              })}
            />
            <p id="booking-description-help" className="flex justify-between text-xs text-gray-500 dark:text-gray-400">
              <span>{t('booking_new.description_help')}</span>
              <span aria-live="polite">{descriptionLength}/1000</span>
            </p>
            {errors.description && (
              <p id="booking-description-error" className="text-xs text-red-600 dark:text-red-400" role="alert">
                {errors.description.message}
              </p>
            )}
          </div>

          {/* Error */}
          <FormMessage tone="error">
            {generalError ? (
              <>
                <p>{getApiErrorMessage(generalError, t('booking_new.send_error'))}</p>
                {getApiErrorCode(generalError) === 'BOOKING_DUPLICATE' && duplicateId(generalError) && (
                  <Link to={`/bookings/${duplicateId(generalError)}`} className="mt-1 inline-block font-medium underline">{t('booking_new.see_pending')}</Link>
                )}
              </>
            ) : null}
          </FormMessage>

          {/* Submit */}
          <button
            type="submit"
            disabled={mutation.isPending || providerServices.length === 0 || notBookable}
            aria-describedby={notBookable ? 'booking-provider-notice' : undefined}
            className="w-full flex items-center justify-center gap-2 bg-green-700 hover:bg-green-800 active:bg-green-900 disabled:opacity-60 text-white font-semibold py-3 rounded-xl transition-colors"
          >
            {mutation.isPending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                {t('common.sending')}
              </>
            ) : (
              <>
                <Clock className="w-4 h-4" aria-hidden="true" />
                {t('booking.confirm')}
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
