import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import i18next from 'i18next';
import { create } from 'zustand';
import { useAuthStore } from '../store/authStore';
import { endLocalSession } from './session';
import { setFlashNotice } from '../utils/flashNotice';

type RetryableRequestConfig = InternalAxiosRequestConfig & {
  _retry?: boolean;
  _networkRetryCount?: number;
  _fallbackRetryCount?: number;
  _slowTimer?: ReturnType<typeof setTimeout>;
  _slowFlagged?: boolean;
};

/**
 * Délais : le serveur (offre gratuite Render) met 30 à 40 s à se réveiller.
 * - Lectures, tant que le serveur n'a pas encore répondu pendant la visite : 60 s (un réveil
 *   complet tient dans un seul essai ; avant, l'essai était abandonné à 15 s puis rejoué) ;
 *   ensuite 15 s. Rejouées UNE fois sur panne réseau ou 5xx : c'est la seule couche de
 *   réessais (React Query ne rejoue plus rien), et une erreur 4xx n'est jamais rejouée.
 * - Écritures (connexion, envoi de code, réservation…) : 75 s, JAMAIS rejouées
 *   automatiquement : une connexion rejouée créait plusieurs codes OTP d'affilée.
 */
export const READ_TIMEOUT_MS = 15_000;
export const WAKE_TIMEOUT_MS = 60_000;
export const WRITE_TIMEOUT_MS = 75_000;
/** Au-delà de ce délai, l'interface indique que le serveur démarre. */
export const SLOW_REQUEST_NOTICE_MS = 6_000;

const NETWORK_RETRY_LIMIT = 1;
const NETWORK_RETRY_BASE_DELAY_MS = 800;
const ONLINE_WAIT_TIMEOUT_MS = 15_000;

/** Requête sans effet de bord : peut être rejouée sans risque. */
export function isIdempotentRequest(method: string | undefined): boolean {
  return ['get', 'head', 'options'].includes((method ?? 'get').toLowerCase());
}

/**
 * Faut-il fermer la session après l'échec du renouvellement ? Seulement si le serveur
 * a REFUSÉ la session (401/403). Une panne réseau, un délai dépassé ou une erreur 5xx
 * (serveur en réveil) ne déconnectent pas : l'utilisateur garde sa session.
 */
export function shouldLogoutAfterRefreshError(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return status === 401 || status === 403;
}

/**
 * État du serveur pendant la visite (avis « le serveur se réveille », ServerWakeNotice) :
 * - waking : une requête a dépassé 6 s ; l'avis reste affiché jusqu'à la PREMIÈRE réponse du
 *   serveur (plus de clignotement à chaque essai abandonné puis rejoué) ;
 * - failed : les essais ont échoué sans réponse (bouton « Réessayer ») ;
 * - awake : le serveur a répondu au moins une fois (délai de lecture court ensuite).
 */
interface ServerStatus {
  slowRequests: number;
  waking: boolean;
  wakingSince: number | null;
  failed: boolean;
  awake: boolean;
  add: () => void;
  remove: () => void;
  fail: () => void;
  markAwake: () => void;
}
export const useServerStatus = create<ServerStatus>((set) => ({
  slowRequests: 0,
  waking: false,
  wakingSince: null,
  failed: false,
  awake: false,
  add: () => set((s) => ({
    slowRequests: s.slowRequests + 1,
    waking: true,
    failed: false,
    wakingSince: s.waking && s.wakingSince ? s.wakingSince : Date.now(),
  })),
  remove: () => set((s) => ({ slowRequests: Math.max(0, s.slowRequests - 1) })),
  fail: () => set((s) => (s.waking ? { failed: true } : {})),
  markAwake: () => set({ awake: true, waking: false, wakingSince: null, failed: false, slowRequests: 0 }),
}));

function clearSlowTracking(config: RetryableRequestConfig | undefined) {
  if (!config) return;
  if (config._slowTimer) clearTimeout(config._slowTimer);
  config._slowTimer = undefined;
  if (config._slowFlagged) {
    config._slowFlagged = false;
    useServerStatus.getState().remove();
  }
}

function normalizeApiBaseUrl(rawBaseUrl: string | undefined): string {
  if (!rawBaseUrl) return '/api/v1';

  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '/api/v1';
  if (trimmed.startsWith('/')) return trimmed;

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  if (/\/api\/v\d+$/i.test(withProtocol)) return withProtocol;
  if (/\/api$/i.test(withProtocol)) return `${withProtocol}/v1`;

  return `${withProtocol}/api/v1`;
}

function getConfiguredApiBaseUrls(): string[] {
  const primary = normalizeApiBaseUrl(import.meta.env.VITE_API_URL as string | undefined);
  const rawFallbacks = (import.meta.env.VITE_API_FALLBACK_URLS as string | undefined) ?? '';

  const fallbackBases = rawFallbacks
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => normalizeApiBaseUrl(entry));

  return Array.from(new Set([primary, ...fallbackBases]));
}

const API_BASE_URLS = getConfiguredApiBaseUrls();
let activeBaseIndex = 0;

export function getActiveApiBaseUrl(): string {
  return API_BASE_URLS[activeBaseIndex] ?? API_BASE_URLS[0] ?? '/api/v1';
}

function hasFallbackBaseUrl(config: RetryableRequestConfig): boolean {
  const retries = config._fallbackRetryCount ?? 0;
  return retries < API_BASE_URLS.length - 1;
}

function switchToNextApiBaseUrl(config: RetryableRequestConfig): string {
  const nextIndex = Math.min(activeBaseIndex + 1, API_BASE_URLS.length - 1);
  activeBaseIndex = nextIndex;
  config._fallbackRetryCount = (config._fallbackRetryCount ?? 0) + 1;
  return getActiveApiBaseUrl();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isOfflineNow(): boolean {
  return typeof navigator !== 'undefined' && !navigator.onLine;
}

function waitForOnline(timeoutMs = ONLINE_WAIT_TIMEOUT_MS): Promise<void> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || navigator.onLine) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error('Network timeout while waiting for reconnection'));
    }, timeoutMs);

    const onOnline = () => {
      cleanup();
      resolve();
    };

    const cleanup = () => {
      window.clearTimeout(timeout);
      window.removeEventListener('online', onOnline);
    };

    window.addEventListener('online', onOnline, { once: true });
  });
}

function isTransientNetworkError(error: AxiosError): boolean {
  if (!error.response) return true;
  return error.response.status >= 500;
}

/**
 * En-têtes minimaux (PERF-03) : aucun en-tête personnalisé ni Content-Type sur une lecture
 * publique, pour une requête « simple » sans pré-vérification CORS (un aller-retour de moins
 * par appel). Content-Type est posé par axios quand la requête a un corps ; X-Auth-Mode
 * (cookie HttpOnly du renouvellement) n'est utile qu'aux routes /auth.
 */
export const api = axios.create({
  baseURL: getActiveApiBaseUrl(),
  timeout: READ_TIMEOUT_MS,
  withCredentials: true, // envoie/reçoit le cookie HttpOnly du refresh token
});

api.interceptors.request.use((config: RetryableRequestConfig) => {
  const token = useAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  if (/(^|\/)auth\//.test(config.url ?? '')) config.headers['X-Auth-Mode'] = 'cookie';
  config.baseURL = getActiveApiBaseUrl();
  if (!isIdempotentRequest(config.method) && config.timeout === READ_TIMEOUT_MS) {
    config.timeout = WRITE_TIMEOUT_MS;
  } else if (config.timeout === READ_TIMEOUT_MS && !useServerStatus.getState().awake) {
    config.timeout = WAKE_TIMEOUT_MS;
  }
  clearSlowTracking(config);
  config._slowTimer = setTimeout(() => {
    config._slowFlagged = true;
    useServerStatus.getState().add();
  }, SLOW_REQUEST_NOTICE_MS);
  return config;
});

/**
 * Routes publiques d'authentification : un 401 y signifie « identifiants ou code incorrects »,
 * jamais « session expirée ». Avant, un mauvais mot de passe déclenchait un renouvellement de
 * session, dont l'échec remplaçait le vrai message par « Refresh token manquant ».
 */
const PUBLIC_AUTH_PATHS = [
  '/auth/login', '/auth/register', '/auth/verify-otp', '/auth/resend-otp', '/auth/google',
  '/auth/forgot-password', '/auth/reset-password', '/auth/refresh-token', '/auth/logout',
];
export function isPublicAuthRequest(url: string | undefined): boolean {
  return PUBLIC_AUTH_PATHS.some((p) => (url ?? '').includes(p));
}

let refreshInFlight: Promise<string> | null = null;

function postRefresh(): Promise<string> {
  return axios.post(
    `${getActiveApiBaseUrl()}/auth/refresh-token`,
    {},
    // Le refresh token est dans un cookie HttpOnly : envoyé automatiquement grâce à
    // withCredentials, sans être accessible au JavaScript.
    { withCredentials: true, timeout: WRITE_TIMEOUT_MS, headers: { 'X-Auth-Mode': 'cookie' } },
  ).then(({ data }) => {
    if (!data?.accessToken) throw Object.assign(new Error('Session invalide'), { response: { status: 401, data: {} } });
    return data.accessToken as string;
  });
}

/**
 * Renouvelle le jeton d'accès. UNE seule requête à la fois pour tout le site (démarrage de la
 * page, requêtes simultanées en 401) : deux renouvellements parallèles avec le même cookie
 * faisaient échouer l'un d'eux, et cet échec fermait la session que l'autre venait de restaurer.
 * Course avec un autre onglet (409) : le cookie a déjà été remplacé, un nouvel essai suffit.
 */
export function refreshAccessToken(): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = postRefresh()
      .catch(async (error) => {
        if ((error as AxiosError)?.response?.status !== 409) throw error;
        await delay(300);
        return postRefresh();
      })
      .then((token) => {
        // Déconnexion pendant le renouvellement : ne pas réinstaller la session dans le navigateur,
        // et fermer côté serveur celle que ce renouvellement vient d'ouvrir (avant : l'utilisateur
        // se retrouvait connecté après avoir cliqué sur « Se déconnecter »).
        if (!useAuthStore.getState().user) {
          void axios.post(`${getActiveApiBaseUrl()}/auth/logout`, {}, {
            withCredentials: true,
            timeout: WRITE_TIMEOUT_MS,
            headers: { 'X-Auth-Mode': 'cookie', Authorization: `Bearer ${token}` },
          }).catch(() => { /* fermeture au mieux : le jeton d'accès expire de toute façon */ });
          throw Object.assign(new Error('Session terminée'), { response: { status: 401, data: { code: 'SESSION_CLOSED' } } });
        }
        useAuthStore.getState().setTokens(token);
        return token;
      })
      .finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

/** Session refusée par le serveur : fin de session locale et message à l'écran de connexion. */
function endExpiredSession(messageKey = 'errors.session_expired') {
  if (useAuthStore.getState().isAuthenticated || useAuthStore.getState().user) {
    setFlashNotice(i18next.t(messageKey));
  }
  endLocalSession();
}

/** Le serveur a répondu (succès ou erreur HTTP hors passerelle) : il est réveillé. */
function noteServerAnswer(status: number | undefined) {
  if (status !== undefined && status !== 502 && status !== 503 && status !== 504) useServerStatus.getState().markAwake();
}

api.interceptors.response.use(
  (response) => {
    clearSlowTracking(response.config as RetryableRequestConfig);
    noteServerAnswer(response.status);
    return response;
  },
  async (error: AxiosError) => {
    const originalRequest = (error.config ?? {}) as RetryableRequestConfig;
    clearSlowTracking(originalRequest);
    // Requête annulée par l'interface (page quittée) : ni nouvel essai, ni avis d'échec.
    if (axios.isCancel(error)) return Promise.reject(error);
    noteServerAnswer(error.response?.status);
    const requestUrl = originalRequest.url ?? '';
    const isRefreshRequest = requestUrl.includes('/auth/refresh-token');

    // Compte suspendu ou banni pendant la session : fin de session immédiate (tous les onglets).
    const code = (error.response?.data as { code?: string } | undefined)?.code;
    if (error.response?.status === 403 && (code === 'ACCOUNT_SUSPENDED' || code === 'ACCOUNT_BANNED')) {
      if (useAuthStore.getState().isAuthenticated) endLocalSession();
      return Promise.reject(error);
    }

    // Session révoquée par le serveur (déconnexion forcée, suspension, mot de passe réinitialisé…) :
    // aucun renouvellement, fin de session immédiate ; les pages privées renvoient à la connexion.
    if (error.response?.status === 401 && code === 'SESSION_REVOKED' && !isPublicAuthRequest(requestUrl)) {
      endExpiredSession('errors.codes.SESSION_REVOKED');
      return Promise.reject(Object.assign(error, { sessionExpired: true }));
    }

    // 401 sur une route protégée, pour un utilisateur qui a une session : renouvellement puis
    // nouvel essai. Jamais sur une route publique d'authentification (mauvais mot de passe).
    if (
      error.response?.status === 401 && !originalRequest._retry && !isRefreshRequest
      && !isPublicAuthRequest(requestUrl) && useAuthStore.getState().user
    ) {
      originalRequest._retry = true;
      try {
        const token = await refreshAccessToken();
        originalRequest.headers.Authorization = `Bearer ${token}`;
        originalRequest.baseURL = getActiveApiBaseUrl();
        return api(originalRequest);
      } catch (refreshError) {
        // Session refusée par le serveur → déconnexion avec message ; panne passagère → session conservée.
        if (shouldLogoutAfterRefreshError(refreshError)) {
          endExpiredSession();
          return Promise.reject(Object.assign(error, { sessionExpired: true }));
        }
        return Promise.reject(refreshError);
      }
    }

    // Une écriture n'est jamais rejouée automatiquement (risque de doublon : codes, réservations…).
    if (!isTransientNetworkError(error) || isRefreshRequest || !isIdempotentRequest(originalRequest.method)) {
      if (isTransientNetworkError(error)) useServerStatus.getState().fail();
      return Promise.reject(error);
    }

    if (isOfflineNow()) {
      try {
        await waitForOnline();
      } catch {
        return Promise.reject(error);
      }
    }

    const networkRetryCount = originalRequest._networkRetryCount ?? 0;
    if (networkRetryCount < NETWORK_RETRY_LIMIT) {
      originalRequest._networkRetryCount = networkRetryCount + 1;
      await delay(NETWORK_RETRY_BASE_DELAY_MS * (networkRetryCount + 1));
      originalRequest.baseURL = getActiveApiBaseUrl();
      return api(originalRequest);
    }

    if (hasFallbackBaseUrl(originalRequest)) {
      const nextBaseUrl = switchToNextApiBaseUrl(originalRequest);
      originalRequest.baseURL = nextBaseUrl;
      originalRequest._networkRetryCount = 0;
      return api(originalRequest);
    }

    // Essais épuisés sans réponse du serveur : l'avis de réveil propose « Réessayer ».
    useServerStatus.getState().fail();
    return Promise.reject(error);
  }
);

export default api;
