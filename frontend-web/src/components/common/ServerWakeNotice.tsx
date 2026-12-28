import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, LoaderCircle, RefreshCw } from 'lucide-react';
import { useServerStatus } from '../../services/api';
import { queryClient } from '../../services/queryClient';

/** Au-delà de ce délai, l'avis explique que le serveur gratuit se réveille (30 à 40 s). */
const WAKING_EXPLAIN_MS = 20_000;

/**
 * Avis de réveil du serveur (UX-08, PERF-04, E2E-16).
 * - Superposé en bas de l'écran (position fixe) : aucun décalage de la page à son apparition.
 * - Affiché après 6 s d'attente, puis jusqu'à la PREMIÈRE réponse du serveur : il ne
 *   disparaît plus entre deux essais (clignotement).
 * - Après 20 s : explication du réveil ; après l'échec des essais : bouton « Réessayer ».
 */
export default function ServerWakeNotice() {
  const { t } = useTranslation();
  const waking = useServerStatus((s) => s.waking);
  const wakingSince = useServerStatus((s) => s.wakingSince);
  const failed = useServerStatus((s) => s.failed);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!waking || failed) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waking, failed]);

  if (!waking) return null;

  const explain = wakingSince !== null && now - wakingSince >= WAKING_EXPLAIN_MS;
  const message = failed ? t('app.wake_failed') : explain ? t('app.server_waking') : t('app.wake_connecting');

  const retry = () => {
    useServerStatus.setState({ waking: false, wakingSince: null, failed: false });
    void queryClient.refetchQueries({ type: 'active' });
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-lg dark:border-amber-800 dark:bg-gray-900 dark:text-amber-100"
    >
      {failed ? (
        <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      ) : (
        <LoaderCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 motion-safe:animate-spin" />
      )}
      <div className="min-w-0 flex-1">
        <p>{message}</p>
        {failed && (
          <button
            type="button"
            onClick={retry}
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-green-700 px-3 py-1.5 font-semibold text-white hover:bg-green-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2"
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            {t('app.wake_retry')}
          </button>
        )}
      </div>
    </div>
  );
}
