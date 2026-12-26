import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Input } from '../../components/common/Input';
import { Button } from '../../components/common/Button';
import Logo from '../../components/common/Logo';
import PhoneCountrySelect from '../../components/common/PhoneCountrySelect';
import api from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { googleErrorKey, requestGoogleIdToken } from '../../services/googleAuth';
import {
  detectDefaultCountryCode,
  formatInternationalPhone,
  getPhoneLengthRule,
  getCountryOptions,
  isValidLocalPhoneForCountry,
} from '../../utils/phoneCountries';
import type { CountryOption } from '../../utils/phoneCountries';
import { useActiveCountries, useSiteSettings } from '../../hooks/useSiteContent';
import { FormMessage } from '../../components/common/FormMessage';
import { classifyApiError, getApiErrorMessage } from '../../utils/apiError';
import { applyServerFieldErrors } from '../../utils/formErrors';
import { User, Wrench } from 'lucide-react';
import { HoneypotField } from '../../components/common/HoneypotField';

const E164_PHONE_REGEX = /^\+[1-9]\d{7,14}$/;

/** Champs renvoyés par le serveur → champs du formulaire. */
const REGISTER_SERVER_FIELDS = { firstName: 'firstName', lastName: 'lastName', phone: 'phoneLocal', countryCode: 'countryCode', email: 'email', password: 'password', role: 'role' } as const;

/** Longueur attendue pour le pays : « 9 » ou « 8-10 ». */
function phoneLength(countryCode: string): string {
  const rule = getPhoneLengthRule(countryCode);
  return rule.min === rule.max ? `${rule.min}` : `${rule.min}-${rule.max}`;
}

/**
 * Schéma construit avec les traductions : les messages suivent la langue affichée. Champ vide :
 * message « requis » ; numéro saisi mais de mauvaise longueur : longueur attendue pour le pays.
 */
function buildSchema(t: TFunction) {
  return z.object({
    firstName: z.string().trim().min(1, t('auth.first_name_required')).min(2, t('auth.first_name_required')).max(100, t('auth.first_name_too_long')),
    lastName: z.string().trim().min(1, t('auth.last_name_required')).min(2, t('auth.last_name_required')).max(100, t('auth.last_name_too_long')),
    countryCode: z.string().regex(/^[A-Z]{2}$/, t('auth.phone_country_placeholder')),
    phoneLocal: z.string().trim().min(1, t('auth.phone_required')).max(20, t('auth.phone_too_long')),
    email: z.string().trim().min(1, t('auth.email_required')).email(t('errors.invalid_email')).max(255)
      .transform((value) => value.toLowerCase()),
    password: z.string()
      .min(1, t('errors.password_required'))
      .min(8, t('auth.password_min'))
      .regex(/[A-Z]/, t('auth.password_uppercase'))
      .regex(/[a-z]/, t('auth.password_lowercase'))
      .regex(/[0-9]/, t('auth.password_digit')),
    role: z.enum(['client', 'provider']),
  }).superRefine((data, ctx) => {
    if (!data.phoneLocal) return;
    if (!isValidLocalPhoneForCountry(data.phoneLocal, data.countryCode)) {
      ctx.addIssue({ code: 'custom', message: t('auth.phone_invalid_length', { length: phoneLength(data.countryCode) }), path: ['phoneLocal'] });
      return;
    }
    if (!E164_PHONE_REGEX.test(formatInternationalPhone(data.phoneLocal, data.countryCode))) {
      ctx.addIssue({ code: 'custom', message: t('auth.phone_invalid'), path: ['phoneLocal'] });
    }
  });
}

type FormData = z.infer<ReturnType<typeof buildSchema>>;

// Pas de hauteur d'écran entière sous l'en-tête : sur mobile, la carte commence en haut (UX-15).
const PAGE = 'bg-gray-50 dark:bg-gray-950 flex items-start sm:items-center justify-center px-4 py-6 sm:py-12 sm:min-h-[calc(100vh-4rem)]';
const CARD = 'w-full max-w-sm bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm p-8';

export default function Register() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const trapRef = useRef<HTMLInputElement>(null);
  const { setTokens, setUser } = useAuthStore();
  const [params] = useSearchParams();
  const [apiError, setApiError] = useState('');
  // Adresse déjà utilisée : message sous le champ + accès direct à la connexion et à la récupération.
  const [emailTaken, setEmailTaken] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const defaultRole = (params.get('role') === 'provider' ? 'provider' : 'client') as 'client' | 'provider';
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.toString().trim();

  const lang = (i18n.resolvedLanguage || i18n.language || 'fr').split('-')[0];
  // Pays actifs (administration) en tête de liste ; tous les autres restent disponibles.
  const { data: activeCountries = [] } = useActiveCountries();
  const { data: siteSettings } = useSiteSettings();
  const activeCodes = useMemo(() => activeCountries.map((c) => c.code), [activeCountries]);
  const countries = useMemo(() => {
    const all = getCountryOptions(lang);
    const first = activeCodes.map((code) => all.find((c) => c.code === code)).filter((c): c is CountryOption => Boolean(c));
    return [...first, ...all.filter((c) => !activeCodes.includes(c.code))];
  }, [lang, activeCodes]);
  const configuredDefault = typeof siteSettings?.['markets.defaultCountry'] === 'string' ? siteSettings['markets.defaultCountry'] as string : undefined;
  const detectedCountryCode = useMemo(
    () => detectDefaultCountryCode(countries, [configuredDefault, ...activeCodes].filter((c): c is string => Boolean(c))),
    [countries, configuredDefault, activeCodes],
  );

  const schema = useMemo(() => buildSchema(t), [t]);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setValue,
    watch,
    getValues,
    setError,
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      role: defaultRole,
      countryCode: detectedCountryCode,
    },
  });

  const currentRole = watch('role');
  const selectedCountryCode = watch('countryCode');
  const selectedCountry = countries.find((country) => country.code === selectedCountryCode);
  const selectedPhoneRule = getPhoneLengthRule(selectedCountryCode || detectedCountryCode);

  useEffect(() => {
    setValue('role', defaultRole);
  }, [defaultRole, setValue]);

  useEffect(() => {
    const currentCode = getValues('countryCode');
    const hasCurrentCode = countries.some((country) => country.code === currentCode);
    if (!hasCurrentCode) {
      setValue('countryCode', detectedCountryCode, { shouldValidate: true });
    }
  }, [countries, detectedCountryCode, getValues, setValue]);

  const onSubmit = async (data: FormData) => {
    setApiError('');
    setEmailTaken(false);

    const internationalPhone = formatInternationalPhone(data.phoneLocal, data.countryCode);
    if (!isValidLocalPhoneForCountry(data.phoneLocal, data.countryCode)) {
      setError('phoneLocal', {
        type: 'manual',
        message: t('auth.phone_invalid_length', { length: phoneLength(data.countryCode) }),
      }, { shouldFocus: true });
      return;
    }

    if (!E164_PHONE_REGEX.test(internationalPhone)) {
      setError('phoneLocal', { type: 'manual', message: t('auth.phone_invalid') }, { shouldFocus: true });
      return;
    }

    try {
      const res = await api.post('/auth/register', {
        firstName: data.firstName,
        lastName: data.lastName,
        phone: internationalPhone,
        countryCode: data.countryCode,
        email: data.email,
        password: data.password,
        role: data.role,
        website: trapRef.current?.value ?? '',
      });

      // Canal réellement utilisé pour le code (e-mail, SMS), affiché par la page suivante.
      navigate(
        `/verify?phone=${encodeURIComponent(internationalPhone)}&email=${encodeURIComponent(data.email)}`,
        { state: { delivery: res?.data?.delivery } },
      );
    } catch (err: unknown) {
      // Erreurs du serveur rattachées à un champ (validation, adresse ou numéro déjà utilisés) :
      // sous le champ concerné ; sinon message général précis.
      const classified = classifyApiError(err);
      setEmailTaken(classified.kind === 'conflict' && Boolean(classified.fieldErrors.email));
      if (applyServerFieldErrors(err, setError, REGISTER_SERVER_FIELDS) > 0) return;
      setApiError(getApiErrorMessage(err, t('auth.register_error')));
    }
  };

  const handleGoogleRegister = async () => {
    setApiError('');

    if (!googleClientId) {
      setApiError(t('auth.google_unavailable'));
      return;
    }

    setGoogleLoading(true);
    try {
      const idToken = await requestGoogleIdToken(googleClientId);
      const role = getValues('role') ?? defaultRole;
      const countryCode = getValues('countryCode') ?? detectedCountryCode;

      const response = await api.post('/auth/google', {
        idToken,
        role,
        countryCode,
      });

      setTokens(response.data.accessToken, response.data.refreshToken);
      setUser(response.data.user);
      navigate('/dashboard');
    } catch (err: unknown) {
      const e = err as { response?: unknown; message?: string };
      setApiError(e?.response ? getApiErrorMessage(err) : t(googleErrorKey(err)));
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className={PAGE}>
      <div className={CARD}>
        <div className="flex justify-center mb-7">
          <Logo size="md" />
        </div>

        <h1 className="text-xl font-bold text-gray-900 dark:text-white">{t('auth.register')}</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 mb-6">
          {t('auth.register_subtitle')}
        </p>

        <div className="flex gap-2 p-1 bg-gray-100 dark:bg-gray-800 rounded-xl mb-5">
          {([
            { value: 'client', label: t('auth.role_client'), Icon: User },
            { value: 'provider', label: t('auth.role_provider'), Icon: Wrench },
          ] as const).map((roleOption) => (
            <button
              key={roleOption.value}
              type="button"
              onClick={() => setValue('role', roleOption.value)}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-semibold transition-all duration-150 ${
                currentRole === roleOption.value
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
              }`}
              aria-pressed={currentRole === roleOption.value}
            >
              <roleOption.Icon aria-hidden="true" className="h-4 w-4" />
              {roleOption.label}
            </button>
          ))}
        </div>

        <FormMessage tone="error" className="mb-4">{apiError}</FormMessage>

        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <HoneypotField ref={trapRef} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('auth.first_name')}
              placeholder={t('auth.first_name_placeholder')}
              autoComplete="given-name"
              required
              error={errors.firstName?.message}
              {...register('firstName')}
            />
            <Input
              label={t('auth.last_name')}
              placeholder={t('auth.last_name_placeholder')}
              autoComplete="family-name"
              required
              error={errors.lastName?.message}
              {...register('lastName')}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="phoneLocal" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {t('auth.phone')}
              <span className="text-red-500 ml-1" aria-hidden="true">*</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-[minmax(150px,40%)_1fr] gap-2">
              <PhoneCountrySelect
                id="countryCode"
                aria-label={t('auth.phone_country')}
                countries={countries}
                selectedCode={selectedCountryCode}
                placeholder={t('auth.phone_country_placeholder')}
                hasError={Boolean(errors.countryCode?.message)}
                {...register('countryCode')}
              />

              <input
                id="phoneLocal"
                type="tel"
                required
                autoComplete="tel-national"
                placeholder={t('auth.phone_local_placeholder')}
                inputMode="numeric"
                className={`input ${errors.phoneLocal?.message ? 'input-error' : ''}`}
                {...register('phoneLocal')}
              />
            </div>

            {(errors.phoneLocal?.message || errors.countryCode?.message) ? (
              <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                {errors.phoneLocal?.message || errors.countryCode?.message}
              </p>
            ) : (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t(selectedPhoneRule.min === selectedPhoneRule.max ? 'auth.phone_format_helper_exact' : 'auth.phone_format_helper', {
                  dialCode: selectedCountry?.dialCode ? `+${selectedCountry.dialCode}` : '+',
                  min: selectedPhoneRule.min,
                  max: selectedPhoneRule.max,
                })}
              </p>
            )}
          </div>

          <Input
            label={t('auth.email')}
            type="email"
            placeholder={t('auth.email_placeholder')}
            autoComplete="email"
            required
            error={errors.email?.message}
            {...register('email')}
          />
          {emailTaken && (
            <p className="-mt-2 flex flex-wrap gap-x-3 text-sm" data-testid="email-taken-actions">
              <Link to="/login" className="font-medium text-green-700 hover:underline dark:text-green-400">{t('auth.login')}</Link>
              <Link to="/forgot-password" className="font-medium text-green-700 hover:underline dark:text-green-400">{t('auth.forgot_password')}</Link>
            </p>
          )}

          <Input
            label={t('auth.password')}
            type="password"
            required
            autoComplete="new-password"
            error={errors.password?.message}
            helperText={t('auth.password_rules')}
            {...register('password')}
          />
          <p className="text-xs text-gray-500 dark:text-gray-400 -mt-2">
            {t('auth.otp_not_password_hint')}
          </p>

          <Button type="submit" loading={isSubmitting} className="w-full mt-1">
            {t('auth.register_submit')}
          </Button>

          {googleClientId && (
            <button
              type="button"
              onClick={handleGoogleRegister}
              disabled={googleLoading}
              className="w-full border border-gray-200 dark:border-gray-700 rounded-xl py-2.5 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-60 transition-colors"
            >
              {googleLoading ? t('auth.google_loading') : t('auth.google_continue')}
            </button>
          )}
        </form>

        <div className="mt-6 pt-5 border-t border-gray-100 dark:border-gray-800 text-center">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {t('auth.already_account')}{' '}
            <Link to="/login" className="text-green-700 dark:text-green-400 font-semibold hover:underline">
              {t('auth.login')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
