import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import AdminLogin, { SERVER_WAKE_HINT_MS } from '../pages/Login';
import { LOGIN_TEXTS } from '../i18n/login';
import { useAdminAuthStore } from '../store/adminAuthStore';

/** Requête qui ne répond jamais : simule le réveil du serveur (30 à 40 s). */
const pending = () => new Promise<never>(() => undefined);

function renderLogin() {
  render(
    <MemoryRouter>
      <AdminLogin />
    </MemoryRouter>,
  );
}

async function fillCredentials(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByPlaceholderText('vous@exemple.com'), 'admin@example.test');
  await user.type(screen.getByPlaceholderText('••••••••••••'), 'not-a-real-password');
}

const loginCalls = () => apiMock.post.mock.calls.filter(([url]) => url === '/auth/login').length;

beforeEach(() => {
  useAdminAuthStore.getState().logout();
  apiMock.post.mockReset();
  apiMock.get.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('connexion admin : un seul envoi de code pendant le réveil du serveur', () => {
  it('double clic sur « Se connecter » : une seule requête, bouton occupé', async () => {
    apiMock.post.mockImplementation(pending);
    const user = userEvent.setup();
    renderLogin();
    await fillCredentials(user);

    const button = screen.getByRole('button', { name: 'Se connecter' });
    await user.dblClick(button);
    await user.click(button);

    expect(loginCalls()).toBe(1);
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  it('double Entrée dans le mot de passe : une seule requête', async () => {
    apiMock.post.mockImplementation(pending);
    const user = userEvent.setup();
    renderLogin();
    await fillCredentials(user);

    await user.type(screen.getByPlaceholderText('••••••••••••'), '{Enter}{Enter}');
    await user.keyboard('{Enter}');

    expect(loginCalls()).toBe(1);
  });

  it('envois rapprochés au niveau du formulaire : une seule requête', async () => {
    apiMock.post.mockImplementation(pending);
    const user = userEvent.setup();
    renderLogin();
    await fillCredentials(user);

    const form = screen.getByRole('button', { name: 'Se connecter' }).closest('form')!;
    act(() => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await act(async () => { await Promise.resolve(); });

    expect(loginCalls()).toBe(1);
  });

  it('message de réveil du serveur affiché après quelques secondes d’attente', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    apiMock.post.mockImplementation(pending);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderLogin();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Se connecter' }));

    expect(SERVER_WAKE_HINT_MS).toBeLessThanOrEqual(4_000);
    expect(screen.queryByText(LOGIN_TEXTS.fr.serverWaking)).not.toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(SERVER_WAKE_HINT_MS + 100); });
    expect(screen.getByText(LOGIN_TEXTS.fr.serverWaking)).toBeInTheDocument();
    expect(LOGIN_TEXTS.fr.serverWaking).toMatch(/nouveau code/);
  });

  it('étape du code e-mail : rappel du plus récent et heure d’envoi du dernier code', async () => {
    apiMock.post.mockResolvedValueOnce({
      data: { mfaRequired: true, tempToken: 'temp-token', user: { id: '1', role: 'super_admin' } },
    });
    const user = userEvent.setup();
    renderLogin();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Se connecter' }));

    expect(await screen.findByText(/seul le code du plus récent est valide/)).toBeInTheDocument();
    expect(screen.getByText(/Dernier code envoyé à \d{1,2}[:h]\d{2}/)).toBeInTheDocument();
  });

  it('« Renvoyer un code » : double clic, une seule demande', async () => {
    apiMock.post
      .mockResolvedValueOnce({ data: { mfaRequired: true, mfaMethod: 'totp', tempToken: 't' } })
      .mockImplementation(pending);
    const user = userEvent.setup();
    renderLogin();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Se connecter' }));

    const fallback = await screen.findByRole('button', { name: "Je n'ai pas accès à mon application d'authentification" });
    await user.dblClick(fallback);

    expect(apiMock.post.mock.calls.filter(([url]) => url === '/auth/login/mfa/email')).toHaveLength(1);
    expect(fallback).toHaveAttribute('aria-busy', 'true');
  });
});

describe('textes de connexion FR/EN', () => {
  it('mêmes clés, mêmes variables, aucun texte vide ni tiret long', () => {
    const fr = LOGIN_TEXTS.fr as Record<string, string>;
    const en = LOGIN_TEXTS.en as Record<string, string>;
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
    for (const key of Object.keys(fr)) {
      const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
      expect(vars(en[key])).toEqual(vars(fr[key]));
      expect(fr[key].trim()).not.toBe('');
      expect(en[key].trim()).not.toBe('');
      expect(`${fr[key]}${en[key]}`).not.toMatch(/\u2014/);
    }
  });
});
