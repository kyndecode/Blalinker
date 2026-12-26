type GoogleCredentialResponse = {
  credential?: string;
};

type PromptMomentNotification = {
  isNotDisplayed?: () => boolean;
  isSkippedMoment?: () => boolean;
  getNotDisplayedReason?: () => string;
  getSkippedReason?: () => string;
};

type GoogleAccountsId = {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
  }) => void;
  prompt: (listener?: (notification: PromptMomentNotification) => void) => void;
  cancel: () => void;
};

declare global {
  interface Window {
    google?: {
      accounts: {
        id: GoogleAccountsId;
      };
    };
  }
}

const GOOGLE_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

/** Échec de la connexion Google, avec une raison traduisible (le détail technique reste en anglais, pour le journal). */
export type GoogleSignInFailure = 'unavailable' | 'timeout' | 'cancelled' | 'no_credential';
export class GoogleSignInError extends Error {
  constructor(public readonly reason: GoogleSignInFailure, detail: string) {
    super(detail);
    this.name = 'GoogleSignInError';
  }
}

/** Clé de traduction du message à afficher pour une erreur de connexion Google. */
export function googleErrorKey(error: unknown): string {
  if (!(error instanceof GoogleSignInError)) return 'errors.generic';
  return {
    unavailable: 'auth.google_unavailable',
    timeout: 'auth.google_error_timeout',
    cancelled: 'auth.google_error_cancelled',
    no_credential: 'auth.google_error_no_credential',
  }[error.reason];
}

let loadScriptPromise: Promise<void> | null = null;

function loadGoogleScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new GoogleSignInError('unavailable', 'Google Sign-In unavailable outside the browser'));
  }

  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }

  if (loadScriptPromise) return loadScriptPromise;

  loadScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GOOGLE_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new GoogleSignInError('unavailable', 'Google Sign-In script failed to load')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = GOOGLE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new GoogleSignInError('unavailable', 'Google Sign-In script failed to load'));
    document.head.appendChild(script);
  });

  return loadScriptPromise;
}

export async function requestGoogleIdToken(clientId: string, timeoutMs = 15_000): Promise<string> {
  await loadGoogleScript();

  const googleAccounts = window.google?.accounts?.id;
  if (!googleAccounts) {
    throw new GoogleSignInError('unavailable', 'Google Sign-In unavailable');
  }

  return new Promise((resolve, reject) => {
    let completed = false;

    const finish = (error: GoogleSignInError | null, token?: string) => {
      if (completed) return;
      completed = true;
      clearTimeout(timeout);
      try {
        window.google?.accounts?.id?.cancel();
      } catch {
        // no-op
      }
      if (error) reject(error);
      else if (token) resolve(token);
      else reject(new GoogleSignInError('no_credential', 'Google token missing'));
    };

    const timeout = window.setTimeout(() => {
      finish(new GoogleSignInError('timeout', 'Google Sign-In timed out'));
    }, timeoutMs);

    googleAccounts.initialize({
      client_id: clientId,
      auto_select: false,
      cancel_on_tap_outside: true,
      callback: (response) => {
        if (!response.credential) {
          finish(new GoogleSignInError('no_credential', 'No Google credential received'));
          return;
        }
        finish(null, response.credential);
      },
    });

    googleAccounts.prompt((notification) => {
      if (notification.isNotDisplayed?.()) {
        finish(new GoogleSignInError('unavailable', `Google Sign-In not displayed (${notification.getNotDisplayedReason?.() || 'unknown'})`));
        return;
      }
      if (notification.isSkippedMoment?.()) {
        finish(new GoogleSignInError('cancelled', `Google Sign-In skipped (${notification.getSkippedReason?.() || 'skipped'})`));
      }
    });
  });
}
