/**
 * A-D13 (phase 3, sécurité) : « Forcer la déconnexion » doit agir tout de suite.
 * Contrat serveur (voie D1, fcffe90) : session fermée -> 401 { code: 'SESSION_REVOKED' } ;
 * compte suspendu ou banni -> 403 { code: 'ACCOUNT_SUSPENDED' | 'ACCOUNT_BANNED' }.
 * - aucun renouvellement tenté sur SESSION_REVOKED : retour immédiat à la connexion, avec explication ;
 * - le jeton d'accès n'est plus conservé dans le localStorage (mémoire seulement) ;
 * - au chargement, la session est rétablie par le cookie HttpOnly (POST /auth/refresh-token).
 */
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api, { restoreAdminSession } from '../services/api';
import { useAdminAuthStore } from '../store/adminAuthStore';
import { ADMIN_NOTICE_KEY } from '../services/sessionNotice';
import { RequireAdmin } from '../App';
import { translateServerMessage } from '../i18n/login';

function http(status: number, config: InternalAxiosRequestConfig, data: unknown = {}) {
  const response = { data, status, statusText: String(status), headers: {}, config, request: {} };
  if (status < 400) return response;
  throw new AxiosError(`HTTP ${status}`, AxiosError.ERR_BAD_REQUEST, config, {}, response);
}

const ADMIN = { id: 'a1', role: 'admin' as const, email: 'admin@example.test' };

beforeEach(() => {
  useAdminAuthStore.getState().setTokens('access-1', null, ADMIN);
  sessionStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  useAdminAuthStore.getState().logout();
  sessionStorage.clear();
});

describe('session fermée par le serveur', () => {
  it('401 SESSION_REVOKED : aucun renouvellement, déconnexion immédiate et message', async () => {
    api.defaults.adapter = async (config) => http(401, config, { error: 'Session terminée. Veuillez vous reconnecter.', code: 'SESSION_REVOKED' });
    const refresh = vi.spyOn(axios, 'post');
    await expect(api.get('/admin/users')).rejects.toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
    expect(useAdminAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAdminAuthStore.getState().accessToken).toBeNull();
    expect(sessionStorage.getItem(ADMIN_NOTICE_KEY)).toBe('Votre session a été fermée. Veuillez vous reconnecter.');
  });

  it('403 ACCOUNT_SUSPENDED : déconnexion immédiate avec le motif du serveur (pas un écran « Accès réservé »)', async () => {
    api.defaults.adapter = async (config) => http(403, config, { error: 'Votre compte est temporairement suspendu. Contactez le support.', code: 'ACCOUNT_SUSPENDED' });
    await expect(api.get('/admin/users')).rejects.toBeTruthy();
    expect(useAdminAuthStore.getState().isAuthenticated).toBe(false);
    expect(sessionStorage.getItem(ADMIN_NOTICE_KEY)).toBe('Votre compte est temporairement suspendu. Contactez le support.');
  });

  it('explication traduite sur l’écran de connexion anglais', () => {
    expect(translateServerMessage('Votre session a été fermée. Veuillez vous reconnecter.', 'en')).toBe('Your session was closed. Please sign in again.');
  });

  it('403 de permission ordinaire : la session reste ouverte', async () => {
    api.defaults.adapter = async (config) => http(403, config, { error: 'Permission insuffisante', code: 'FORBIDDEN', missing: ['users.suspend'] });
    await expect(api.get('/admin/users')).rejects.toBeTruthy();
    expect(useAdminAuthStore.getState().isAuthenticated).toBe(true);
  });
});

describe('jeton d’accès en mémoire seulement', () => {
  it('le stockage du navigateur ne contient jamais le jeton d’accès', () => {
    useAdminAuthStore.getState().setTokens('secret-access-token', null, ADMIN);
    const stored = localStorage.getItem('bla-admin-auth') ?? '';
    expect(stored).toContain('admin@example.test');
    expect(stored).not.toContain('secret-access-token');
  });

  it('ancienne version stockée avec un jeton : le jeton n’est pas rechargé', async () => {
    useAdminAuthStore.getState().logout();
    localStorage.setItem('bla-admin-auth', JSON.stringify({
      state: { accessToken: 'old-stored-token', user: ADMIN, isAuthenticated: true }, version: 0,
    }));
    await useAdminAuthStore.persist.rehydrate();
    expect(useAdminAuthStore.getState().accessToken).toBeNull();
    expect(useAdminAuthStore.getState().user?.email).toBe('admin@example.test');
    expect(localStorage.getItem('bla-admin-auth') ?? '').not.toContain('old-stored-token');
  });
});

describe('rétablissement de la session au chargement', () => {
  it('utilisateur connu sans jeton : un seul renouvellement par le cookie, jeton remis en mémoire', async () => {
    useAdminAuthStore.setState({ accessToken: null });
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { accessToken: 'restored' } });
    await Promise.all([restoreAdminSession(), restoreAdminSession()]);
    expect(post).toHaveBeenCalledTimes(1);
    const [url, , config] = post.mock.calls[0];
    expect(String(url)).toMatch(/\/auth\/refresh-token$/);
    expect(config).toMatchObject({ withCredentials: true, headers: expect.objectContaining({ 'X-Admin-Request': '1' }) });
    expect(useAdminAuthStore.getState().accessToken).toBe('restored');
  });

  it('cookie refusé (401) : retour à la connexion', async () => {
    useAdminAuthStore.setState({ accessToken: null });
    vi.spyOn(axios, 'post').mockRejectedValue(Object.assign(new AxiosError('HTTP 401'), { response: { status: 401, data: {} } }));
    await restoreAdminSession();
    expect(useAdminAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('serveur injoignable : session conservée (nouvel essai à la prochaine requête)', async () => {
    useAdminAuthStore.setState({ accessToken: null });
    vi.spyOn(axios, 'post').mockRejectedValue(new AxiosError('timeout', 'ECONNABORTED'));
    await restoreAdminSession();
    expect(useAdminAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('les pages attendent le rétablissement avant de s’afficher', async () => {
    useAdminAuthStore.setState({ accessToken: null });
    let resolve: (v: unknown) => void = () => undefined;
    vi.spyOn(axios, 'post').mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<MemoryRouter><RequireAdmin><p>PAGE PROTÉGÉE</p></RequireAdmin></MemoryRouter>);
    expect(screen.getByRole('status')).toHaveTextContent(/Chargement/);
    expect(screen.queryByText('PAGE PROTÉGÉE')).not.toBeInTheDocument();
    resolve({ data: { accessToken: 'restored' } });
    expect(await screen.findByText('PAGE PROTÉGÉE')).toBeInTheDocument();
  });
});

describe('explication conservée jusqu’à l’écran de connexion', () => {
  it('fin de session imposée : la connexion n’est pas affichée avant le rechargement (le message n’est pas consommé)', async () => {
    const { Routes, Route } = await import('react-router-dom');
    const { default: AdminLogin } = await import('../pages/Login');
    api.defaults.adapter = async (config) => http(401, config, { error: 'Session terminée. Veuillez vous reconnecter.', code: 'SESSION_REVOKED' });
    render(
      <MemoryRouter initialEntries={['/users']}>
        <Routes>
          <Route path="/login" element={<AdminLogin />} />
          <Route path="/users" element={<RequireAdmin><p>PAGE PROTÉGÉE</p></RequireAdmin>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('PAGE PROTÉGÉE')).toBeInTheDocument();
    await expect(api.get('/admin/users')).rejects.toBeTruthy();
    // Laisse React terminer la navigation éventuelle vers /login.
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByText('PAGE PROTÉGÉE')).not.toBeInTheDocument();
    // L'écran de connexion de cette page n'a pas été rendu : l'explication attend le rechargement.
    expect(screen.queryByLabelText('Email administrateur')).not.toBeInTheDocument();
    expect(sessionStorage.getItem(ADMIN_NOTICE_KEY)).toBe('Votre session a été fermée. Veuillez vous reconnecter.');
  });
});
