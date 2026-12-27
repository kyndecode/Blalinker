import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Mail, Smartphone } from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import Logo from '../../components/common/Logo';
import { FormMessage } from '../../components/common/FormMessage';
import { useAuthStore } from '../../store/authStore';
import api from '../../services/api';
import { classifyApiError, getApiErrorMessage } from '../../utils/apiError';
import { deliveryText, parseDelivery, type OtpDelivery } from '../../utils/otpDelivery';

const PAGE = 'bg-gray-50 dark:bg-gray-950 flex justify-center px-4 py-8 sm:py-12';
const CARD = 'w-full max-w-sm bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm p-8';

/**
 * Saisie du code de vérification. Le canal annoncé est celui que le serveur a réellement
 * utilisé (réponse « delivery » de l'inscription ou du renvoi) : jamais « SMS » quand le code
 * part par e-mail. Un seul champ (remplissage automatique du code sur mobile), envoi à
 * 6 chiffres ; bouton toujours actif : un code incomplet affiche le motif sous le champ.
 */
export default function VerifyOTP() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { setTokens, setUser } = useAuthStore();

  const phone = params.get('phone') || '';
  const email = params.get('email') || '';

  const [delivery, setDelivery] = useState<OtpDelivery | null>(() => parseDelivery((location.state as { delivery?: unknown } | null)?.delivery));
  // Arrivée depuis la connexion d'un compte pas encore vérifié : on explique quoi faire.
  const pending = Boolean((location.state as { pending?: unknown } | null)?.pending);
  const [code, setCode] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [error, setError] = useState('');
  // Confirmation d'un vrai renvoi (succès) ou code précédent encore valable (information, E2).
  const [notice, setNotice] = useState<{ tone: 'success' | 'info'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setTimeout(() => setResendCooldown((value) => value - 1), 1000);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [resendCooldown]);

  const submit = async (value: string) => {
    if (loading) return;
    setError('');
    if (!/^\d{6}$/.test(value)) {
      setFieldError(t('auth.otp_incomplete'));
      inputRef.current?.focus();
      return;
    }
    setFieldError('');
    setLoading(true);

    try {
      const res = await api.post('/auth/verify-otp', {
        phone: phone || undefined,
        email: email || undefined,
        code: value,
      });

      setTokens(res.data.accessToken, res.data.refreshToken);
      setUser(res.data.user);
      navigate('/dashboard');
    } catch (err: unknown) {
      // Code refusé sans détail (site anglais : le texte du serveur est en français) : « Code incorrect ».
      const failure = classifyApiError(err);
      setError(failure.kind === 'validation' && failure.generic ? t('auth.otp_invalid') : getApiErrorMessage(err, t('auth.otp_invalid')));
      setCode('');
      inputRef.current?.focus();
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (raw: string) => {
    const value = raw.replace(/\D/g, '').slice(0, 6);
    setCode(value);
    if (fieldError) setFieldError('');
    if (value.length === 6) void submit(value);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit(code);
  };

  const handleResend = async () => {
    if (resendCooldown > 0) return;
    setError('');
    setNotice(null);
    try {
      const res = await api.post('/auth/resend-otp', { phone: phone || undefined, email: email || undefined });
      const data = (res?.data ?? {}) as { delivery?: unknown; resent?: unknown; code?: unknown; retryAfter?: unknown };
      setDelivery((previous) => parseDelivery(data.delivery) ?? previous);
      // Délai annoncé par le serveur (avant de pouvoir redemander un code) ; 60 s à défaut.
      const announced = Number(data.retryAfter);
      const wait = Number.isFinite(announced) && announced > 0 ? Math.min(Math.ceil(announced), 600) : 60;
      // E2 : pendant ce délai, le serveur n'envoie rien et le code précédent reste valable.
      if (data.resent === false || data.code === 'OTP_STILL_VALID') {
        setNotice({ tone: 'info', text: t('auth.otp_still_valid', { seconds: wait }) });
      } else {
        setNotice({ tone: 'success', text: t('auth.otp_resent') });
      }
      setResendCooldown(wait);
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, t('auth.otp_resend_error')));
    }
  };

  const ChannelIcon = delivery && !delivery.channels.includes('email') ? Smartphone : Mail;

  return (
    <div className={PAGE}>
      <div className={CARD}>
        <div className="flex justify-center mb-7">
          <Logo size="md" />
        </div>

        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 mb-3" aria-hidden="true">
            <ChannelIcon className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">{t('auth.otp_title')}</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1" aria-live="polite">
            {deliveryText(t, delivery)}
          </p>
        </div>

        <FormMessage tone="error" className="mb-5">{error}</FormMessage>
        <FormMessage tone="success" className="mb-5">{notice?.tone === 'success' ? notice.text : null}</FormMessage>
        <FormMessage tone="info" className="mb-5">{notice?.tone === 'info' ? notice.text : pending && !notice ? t('auth.pending_verify_notice') : null}</FormMessage>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <Input
            ref={inputRef}
            id="otp-code"
            label={t('auth.otp_input_label')}
            value={code}
            onChange={(event) => handleChange(event.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={6}
            placeholder={t('auth.otp_placeholder')}
            // Grands chiffres espacés pour le code ; indication en taille normale (elle était coupée).
            className="text-center text-2xl font-bold tracking-[0.5em] placeholder:text-base placeholder:font-normal placeholder:tracking-normal"
            error={fieldError || undefined}
            disabled={loading}
          />

          <Button type="submit" loading={loading} className="w-full">
            {t('auth.verify')}
          </Button>
        </form>

        <div className="text-center mt-4">
          <button
            type="button"
            onClick={handleResend}
            disabled={resendCooldown > 0}
            className="text-sm text-green-700 dark:text-green-400 hover:underline disabled:text-gray-500 dark:disabled:text-gray-400 disabled:cursor-not-allowed transition-colors"
          >
            {resendCooldown > 0
              ? t('auth.otp_resend_in', { seconds: resendCooldown })
              : t('auth.resend')}
          </button>
        </div>
      </div>
    </div>
  );
}
