/**
 * Textes de l'écran de connexion liés à l'attente du serveur et à l'envoi des codes.
 * Les deux langues ont exactement les mêmes clés et les mêmes variables ({time}, {seconds}).
 * Langue : préférence enregistrée (`bla_admin_lang`), sinon attribut `lang` du document
 * (français par défaut, comme le reste de l'administration).
 */
export type LoginLang = 'fr' | 'en';

export const LOGIN_TEXTS = {
  fr: {
    submit: 'Se connecter',
    submitting: 'Connexion en cours…',
    verify: 'Vérifier le code',
    verifying: 'Vérification…',
    sending: 'Envoi en cours…',
    resend: 'Renvoyer un code',
    resendIn: 'Renvoyer un code (dans {seconds} s)',
    serverWaking: "Le serveur démarre, cela peut prendre jusqu'à une minute. Ne recliquez pas : un nouveau clic enverrait un nouveau code.",
    onlyLatestValid: 'Si vous avez reçu plusieurs e-mails, seul le code du plus récent est valide (10 minutes).',
    lastCodeSentAt: 'Dernier code envoyé à {time} (heure locale de cet appareil).',
    subtitle: 'Accès réservé aux administrateurs',
    emailLabel: 'Email administrateur',
    emailPlaceholder: 'vous@exemple.com',
    passwordLabel: 'Mot de passe',
    footer: 'BLA Admin - Accès non autorisé interdit',
    emailRequired: 'Saisissez votre adresse e-mail.',
    emailInvalid: 'Veuillez saisir une adresse e-mail valide.',
    passwordRequired: 'Saisissez votre mot de passe.',
    offline: 'Pas de connexion Internet. Vérifiez votre réseau.',
    serverNotReady: 'Le serveur ne répond pas encore (démarrage en cours). Réessayez dans une minute.',
    apiUnreachable: "Impossible de joindre l'API. Vérifiez votre connexion puis réessayez.",
    invalidCredentials: 'Identifiants incorrects',
    sessionIncomplete: 'Session incomplète: tokens manquants',
    notAdmin: 'Accès refusé - compte non administrateur',
    codeUnavailable: 'OTP admin indisponible. Réessayez.',
    codeSentInfo: 'Code envoyé à {email}. Valable 10 minutes.',
    codeSentTo: 'Code envoyé sur {email}',
    totpTitle: "Code de votre application d'authentification",
    totpHint: 'Google Authenticator ou Microsoft Authenticator : 6 chiffres.',
    emailCodeTitle: 'Code OTP administrateur (6 chiffres)',
    recoveryTitle: 'Code de récupération (XXXXX-XXXXX)',
    recoveryLabel: 'Code de récupération',
    codeLabel: 'Code à 6 chiffres',
    checkSpam: 'Pensez à vérifier les courriers indésirables.',
    latestEmailOnly: 'Seul le code du plus récent e-mail est valide.',
    noAppAccess: "Je n'ai pas accès à mon application d'authentification",
    noAppAccessWait: "Je n'ai pas accès à mon application d'authentification (patientez {seconds} s)",
    useRecovery: 'Utiliser un code de récupération',
    useApp: "Utiliser l'application d'authentification",
    backToLogin: 'Retour à la connexion',
  },
  en: {
    submit: 'Sign in',
    submitting: 'Signing in…',
    verify: 'Verify the code',
    verifying: 'Verifying…',
    sending: 'Sending…',
    resend: 'Send a new code',
    resendIn: 'Send a new code (in {seconds} s)',
    serverWaking: 'The server is starting, this can take up to a minute. Please do not click again: a new click would send a new code.',
    onlyLatestValid: 'If you received several emails, only the code in the most recent one is valid (10 minutes).',
    lastCodeSentAt: 'Last code sent at {time} (local time on this device).',
    subtitle: 'Restricted to administrators',
    emailLabel: 'Administrator email',
    emailPlaceholder: 'you@example.com',
    passwordLabel: 'Password',
    footer: 'BLA Admin - Unauthorized access is prohibited',
    emailRequired: 'Enter your email address.',
    emailInvalid: 'Enter a valid email address.',
    passwordRequired: 'Enter your password.',
    offline: 'No Internet connection. Check your network.',
    serverNotReady: 'The server is not responding yet (starting up). Try again in a minute.',
    apiUnreachable: 'Cannot reach the server. Check your connection and try again.',
    invalidCredentials: 'Incorrect email or password.',
    sessionIncomplete: 'Incomplete session: please sign in again.',
    notAdmin: 'Access denied: this is not an administrator account.',
    codeUnavailable: 'Verification code unavailable. Try again.',
    codeSentInfo: 'Code sent to {email}. Valid for 10 minutes.',
    codeSentTo: 'Code sent to {email}',
    totpTitle: 'Code from your authenticator app',
    totpHint: 'Google Authenticator or Microsoft Authenticator: 6 digits.',
    emailCodeTitle: 'Verification code (6 digits)',
    recoveryTitle: 'Recovery code (XXXXX-XXXXX)',
    recoveryLabel: 'Recovery code',
    codeLabel: '6-digit code',
    checkSpam: 'Remember to check your spam folder.',
    latestEmailOnly: 'Only the code in the most recent email is valid.',
    noAppAccess: 'I cannot access my authenticator app',
    noAppAccessWait: 'I cannot access my authenticator app (wait {seconds} s)',
    useRecovery: 'Use a recovery code',
    useApp: 'Use the authenticator app',
    backToLogin: 'Back to sign in',
  },
} as const satisfies Record<LoginLang, Record<string, string>>;

export type LoginTextKey = keyof typeof LOGIN_TEXTS.fr;

export const ADMIN_LANG_KEY = 'bla_admin_lang';

export function resolveLoginLang(): LoginLang {
  try {
    const stored = localStorage.getItem(ADMIN_LANG_KEY);
    if (stored === 'fr' || stored === 'en') return stored;
  } catch {
    // stockage indisponible : on retombe sur la langue du document
  }
  const docLang = typeof document !== 'undefined' ? document.documentElement.lang.toLowerCase() : '';
  return docLang.startsWith('en') ? 'en' : 'fr';
}

/** Texte traduit, avec remplacement des variables `{nom}`. */
export function loginText(lang: LoginLang, key: LoginTextKey, vars: Record<string, string | number> = {}): string {
  return LOGIN_TEXTS[lang][key].replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match);
}

/**
 * Messages français connus du serveur (connexion, second facteur, fin de session) et leur
 * traduction anglaise : l'écran anglais n'affiche jamais un message français.
 */
const SERVER_MESSAGES_EN: Record<string, string> = {
  'Identifiants incorrects': 'Incorrect email or password.',
  'Votre compte a été suspendu.': 'Your account has been suspended.',
  'Votre compte est temporairement suspendu. Contactez le support.': 'Your account is temporarily suspended. Contact support.',
  'Compte non vérifié. Validez le code OTP reçu pour activer votre compte.': 'Account not verified. Enter the code you received to activate it.',
  'Compte temporairement verrouillé.': 'Account temporarily locked. Try again later.',
  'Compte inactif.': 'Inactive account.',
  'Session MFA expirée': 'Verification session expired. Please sign in again.',
  'Session expirée : reconnectez-vous.': 'Session expired: please sign in again.',
  'Votre session a expiré. Veuillez vous reconnecter.': 'Your session has expired. Please sign in again.',
  'Votre session a été fermée. Veuillez vous reconnecter.': 'Your session was closed. Please sign in again.',
  'Session terminée. Veuillez vous reconnecter.': 'Session ended. Please sign in again.',
  'Trop de tentatives. Reconnectez-vous.': 'Too many attempts. Please sign in again.',
  'Trop de tentatives. Demandez un nouveau code.': 'Too many attempts. Request a new code.',
  'Trop de tentatives. Réessayez dans quelques minutes.': 'Too many attempts. Try again in a few minutes.',
  'Code incorrect ou déjà utilisé.': 'Incorrect or already used code.',
  'Code invalide ou expiré.': 'Invalid or expired code.',
  'Code OTP expiré ou introuvable': 'Code expired or not found. Request a new one.',
  'Code OTP incorrect': 'Incorrect code.',
  "Demandez d'abord un code par e-mail.": 'Request a code by email first.',
  'Méthode de vérification non disponible pour ce compte.': 'This verification method is not available for this account.',
  'Secours par e-mail non disponible pour ce compte.': 'Email backup is not available for this account.',
  'Accès refusé - compte non administrateur': 'Access denied: this is not an administrator account.',
  'Session incomplète: tokens manquants': 'Incomplete session: please sign in again.',
  'OTP admin indisponible. Réessayez.': 'Verification code unavailable. Try again.',
};

const LOCKED_FR = /^Compte temporairement verrouillé\. Réessayez dans (\d+) minutes\.$/;

/** Repli anglais selon le statut HTTP quand le message du serveur est inconnu. */
function fallbackByStatus(status: number | undefined): string {
  if (status === 401) return 'Incorrect email or password.';
  if (status === 403) return 'Access denied for this account. Contact support.';
  if (status === 423) return 'Account temporarily locked. Try again later.';
  if (status === 429) return 'Too many attempts. Try again in a few minutes.';
  if (status === 400 || status === 409 || status === 422) return 'The information entered is not valid. Check it and try again.';
  if (status !== undefined && status >= 500) return 'Server error. Try again in a moment.';
  return 'Something went wrong. Try again.';
}

/** Message du serveur dans la langue de l'écran (français : inchangé). */
export function translateServerMessage(message: string, lang: LoginLang, status?: number): string {
  if (lang === 'fr') return message;
  const known = SERVER_MESSAGES_EN[message.trim()];
  if (known) return known;
  const locked = LOCKED_FR.exec(message.trim());
  if (locked) return `Account temporarily locked. Try again in ${locked[1]} minutes.`;
  return fallbackByStatus(status);
}

/** Heure locale courte (ex. 14:32) pour repérer le bon e-mail dans la messagerie. */
export function formatSentTime(date: Date, lang: LoginLang): string {
  return date.toLocaleTimeString(lang === 'en' ? 'en-GB' : 'fr-FR', { hour: '2-digit', minute: '2-digit' });
}
