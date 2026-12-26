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

/** Heure locale courte (ex. 14:32) pour repérer le bon e-mail dans la messagerie. */
export function formatSentTime(date: Date, lang: LoginLang): string {
  return date.toLocaleTimeString(lang === 'en' ? 'en-GB' : 'fr-FR', { hour: '2-digit', minute: '2-digit' });
}
