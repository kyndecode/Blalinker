/**
 * A-D15 (phase 3) : écran de connexion entièrement en anglais quand la langue choisie est l'anglais
 * (préférence `bla_admin_lang`) : libellés, messages de saisie, étapes du code, erreurs du serveur.
 * Le français reste inchangé (voir Login*.test.tsx).
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import AdminLogin, { getFriendlyError } from '../pages/Login';
import { ADMIN_NOTICE_KEY } from '../services/sessionNotice';
import { translateServerMessage } from '../i18n/login';
import { useAdminAuthStore } from '../store/adminAuthStore';

/** Mots français qui ne doivent plus apparaître sur l'écran anglais. */
const FRENCH = /Accès|réservé|administrateur|Mot de passe|Saisissez|Veuillez|Identifiants|Code envoyé|Pensez|courriers|Utiliser|Retour|Je n'ai pas|chiffres|récupération|interdit|Votre session|Vérifier|Se connecter|Renvoyer|verrouillé|Réessayez|Trop de tentatives|application d'authentification/;

function screenText(): string {
  const attrs = Array.from(document.querySelectorAll('[placeholder],[aria-label],[title]'))
    .flatMap((el) => ['placeholder', 'aria-label', 'title'].map((a) => el.getAttribute(a) ?? ''));
  return `${document.body.textContent ?? ''} ${attrs.join(' ')}`;
}

function renderLogin() {
  render(<MemoryRouter><AdminLogin /></MemoryRouter>);
}

async function signIn(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Administrator email'), 'admin@example.test');
  await user.type(screen.getByLabelText('Password'), 'not-a-real-password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

beforeEach(() => {
  localStorage.setItem('bla_admin_lang', 'en');
  useAdminAuthStore.getState().logout();
  apiMock.post.mockReset();
  apiMock.get.mockReset();
});

describe('connexion en anglais (A-D15)', () => {
  it('formulaire : libellés, indication, pied de page et langue du document en anglais', () => {
    renderLogin();
    expect(screen.getByText('Restricted to administrators')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('you@example.com')).toBeInTheDocument();
    expect(screen.getByText(/Unauthorized access is prohibited/)).toBeInTheDocument();
    expect(document.querySelector('[lang="en"]')).not.toBeNull();
    expect(screenText()).not.toMatch(FRENCH);
  });

  it('envoi vide : messages de saisie en anglais', async () => {
    const user = userEvent.setup();
    renderLogin();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Administrator email'), 'pas-une-adresse');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screenText()).not.toMatch(FRENCH);
  });

  it('refus du serveur (message français) affiché en anglais', async () => {
    apiMock.post.mockRejectedValue({ response: { status: 401, data: { error: 'Identifiants incorrects' } } });
    const user = userEvent.setup();
    renderLogin();
    await signIn(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.');
    expect(screenText()).not.toMatch(FRENCH);
  });

  it('code par e-mail : étape entièrement en anglais', async () => {
    apiMock.post.mockResolvedValue({ data: { mfaRequired: true, tempToken: 't', user: { id: '1', role: 'admin' } } });
    const user = userEvent.setup();
    renderLogin();
    await signIn(user);
    expect(await screen.findByText('Verification code (6 digits)')).toBeInTheDocument();
    expect(screen.getByLabelText('6-digit code')).toBeInTheDocument();
    expect(screen.getByText('Code sent to admin@example.test')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to sign in' })).toBeInTheDocument();
    expect(screenText()).not.toMatch(FRENCH);
  });

  it('application d’authentification, secours par e-mail et code de récupération en anglais', async () => {
    apiMock.post
      .mockResolvedValueOnce({ data: { mfaRequired: true, mfaMethod: 'totp', tempToken: 't' } })
      .mockResolvedValueOnce({ data: { sentTo: 'ad***@example.test', cooldownSeconds: 60 } });
    const user = userEvent.setup();
    renderLogin();
    await signIn(user);
    expect(await screen.findByText('Code from your authenticator app')).toBeInTheDocument();
    expect(screenText()).not.toMatch(FRENCH);

    await user.click(screen.getByRole('button', { name: 'I cannot access my authenticator app' }));
    expect(await screen.findByText('Code sent to ad***@example.test. Valid for 10 minutes.')).toBeInTheDocument();
    expect(screenText()).not.toMatch(FRENCH);

    await user.click(screen.getByRole('button', { name: 'Use the authenticator app' }));
    await user.click(screen.getByRole('button', { name: 'Use a recovery code' }));
    expect(screen.getByLabelText('Recovery code')).toBeInTheDocument();
    expect(screenText()).not.toMatch(FRENCH);
  });

  it('fin de session : explication en anglais', () => {
    sessionStorage.setItem(ADMIN_NOTICE_KEY, 'Votre session a expiré. Veuillez vous reconnecter.');
    renderLogin();
    expect(screen.getByRole('status')).toHaveTextContent('Your session has expired. Please sign in again.');
    sessionStorage.clear();
  });

  it('messages du serveur : traduits, verrouillage avec sa durée, repli selon le statut', () => {
    expect(translateServerMessage('Compte temporairement verrouillé. Réessayez dans 12 minutes.', 'en', 423))
      .toBe('Account temporarily locked. Try again in 12 minutes.');
    expect(translateServerMessage('Message inconnu du serveur', 'en', 429)).toMatch(/^Too many attempts/);
    expect(translateServerMessage('Message inconnu du serveur', 'en', 500)).not.toMatch(FRENCH);
    expect(translateServerMessage('Identifiants incorrects', 'fr', 401)).toBe('Identifiants incorrects');
    expect(getFriendlyError({ code: 'ERR_NETWORK', message: 'Network Error' }, 'en')).toMatch(/Cannot reach the server/);
    expect(getFriendlyError(new Error('Accès refusé - compte non administrateur'), 'en')).toBe('Access denied: this is not an administrator account.');
  });
});
