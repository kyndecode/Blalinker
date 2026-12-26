import { createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Restauration de la session terminée ? Faux tant que le renouvellement (cookie HttpOnly) d'un
 * visiteur revenant n'a pas répondu : jusqu'à 30-75 s quand le serveur gratuit se réveille.
 * Seules les routes protégées attendent ; les pages publiques s'affichent tout de suite.
 * Valeur par défaut « vrai » : un composant rendu hors de App (tests) n'attend rien.
 */
export const SessionReadyContext = createContext(true);

export function useSessionReady(): boolean {
  return useContext(SessionReadyContext);
}

/** Attente d'une route protégée pendant la restauration de la session (annoncée, traduite). */
export function SessionLoading() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div role="status" aria-label={t('app.session_loading')} className="flex flex-col items-center gap-3 text-sm text-gray-600 dark:text-gray-400">
        <span aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-2 border-green-700 border-t-transparent" />
        <span>{t('app.session_loading')}</span>
      </div>
    </div>
  );
}
