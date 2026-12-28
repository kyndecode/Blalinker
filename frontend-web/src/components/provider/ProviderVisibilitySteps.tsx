import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, Circle, Clock } from 'lucide-react';
import api from '../../services/api';

type StepState = 'done' | 'todo' | 'in_progress' | 'rejected';

interface ProviderMe {
  profile?: {
    latitude?: number | string | null;
    longitude?: number | string | null;
    /** État de la pièce d'identité (serveur, phase 3) : absent sur une API plus ancienne. */
    kycStatus?: 'none' | 'pending' | 'rejected' | 'verified' | null;
    idRejectionReason?: string | null;
  } | null;
}

const STATE_STYLE: Record<StepState, { Icon: typeof Circle; icon: string; labelKey: string }> = {
  done: { Icon: CheckCircle2, icon: 'text-green-700 dark:text-green-400', labelKey: 'dashboard.step_done' },
  todo: { Icon: Circle, icon: 'text-gray-500 dark:text-gray-400', labelKey: 'dashboard.step_todo' },
  in_progress: { Icon: Clock, icon: 'text-blue-700 dark:text-blue-300', labelKey: 'dashboard.step_in_progress' },
  rejected: { Icon: AlertTriangle, icon: 'text-red-700 dark:text-red-400', labelKey: 'dashboard.step_todo' },
};

/**
 * Étapes restantes pour qu'un prestataire apparaisse dans la recherche : position, au moins un
 * service actif, pièce d'identité validée. Chaque étape porte une icône ET un texte d'état (le
 * sens ne dépend jamais de la seule couleur). Rien n'est affiché quand tout est fait.
 */
export default function ProviderVisibilitySteps({ verified }: { verified: boolean }) {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ['provider-visibility'],
    queryFn: async () => {
      const [profileRes, servicesRes] = await Promise.all([api.get('/providers/me/profile'), api.get('/providers/me/services')]);
      return {
        me: (profileRes.data ?? {}) as ProviderMe,
        services: (Array.isArray(servicesRes.data?.data) ? servicesRes.data.data : []) as Array<{ isActive?: boolean }>,
      };
    },
    staleTime: 60_000,
  });
  if (!data) return null;

  const profile = data.me.profile ?? {};
  const kyc = profile.kycStatus;
  const identity: StepState = verified || kyc === 'verified' ? 'done' : kyc === 'pending' ? 'in_progress' : kyc === 'rejected' ? 'rejected' : 'todo';
  const steps: Array<{ key: string; state: StepState; label: string; detail?: string }> = [
    { key: 'location', state: profile.latitude != null && profile.longitude != null ? 'done' : 'todo', label: t('dashboard.step_location') },
    { key: 'service', state: data.services.some((s) => s.isActive !== false) ? 'done' : 'todo', label: t('dashboard.step_service') },
    {
      key: 'identity',
      state: identity,
      label: t(identity === 'in_progress' ? 'dashboard.step_identity_pending' : identity === 'rejected' ? 'dashboard.step_identity_rejected' : 'dashboard.step_identity'),
      detail: identity === 'rejected' && profile.idRejectionReason ? t('dashboard.step_identity_reason', { reason: profile.idRejectionReason }) : undefined,
    },
  ];
  if (steps.every((step) => step.state === 'done')) return null;

  return (
    <section aria-labelledby="visibility-title" className="mb-8 rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-5">
      <h2 id="visibility-title" className="text-base font-semibold text-gray-900 dark:text-white">{t('dashboard.visibility_title')}</h2>
      <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">{t('dashboard.visibility_intro')}</p>
      <ol className="mt-3 space-y-2">
        {steps.map(({ key, state, label, detail }) => {
          const { Icon, icon, labelKey } = STATE_STYLE[state];
          return (
            <li key={key} className="flex items-start gap-2 text-sm">
              <Icon aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 ${icon}`} />
              <span className="min-w-0 flex-1 text-gray-800 dark:text-gray-200">
                {label}
                {detail && <span className="block text-xs text-gray-600 dark:text-gray-400">{detail}</span>}
              </span>
              <span className="shrink-0 rounded-full bg-white dark:bg-gray-900 px-2 py-0.5 text-xs font-medium text-gray-700 dark:text-gray-300">{t(labelKey)}</span>
            </li>
          );
        })}
      </ol>
      <Link to="/profile" className="btn-primary mt-4 inline-flex text-sm">{t('dashboard.visibility_cta')}</Link>
    </section>
  );
}
