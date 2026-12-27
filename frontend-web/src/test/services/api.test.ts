/**
 * Client API du site public — causes des codes OTP en rafale et des déconnexions :
 * - une écriture (connexion, envoi de code) n'est JAMAIS rejouée automatiquement ;
 * - une lecture l'est (serveur en réveil) ;
 * - un échec passager du renouvellement de session ne déconnecte pas.
 */
import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import i18next from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api, { READ_TIMEOUT_MS, WAKE_TIMEOUT_MS, WRITE_TIMEOUT_MS, isIdempotentRequest, shouldLogoutAfterRefreshError, useServerStatus } from '../../services/api';
import { queryClient } from '../../services/queryClient';
import { useAuthStore } from '../../store/authStore';
import { clearFlashNotice, peekFlashNotice } from '../../utils/flashNotice';

function server(status: number, data: Record<string, unknown> = {}) {
  const calls: InternalAxiosRequestConfig[] = [];
  const adapter: AxiosAdapter = async (config) => {
    calls.push(config);
    const response = { data, status, statusText: String(status), headers: {}, config, request: {} };
    if (status < 400) return response;
    throw new AxiosError(`HTTP ${status}`, status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST, config, {}, response);
  };
  api.defaults.adapter = adapter;
  return calls;
}

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  useAuthStore.getState().logout();
});

describe('client API du site', () => {
  it('décisions', () => {
    expect(isIdempotentRequest('get')).toBe(true);
    expect(isIdempotentRequest('post')).toBe(false);
    expect(shouldLogoutAfterRefreshError({ response: { status: 401 } })).toBe(true);
    expect(shouldLogoutAfterRefreshError({ response: { status: 502 } })).toBe(false);
    expect(shouldLogoutAfterRefreshError(new Error('Network Error'))).toBe(false);
  });

  it('connexion en erreur 5xx : UNE seule requête (plus de 3 codes OTP par clic), délai long', async () => {
    const calls = server(503);
    await expect(api.post('/auth/login', { email: 'x@example.test', password: 'x' })).rejects.toBeTruthy();
    expect(calls).toHaveLength(1);
    expect(calls[0].timeout).toBe(WRITE_TIMEOUT_MS);
  });

  it('lecture en erreur 5xx : rejouée UNE fois (une seule couche de réessais)', async () => {
    useServerStatus.getState().markAwake();
    const calls = server(503);
    await expect(api.get('/categories')).rejects.toBeTruthy();
    expect(calls).toHaveLength(2);
    expect(calls[0].timeout).toBe(READ_TIMEOUT_MS);
  });

  it('lecture tant que le serveur n’a pas répondu : délai de réveil (30 à 40 s chez Render), puis délai court', async () => {
    useServerStatus.setState({ awake: false });
    const calls = server(200);
    await api.get('/categories');
    expect(calls[0].timeout).toBe(WAKE_TIMEOUT_MS);
    expect(WAKE_TIMEOUT_MS).toBeGreaterThanOrEqual(45_000);
    expect(useServerStatus.getState().awake).toBe(true);
    await api.get('/categories');
    expect(calls[1].timeout).toBe(READ_TIMEOUT_MS);
  });

  it('erreur 4xx : jamais rejouée, ni par axios ni par React Query', async () => {
    useServerStatus.getState().markAwake();
    const calls = server(404);
    const error = await api.get('/providers/x').catch((e) => e);
    expect(calls).toHaveLength(1);
    const retry = queryClient.getDefaultOptions().queries?.retry as (n: number, e: unknown) => boolean;
    expect(retry(0, error)).toBe(false);
    // Panne réseau : déjà rejouée par axios, React Query n'ajoute pas ses propres essais.
    expect(retry(0, new AxiosError('Network Error', 'ERR_NETWORK'))).toBe(false);
  });

  it('en-têtes : aucune pré-vérification CORS pour une lecture publique (PERF-03)', async () => {
    const calls = server(200);
    await api.get('/categories');
    expect(calls[0].headers['X-Auth-Mode']).toBeUndefined();
    expect(calls[0].headers['Content-Type'] ?? calls[0].headers['content-type']).toBeUndefined();
    await api.post('/auth/login', { email: 'x@example.test', password: 'x' });
    expect(calls[1].headers['X-Auth-Mode']).toBe('cookie');
    expect(String(calls[1].headers['Content-Type'])).toMatch(/application\/json/);
    await api.post('/bookings', { serviceId: 's1' });
    expect(calls[2].headers['X-Auth-Mode']).toBeUndefined();
    expect(String(calls[2].headers['Content-Type'])).toMatch(/application\/json/);
  });

  it('renouvellement impossible (serveur en réveil) : la session est conservée', async () => {
    useAuthStore.setState({ accessToken: 'expired', isAuthenticated: true, user: { id: 'u1', role: 'client' } } as never);
    server(401);
    vi.spyOn(axios, 'post').mockRejectedValue(new AxiosError('timeout', 'ECONNABORTED'));
    await expect(api.get('/users/me')).rejects.toBeTruthy();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('session révoquée (401 SESSION_REVOKED, A-D13) : aucun renouvellement, fin de session immédiate', async () => {
    clearFlashNotice();
    useAuthStore.setState({ accessToken: 'revoked', isAuthenticated: true, user: { id: 'u1', role: 'client' } } as never);
    const calls = server(401, { error: 'Session terminée. Veuillez vous reconnecter.', code: 'SESSION_REVOKED' });
    const refresh = vi.spyOn(axios, 'post').mockRejectedValue(Object.assign(new AxiosError('HTTP 401'), { response: { status: 401 } }));
    await expect(api.get('/users/me')).rejects.toMatchObject({ sessionExpired: true });
    expect(refresh).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeFalsy();
    expect(peekFlashNotice()).toBe(i18next.t('errors.codes.SESSION_REVOKED'));
    clearFlashNotice();
  });

  it('session refusée (401 au renouvellement) : déconnexion', async () => {
    useAuthStore.setState({ accessToken: 'expired', isAuthenticated: true, user: { id: 'u1', role: 'client' } } as never);
    server(401);
    vi.spyOn(axios, 'post').mockRejectedValue(Object.assign(new AxiosError('HTTP 401'), { response: { status: 401 } }));
    await expect(api.get('/users/me')).rejects.toBeTruthy();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });
});
