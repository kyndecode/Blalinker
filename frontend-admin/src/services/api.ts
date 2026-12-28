import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { useAdminAuthStore } from '../store/adminAuthStore';
import { setAdminSessionNotice } from './sessionNotice';

type RetryableRequestConfig = InternalAxiosRequestConfig & {
  _networkRetryCount?: number;
  _fallbackRetryCount?: number;
  _retry?: boolean;
};

let refreshPromise: Promise<string> | null = null;

const NETWORK_RETRY_LIMIT = 2;
const NETWORK_RETRY_BASE_DELAY_MS = 800;
const ONLINE_WAIT_TIMEOUT_MS = 15_000;

/** Délai des lectures (rejouées automatiquement en cas d'erreur transitoire). */
export const READ_TIMEOUT_MS = 15_000;
/**
 * Délai des écritures (jamais rejouées). Assez long pour couvrir le réveil
 * d'un service Render en offre gratuite (environ une minute) : abandonner
 * plus tôt ferait croire à un échec alors que le serveur traite la requête
 * (par exemple l'envoi d'un code OTP).
 */
export const WRITE_TIMEOUT_MS = 75_000;

const IDEMPOTENT_METHODS = new Set(['get', 'head', 'options']);

/** Seules les requêtes sans effet de bord peuvent être rejouées sans risque. */
/** Déconnexion uniquement si le serveur refuse la session (401/403), jamais sur une panne passagère. */
export function shouldLogoutAfterRefreshError(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return status === 401 || status === 403;
}

export function isIdempotentRequest(method: string | undefined): boolean {
  return IDEMPOTENT_METHODS.has((method ?? 'get').toLowerCase());
}

const AUTH_ENTRY_PATHS = [
  '/auth/login',
  '/auth/login/verify-mfa',
  '/auth/login/mfa/email',
  '/auth/refresh-token',
  '/auth/forgot-password',
  '/auth/reset-password',
];

/**
 * Requêtes d'ouverture de session : un 401 y signifie « identifiants ou code
 * invalides » et doit être affiché à l'utilisateur, pas déclencher une
 * déconnexion ni un rechargement de la page.
 */
export function isAuthEntryRequest(url: string | undefined): boolean {
  const path = (url ?? '').split('?')[0].replace(/\/+$/, '');
  return AUTH_ENTRY_PATHS.some((entry) => path === entry || path.endsWith(entry));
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
 * Jeton de renouvellement : cookie HttpOnly « bla_admin_refresh » posé par l'API (mode cookie),
 * illisible par le JavaScript de la page. Avant : conservé 30 jours dans le localStorage, où un
 * script injecté pouvait le lire.
 */
const COOKIE_MODE_HEADERS = { 'X-Admin-Request': '1', 'X-Auth-Mode': 'cookie' } as const;

export const SESSION_EXPIRED_NOTICE = 'Votre session a expiré. Veuillez vous reconnecter.';
export const SESSION_CLOSED_NOTICE = 'Votre session a été fermée. Veuillez vous reconnecter.';
/** Compte suspendu ou banni pendant la session (réponse 403 du serveur). */
const ACCOUNT_BLOCKED_CODES = new Set(['ACCOUNT_SUSPENDED', 'ACCOUNT_BANNED']);

function errorCode(error: unknown): string | undefined {
  const code = (error as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code;
  return typeof code === 'string' ? code : undefined;
}

let redirectingToLogin = false;

/** Rechargement vers /login en cours : l'interface ne doit plus afficher la connexion entre-temps. */
export function isRedirectingToLogin(): boolean {
  return redirectingToLogin;
}

/**
 * Fin de session locale (jeton en mémoire effacé) et retour à la connexion, avec l'explication
 * affichée une fois sur l'écran de connexion (seulement si une session existait).
 * Avant : l'écran de connexion s'affichait une première fois (et consommait l'explication) juste
 * avant le rechargement, qui arrivait donc sur une page de connexion sans message.
 */
export function endAdminSession(notice: string = SESSION_EXPIRED_NOTICE): void {
  const { user, logout } = useAdminAuthStore.getState();
  const reload = typeof window !== 'undefined' && window.location.pathname !== '/login';
  if (reload) redirectingToLogin = true;
  if (user) setAdminSessionNotice(notice);
  logout();
  if (reload) window.location.href = '/login';
}

function postRefresh(legacyRefreshToken: string | null): Promise<string> {
  return axios.post(
    `${getActiveApiBaseUrl()}/auth/refresh-token`,
    // Ancien jeton encore stocké (version précédente) : envoyé une dernière fois, la réponse le
    // remplace par le cookie. Sinon, corps vide : le cookie suffit.
    legacyRefreshToken ? { refreshToken: legacyRefreshToken } : {},
    { headers: COOKIE_MODE_HEADERS, withCredentials: true, timeout: WRITE_TIMEOUT_MS },
  ).then(({ data }) => {
    if (!data?.accessToken) {
      throw Object.assign(new Error('Session expirée'), { response: { status: 401 } });
    }
    return data.accessToken as string;
  });
}

/**
 * Renouvelle le jeton d'accès par le cookie HttpOnly. UNE seule requête à la fois (requêtes
 * simultanées en 401, rétablissement au chargement). Course avec un autre onglet (409) : le
 * cookie vient d'être remplacé, un nouvel essai suffit.
 */
export function refreshAdminSession(): Promise<string> {
  if (!refreshPromise) {
    const { refreshToken } = useAdminAuthStore.getState();
    refreshPromise = postRefresh(refreshToken)
      .catch(async (error) => {
        if ((error as AxiosError)?.response?.status !== 409) throw error;
        await delay(300);
        return postRefresh(null);
      })
      .then((accessToken) => {
        const { user, setTokens } = useAdminAuthStore.getState();
        // Déconnexion pendant le renouvellement : la session n'est pas réinstallée et celle que ce
        // renouvellement vient d'ouvrir est fermée côté serveur (avant : retour connecté après
        // avoir cliqué sur « Déconnexion »).
        if (!user) {
          void axios.post(`${getActiveApiBaseUrl()}/auth/logout`, {}, {
            timeout: WRITE_TIMEOUT_MS,
            withCredentials: true,
            headers: { ...COOKIE_MODE_HEADERS, Authorization: `Bearer ${accessToken}` },
          }).catch(() => { /* fermeture au mieux */ });
          throw Object.assign(new Error('Session terminée'), { response: { status: 401 } });
        }
        setTokens(accessToken, null, user);
        return accessToken;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

/**
 * Au chargement de l'administration : utilisateur connu mais aucun jeton en mémoire (le jeton
 * n'est plus stocké) -> jeton redemandé par le cookie. Refus du serveur -> connexion ;
 * serveur injoignable -> session conservée, la prochaine requête réessaiera.
 */
export async function restoreAdminSession(): Promise<void> {
  const { user, accessToken } = useAdminAuthStore.getState();
  if (!user || accessToken) return;
  try {
    await refreshAdminSession();
  } catch (error) {
    if (shouldLogoutAfterRefreshError(error)) endAdminSession(SESSION_EXPIRED_NOTICE);
  }
}

const api = axios.create({
  baseURL: getActiveApiBaseUrl(),
  timeout: READ_TIMEOUT_MS,
  withCredentials: true,
});

api.interceptors.request.use((config: RetryableRequestConfig) => {
  const token = useAdminAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  config.headers['X-Admin-Request'] = '1';
  config.headers['X-Auth-Mode'] = 'cookie';
  config.baseURL = getActiveApiBaseUrl();
  if (!isIdempotentRequest(config.method) && config.timeout === READ_TIMEOUT_MS) {
    config.timeout = WRITE_TIMEOUT_MS;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const originalRequest = (error.config ?? {}) as RetryableRequestConfig;

    const requestUrl = originalRequest.url ?? '';

    // Échec de connexion, code MFA expiré, etc. : on laisse l'écran afficher
    // le message du serveur (auparavant : déconnexion + rechargement silencieux).
    if (isAuthEntryRequest(requestUrl)) {
      return Promise.reject(error);
    }

    // Session fermée par le serveur (déconnexion forcée, mot de passe réinitialisé, membre retiré) :
    // aucun renouvellement, retour immédiat à la connexion (A-D13 ; avant : jusqu'à 15 minutes).
    if (error.response?.status === 401 && errorCode(error) === 'SESSION_REVOKED') {
      endAdminSession(SESSION_CLOSED_NOTICE);
      return Promise.reject(error);
    }
    // Compte suspendu ou banni pendant la session : même chose, avec le motif du serveur.
    if (error.response?.status === 403 && ACCOUNT_BLOCKED_CODES.has(errorCode(error) ?? '')) {
      const serverMessage = (error.response.data as { error?: unknown } | undefined)?.error;
      endAdminSession(typeof serverMessage === 'string' && serverMessage.trim() ? serverMessage : SESSION_CLOSED_NOTICE);
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;
      const { user } = useAdminAuthStore.getState();

      if (!user) {
        endAdminSession();
        return Promise.reject(error);
      }

      // Plusieurs requêtes expirées en même temps (ex. tableau de bord) : un seul
      // renouvellement, partagé ; les autres l'attendent au lieu de déconnecter.
      try {
        const accessToken = await refreshAdminSession();
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        originalRequest.baseURL = getActiveApiBaseUrl();
        return api(originalRequest);
      } catch (refreshError) {
        // Session refusée (401/403) → déconnexion ; serveur en réveil ou réseau coupé → session conservée.
        if (shouldLogoutAfterRefreshError(refreshError)) endAdminSession();
        return Promise.reject(refreshError);
      }
    }

    // Une écriture (POST/PUT/PATCH/DELETE) n'est jamais rejouée : le serveur a
    // pu la traiter (ex. connexion → un nouvel OTP par tentative, seul le
    // dernier code reçu restant valide).
    if (!isTransientNetworkError(error) || !isIdempotentRequest(originalRequest.method)) {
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

    return Promise.reject(error);
  }
);

export default api;