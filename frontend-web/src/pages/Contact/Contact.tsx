import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Input } from '../../components/common/Input';
import { Button } from '../../components/common/Button';
import { HoneypotField } from '../../components/common/HoneypotField';
import PhoneCountrySelect from '../../components/common/PhoneCountrySelect';
import api from '../../services/api';
import { useContactInfo } from '../../hooks/useContactInfo';
import { useAuthStore } from '../../store/authStore';
import {
  detectDefaultCountryCode,
  formatInternationalPhone,
  getCountryOptions,
  getDialCode,
  getPhoneLengthRule,
  isValidLocalPhoneForCountry,
} from '../../utils/phoneCountries';
import { useActiveCountries, useSiteSettings } from '../../hooks/useSiteContent';
import { FormMessage } from '../../components/common/FormMessage';
import { getApiErrorMessage } from '../../utils/apiError';
import { applyServerFieldErrors } from '../../utils/formErrors';

const CONTACT_SUBJECTS = [
  'support_account',
  'support_booking',
  'support_payment',
  'provider_partnership',
  'security_report',
  'other',
] as const;

/** Schéma construit avec les traductions : les messages suivent la langue affichée. */
function buildFormSchema(t: TFunction) {
  return z.object({
    firstName: z.string().trim().min(1, t('auth.first_name_required')).min(2, t('auth.first_name_required')).max(100, t('auth.first_name_too_long')),
    lastName: z.string().trim().min(1, t('auth.last_name_required')).min(2, t('auth.last_name_required')).max(100, t('auth.last_name_too_long')),
    email: z.string().trim().min(1, t('auth.email_required')).email(t('errors.invalid_email')).max(255),
    countryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, t('auth.phone_country_placeholder')),
    phoneLocal: z.string().trim().min(1, t('auth.phone_required')).max(20, t('auth.phone_too_long')),
    subject: z.enum(CONTACT_SUBJECTS),
    message: z.string().trim().min(10, t('contact.message_too_short')).max(1500, t('contact.message_too_long')),
  }).superRefine((data, ctx) => {
    if (data.phoneLocal && !isValidLocalPhoneForCountry(data.phoneLocal, data.countryCode)) {
      const rule = getPhoneLengthRule(data.countryCode);
      const length = rule.min === rule.max ? `${rule.min}` : `${rule.min}-${rule.max}`;
      ctx.addIssue({ code: 'custom', path: ['phoneLocal'], message: t('contact.phone_invalid_length', { length }) });
    }
  });
}

type ContactFormValues = z.infer<ReturnType<typeof buildFormSchema>>;

/** Champs renvoyés par le serveur → champs du formulaire. */
const CONTACT_SERVER_FIELDS = { firstName: 'firstName', lastName: 'lastName', email: 'email', phone: 'phoneLocal', countryCode: 'countryCode', subject: 'subject', message: 'message' } as const;

interface ContactResponsePayload {
  message: string;
  requestId: string;
}

function getLocalPhoneFromE164(phone: string, countryCode: string): string {
  if (!phone) return '';
  const trimmed = phone.trim();
  if (!trimmed.startsWith('+')) return trimmed;

  const dialCode = getDialCode(countryCode);
  const digits = trimmed.replace(/[^\d]/g, '');
  if (!dialCode || !digits.startsWith(dialCode)) return digits;
  return digits.slice(dialCode.length);
}

export default function Contact() {
  const contact = useContactInfo();
  const { t, i18n } = useTranslation();
  const [searchParams] = useSearchParams();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const [isPrefillLoading, setIsPrefillLoading] = useState(false);
  const [successPayload, setSuccessPayload] = useState<ContactResponsePayload | null>(null);
  const [submitError, setSubmitError] = useState('');

  const language = (i18n.resolvedLanguage || i18n.language || 'fr').split('-')[0];
  const countries = useMemo(() => getCountryOptions(language), [language]);
  const { data: activeCountries = [] } = useActiveCountries();
  const { data: siteSettings } = useSiteSettings();
  const configuredDefault = typeof siteSettings?.['markets.defaultCountry'] === 'string' ? siteSettings['markets.defaultCountry'] as string : undefined;
  const detectedCountryCode = useMemo(
    () => detectDefaultCountryCode(countries, [configuredDefault, ...activeCountries.map((c) => c.code)].filter((c): c is string => Boolean(c))),
    [countries, configuredDefault, activeCountries],
  );
  const subjectFromQuery = searchParams.get('subject');
  // Identifiant du prestataire (bouton « Message » de sa fiche) : accepté seulement au format
  // d'un identifiant, il sert à retrouver son NOM ; il n'apparaît jamais dans le message.
  const rawProviderId = searchParams.get('providerId');
  const providerIdFromQuery = rawProviderId && /^[0-9a-f-]{36}$/i.test(rawProviderId) ? rawProviderId : null;
  const providerQuery = useQuery({
    queryKey: ['provider', providerIdFromQuery],
    queryFn: () => api.get(`/providers/${providerIdFromQuery}`).then((r) => r.data),
    enabled: Boolean(providerIdFromQuery),
    retry: false,
  });
  const providerName = useMemo(() => {
    const raw = providerQuery.data as { data?: unknown } | undefined;
    const provider = (raw && typeof raw === 'object' && 'data' in raw ? raw.data : raw) as {
      profile?: { firstName?: string; lastName?: string } | null;
      providerProfile?: { businessName?: string | null } | null;
      firstName?: string;
      lastName?: string;
    } | undefined;
    const business = provider?.providerProfile?.businessName?.trim();
    const person = [provider?.profile?.firstName ?? provider?.firstName, provider?.profile?.lastName ?? provider?.lastName].filter(Boolean).join(' ').trim();
    return business || person;
  }, [providerQuery.data]);
  const providerSettled = !providerIdFromQuery || providerQuery.isSuccess || providerQuery.isError;
  const defaultSubject = CONTACT_SUBJECTS.includes(subjectFromQuery as typeof CONTACT_SUBJECTS[number])
    ? (subjectFromQuery as typeof CONTACT_SUBJECTS[number])
    : 'support_account';

  const formSchema = useMemo(() => buildFormSchema(t), [t]);
  const trapRef = useRef<HTMLInputElement>(null);
  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    watch,
    setError,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<ContactFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      subject: defaultSubject,
      countryCode: detectedCountryCode,
    },
  });

  const selectedCountryCode = watch('countryCode');
  const selectedCountry = useMemo(
    () => countries.find((country) => country.code === selectedCountryCode),
    [countries, selectedCountryCode]
  );
  const selectedPhoneRule = getPhoneLengthRule(selectedCountryCode || detectedCountryCode);

  useEffect(() => {
    setValue('subject', defaultSubject, { shouldValidate: true });
    if (providerIdFromQuery && providerSettled) {
      const currentMessage = getValues('message');
      if (!currentMessage) {
        setValue(
          'message',
          providerName ? t('contact.prefill_provider', { name: providerName }) : t('contact.prefill_provider_unknown'),
          { shouldValidate: true }
        );
      }
    }
  }, [defaultSubject, providerIdFromQuery, providerSettled, providerName, setValue, getValues, t]);

  useEffect(() => {
    if (!isAuthenticated) return;
    setIsPrefillLoading(true);

    api.get('/users/me')
      .then((response) => {
        const me = response.data as {
          firstName?: string;
          lastName?: string;
          email?: string;
          phone?: string;
          country?: string;
        };

        const preferredCountry = me.country?.toUpperCase();
        const fallbackCountry = preferredCountry && countries.some((country) => country.code === preferredCountry)
          ? preferredCountry
          : detectedCountryCode;

        setValue('countryCode', fallbackCountry, { shouldValidate: true });
        setValue('firstName', me.firstName ?? '', { shouldValidate: true });
        setValue('lastName', me.lastName ?? '', { shouldValidate: true });
        setValue('email', me.email ?? '', { shouldValidate: true });
        setValue('phoneLocal', getLocalPhoneFromE164(me.phone ?? '', fallbackCountry), { shouldValidate: true });
      })
      .catch(() => {
        // Silent fail: form remains manual.
      })
      .finally(() => setIsPrefillLoading(false));
  }, [isAuthenticated, countries, detectedCountryCode, setValue]);

  const onSubmit = async (values: ContactFormValues) => {
    setSubmitError('');
    setSuccessPayload(null);

    const phone = formatInternationalPhone(values.phoneLocal, values.countryCode);
    const endpoint = isAuthenticated ? '/contact/auth' : '/contact';

    try {
      const response = await api.post(endpoint, {
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        email: values.email.trim().toLowerCase(),
        phone,
        countryCode: values.countryCode.toUpperCase(),
        subject: values.subject,
        message: values.message.trim(),
        website: trapRef.current?.value ?? '',
      });

      setSuccessPayload(response.data as ContactResponsePayload);
      // Message envoyé : le texte est vidé (les coordonnées restent pour un prochain message).
      resetField('message');
    } catch (error: unknown) {
      // Erreurs de validation du serveur : sous le champ concerné ; sinon message général précis.
      if (applyServerFieldErrors(error, setError, CONTACT_SERVER_FIELDS) > 0) return;
      setSubmitError(getApiErrorMessage(error));
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 sm:py-10">
      <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-5">
        <section className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-5 sm:p-7">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t('contact.title')}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {t('contact.subtitle')}
          </p>

          {isPrefillLoading && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-3">{t('contact.prefill_loading')}</p>
          )}

          <FormMessage tone="error" className="mt-4">{submitError}</FormMessage>
          <FormMessage tone="success" className="mt-4">
            {/* Référence courte, la même que dans l'administration (« Demande #a046bed8 »). */}
            {successPayload ? t('contact.success', { requestId: String(successPayload.requestId ?? '').slice(0, 8) }) : null}
          </FormMessage>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
            <HoneypotField ref={trapRef} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('auth.first_name')}
                placeholder={t('auth.first_name_placeholder')}
                required
                error={errors.firstName?.message}
                autoComplete="given-name"
                {...register('firstName')}
              />
              <Input
                label={t('auth.last_name')}
                placeholder={t('auth.last_name_placeholder')}
                required
                error={errors.lastName?.message}
                autoComplete="family-name"
                {...register('lastName')}
              />
            </div>

            <Input
              label={t('auth.email')}
              type="email"
              required
              error={errors.email?.message}
              autoComplete="email"
              placeholder={t('auth.email_placeholder')}
              {...register('email')}
            />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="contact-phone-local" className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {t('auth.phone')}
                <span className="text-red-500 ml-1" aria-hidden="true">*</span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-[minmax(150px,40%)_1fr] gap-2">
                <PhoneCountrySelect
                  id="contact-country-code"
                  aria-label={t('auth.phone_country')}
                  countries={countries}
                  selectedCode={selectedCountryCode}
                  placeholder={t('auth.phone_country_placeholder')}
                  hasError={Boolean(errors.countryCode)}
                  {...register('countryCode')}
                />

                <input
                  id="contact-phone-local"
                  type="tel"
                  required
                  autoComplete="tel-national"
                  inputMode="numeric"
                  placeholder={t('auth.phone_local_placeholder')}
                  className={`input ${errors.phoneLocal ? 'input-error' : ''}`}
                  {...register('phoneLocal')}
                />
              </div>

              {(errors.phoneLocal?.message || errors.countryCode?.message) ? (
                <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                  {errors.phoneLocal?.message || errors.countryCode?.message}
                </p>
              ) : (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {t(selectedPhoneRule.min === selectedPhoneRule.max ? 'contact.phone_helper_exact' : 'contact.phone_helper', {
                    dialCode: selectedCountry?.dialCode ? `+${selectedCountry.dialCode}` : '+',
                    min: selectedPhoneRule.min,
                    max: selectedPhoneRule.max,
                  })}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="contact-subject" className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {t('contact.subject')}
                <span className="text-red-500 ml-1" aria-hidden="true">*</span>
              </label>
              <select id="contact-subject" className="input" {...register('subject')}>
                {CONTACT_SUBJECTS.map((subject) => (
                  <option key={subject} value={subject}>
                    {t(`contact.subject_options.${subject}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="contact-message" className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {t('contact.message')}
                <span className="text-red-500 ml-1" aria-hidden="true">*</span>
              </label>
              <textarea
                id="contact-message"
                rows={6}
                maxLength={1500}
                className={`input resize-none ${errors.message ? 'input-error' : ''}`}
                placeholder={t('contact.message_placeholder')}
                {...register('message')}
              />
              {errors.message?.message ? (
                <p className="text-xs text-red-600 dark:text-red-400">{errors.message.message}</p>
              ) : (
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('contact.message_hint')}</p>
              )}
            </div>

            <Button type="submit" loading={isSubmitting} className="w-full sm:w-auto">
              {t('contact.submit')}
            </Button>
          </form>
        </section>

        <aside className="space-y-4">
          <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-5">
            <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">{t('contact.direct_title')}</p>
            <p className="mt-2 text-sm text-gray-700 dark:text-gray-200">{t('contact.direct_phone_label')}</p>
            <a href={`tel:${contact.phoneTel}`} className="tap text-lg font-bold text-green-700 dark:text-green-400">
              {contact.phoneDisplay}
            </a>
            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{t('contact.available_markets')}</p>
          </div>

          <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-5">
            <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('contact.quick_links')}</p>
            <div className="mt-3 grid gap-2">
              <Link to="/search" className="btn-secondary text-sm text-center">{t('contact.link_find_provider')}</Link>
              <Link to="/help" className="btn-secondary text-sm text-center">{t('contact.link_faq')}</Link>
              <Link to="/privacy" className="btn-secondary text-sm text-center">{t('contact.link_privacy')}</Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
