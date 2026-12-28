/**
 * Erreurs de l'API : une seule interprétation pour tout le site.
 *
 * Chaque erreur est classée (validation, identifiants, session expirée, permission, introuvable,
 * conflit, trop de tentatives, service indisponible, erreur serveur, réseau, délai) et reçoit un
 * message compréhensible, dans la langue du site, sans détail technique. Les erreurs de
 * validation gardent le détail par champ, pour être affichées à côté du champ concerné.
 *
 * Langue : le serveur répond en français. Le message vient d'abord du CODE renvoyé
 * (errors.codes.<CODE>, traduit) ; le texte du serveur n'est repris que sur le site français
 * (sauf pour les codes de SITE_TEXT_CODES, où le texte du site fait foi) ; sinon, message de la
 * catégorie (traduit). « Adresse ou numéro déjà utilisés » est rattaché
 * au champ concerné (e-mail, téléphone).
 */
import i18next from 'i18next';

export type ApiErrorKind =
  | 'validation' | 'auth' | 'session_expired' | 'forbidden' | 'not_found' | 'conflict'
  | 'rate_limit' | 'unavailable' | 'server' | 'network' | 'timeout' | 'business';

export interface ClassifiedApiError {
  kind: ApiErrorKind;
  status?: number;
  code?: string;
  message: string;
  /** Messages par champ (format serveur { champ: [messages] }), premier message de chaque champ. */
  fieldErrors: Record<string, string>;
  /** Vrai si le message est générique (aucun message précis du serveur). */
  generic: boolean;
}

/** Texte traduit ; repli français si les traductions ne sont pas chargées. */
function tr(key: string, fallback: string): string {
  const value = i18next.isInitialized ? i18next.t(key) : '';
  return value && value !== key ? value : fallback;
}

/** Langue du site (le français par défaut). */
function siteLanguage(): 'fr' | 'en' {
  const language = i18next.isInitialized ? (i18next.resolvedLanguage ?? i18next.language ?? 'fr') : 'fr';
  return language.toLowerCase().startsWith('en') ? 'en' : 'fr';
}

/**
 * Codes dont le texte du site fait foi, même sur le site français (E3) : le serveur n'y apporte
 * aucun détail, et le site emploie les mots de ses propres écrans (« sous-catégorie »…). Les
 * autres codes gardent le texte du serveur en français (il peut préciser une taille, un format).
 */
const SITE_TEXT_CODES = new Set(['SERVICE_ALREADY_EXISTS', 'SERVICE_CATEGORY_INACTIVE', 'CATEGORY_UNAVAILABLE', 'BOOKING_DATE_PASSED']);

/** Message traduit d'un code serveur connu, sinon undefined. */
function codeMessage(code: string | undefined): string | undefined {
  if (!code || !i18next.isInitialized) return undefined;
  const key = `errors.codes.${code}`;
  return i18next.exists(key) ? i18next.t(key) : undefined;
}

/** Doublon d'inscription ou de profil : champ concerné (code cible, ou message actuel du serveur). */
function duplicateField(code: string | undefined, serverMessage: string | undefined): 'email' | 'phone' | undefined {
  if (code === 'EMAIL_TAKEN') return 'email';
  if (code === 'PHONE_TAKEN') return 'phone';
  if (!serverMessage || !/d[ée]j[àa] utilis/i.test(serverMessage)) return undefined;
  if (/e-?mail/i.test(serverMessage)) return 'email';
  if (/t[ée]l[ée]phone|num[ée]ro/i.test(serverMessage)) return 'phone';
  return undefined;
}

/** Retire le sigle technique « OTP » d'un message du serveur (« le code OTP reçu » -> « le code reçu »). */
function withoutJargon(message: string): string {
  return message.replace(/\s*\bOTP\b/g, '');
}

/**
 * Message anglais par défaut de la bibliothèque de validation du serveur (zod), quand le schéma
 * ne donne pas de texte : « Too small: … », « Invalid input: … », « Required »…
 */
const DEFAULT_VALIDATION_MESSAGE = /^(Too (small|big)\b|Invalid\b|Unrecognized key|Expected\b|Required$|(String|Number|Array) must\b)/;
function isDefaultValidationMessage(message: string): boolean {
  return DEFAULT_VALIDATION_MESSAGE.test(message.trim());
}

function fieldErrorsOf(errors: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(errors)) {
    for (const item of errors as Array<{ path?: unknown; field?: unknown; message?: unknown }>) {
      const field = Array.isArray(item?.path) ? item.path.join('.') : typeof item?.field === 'string' ? item.field : 'root';
      if (typeof item?.message === 'string' && !out[field]) out[field] = withoutJargon(item.message);
    }
  } else if (errors && typeof errors === 'object') {
    for (const [field, list] of Object.entries(errors as Record<string, unknown>)) {
      const first = Array.isArray(list) ? list.find((x) => typeof x === 'string') : typeof list === 'string' ? list : undefined;
      if (typeof first === 'string' && first.trim()) out[field] = withoutJargon(first.trim());
    }
  }
  return out;
}

export function classifyApiError(error: unknown): ClassifiedApiError {
  const e = error as {
    response?: { status?: number; data?: { error?: unknown; errors?: unknown; code?: unknown } };
    code?: string;
    sessionExpired?: boolean;
  } | null;
  const status = e?.response?.status;
  const data = e?.response?.data ?? {};
  const code = typeof data.code === 'string' ? data.code : undefined;
  const french = siteLanguage() === 'fr';
  // Le sigle « OTP » n'est pas compris du public : « Code OTP incorrect » devient « Code incorrect ».
  const rawServerMessage = typeof data.error === 'string' && data.error.trim() ? withoutJargon(data.error.trim()) : undefined;
  // Texte du serveur (français) : seulement sur le site français.
  const serverMessage = french ? rawServerMessage : undefined;
  const rawFieldErrors = fieldErrorsOf(data.errors);
  // Site anglais : le serveur répond en français. Site français : un message anglais par défaut de
  // la validation (« Too small: expected number to be >0 ») n'est jamais montré tel quel.
  const fieldErrors: Record<string, string> = Object.fromEntries(Object.entries(rawFieldErrors).map(([field, message]) => [
    field,
    french && !isDefaultValidationMessage(message) ? message : tr('errors.field_invalid', 'Vérifiez ce champ.'),
  ]));
  const byCode = codeMessage(code);
  const base = { status, code, fieldErrors };
  const own = (kind: ApiErrorKind, message: string | undefined, key: string, fallback: string): ClassifiedApiError => {
    // Site français : le texte précis du serveur d'abord (il peut porter un détail), sinon
    // celui du code. Site anglais : le texte du code (le serveur répond en français).
    const precise = french && !(code && SITE_TEXT_CODES.has(code) && byCode) ? (message ?? byCode) : (byCode ?? message);
    return { ...base, kind, message: precise ?? tr(key, fallback), generic: !precise };
  };

  const duplicate = e?.response ? duplicateField(code, rawServerMessage) : undefined;
  if (duplicate) {
    const message = codeMessage(duplicate === 'email' ? 'EMAIL_TAKEN' : 'PHONE_TAKEN')
      ?? tr('errors.conflict', 'Les informations ont changé entre-temps. Rechargez la page puis réessayez.');
    return { status, code, kind: 'conflict', message, fieldErrors: { ...fieldErrors, [duplicate]: message }, generic: false };
  }

  if (!e?.response) {
    return e?.code === 'ECONNABORTED' || e?.code === 'ETIMEDOUT'
      ? own('timeout', undefined, 'errors.timeout', 'Le serveur met du temps à répondre. Réessayez dans un instant.')
      : own('network', undefined, 'errors.network', 'Connexion impossible. Vérifiez votre réseau puis réessayez.');
  }
  if (e.sessionExpired) return own('session_expired', undefined, 'errors.session_expired', 'Votre session a expiré. Veuillez vous reconnecter.');
  if (status === 400 || status === 422) {
    const firstField = Object.values(fieldErrors)[0];
    return own('validation', firstField ?? (serverMessage !== 'Données invalides' ? serverMessage : undefined), 'errors.validation', 'Certaines informations sont incorrectes. Corrigez les champs signalés.');
  }
  if (status === 401) return own('auth', serverMessage, 'errors.unauthorized', 'Identifiants incorrects.');
  if (status === 403) {
    return own('forbidden', serverMessage && serverMessage !== 'Permission insuffisante' ? serverMessage : undefined, 'errors.forbidden', "Vous n'avez pas l'autorisation d'effectuer cette action.");
  }
  if (status === 404) return own('not_found', serverMessage, 'errors.not_found_item', "Cet élément n'existe pas ou a été supprimé.");
  if (status === 409) return own('conflict', serverMessage, 'errors.conflict', 'Les informations ont changé entre-temps. Rechargez la page puis réessayez.');
  if (status === 429) return own('rate_limit', serverMessage, 'errors.rate_limit', 'Trop de tentatives. Patientez quelques minutes avant de réessayer.');
  if (status === 502 || status === 503 || status === 504) {
    return own('unavailable', status === 503 ? serverMessage : undefined, 'errors.unavailable', 'Le service est momentanément indisponible. Réessayez dans quelques instants.');
  }
  // 500 : le message du serveur n'est jamais affiché (il peut être technique).
  if (status !== undefined && status >= 500) return own('server', undefined, 'errors.server', 'Erreur du serveur. Réessayez dans quelques instants.');
  return own('business', serverMessage, 'errors.generic', 'Une erreur inattendue est survenue. Réessayez.');
}

/**
 * Message compréhensible pour une erreur de l'API. `fallback` remplace un message générique
 * (ex. « La demande n'a pas pu être envoyée. ») quand le serveur n'a rien précisé.
 */
export function getApiErrorMessage(error: unknown, fallback?: string): string {
  const c = classifyApiError(error);
  return c.generic && fallback && (c.kind === 'server' || c.kind === 'business') ? fallback : c.message;
}

/** Code métier renvoyé par l'API (ex. « BOOKING_STATUS_CONFLICT »). */
export function getApiErrorCode(error: unknown): string | undefined {
  const code = (error as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code;
  return typeof code === 'string' ? code : undefined;
}
