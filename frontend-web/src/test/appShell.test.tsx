/**
 * Réveil du serveur (PERF-01, PERF-02, UX-08) : un visiteur revenant (session mémorisée) ne voit
 * plus un écran blanc « Chargement de votre session » pendant 30 à 75 s. Les pages publiques
 * s'affichent tout de suite ; seules les routes protégées attendent la restauration.
 */
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { create } from 'zustand';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import appSource from '../App.tsx?raw';
import { tr } from './tr';

const { getMock, refreshMock } = vi.hoisted(() => ({ getMock: vi.fn(), refreshMock: vi.fn() }));
vi.mock('../services/api', () => ({
  default: { get: getMock, post: vi.fn() },
  api: { get: getMock },
  refreshAccessToken: refreshMock,
  shouldLogoutAfterRefreshError: () => false,
  useServerStatus: create(() => ({ slowRequests: 0, waking: false, wakingSince: null, failed: false, awake: true, add: () => undefined, remove: () => undefined, fail: () => undefined, markAwake: () => undefined })),
}));
vi.mock('../components/notifications/NotificationBell', () => ({ default: () => null }));

import App from '../App';
import { useAuthStore } from '../store/authStore';

function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}><App /></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  useAuthStore.getState().logout();
  // Visiteur revenant : profil mémorisé, jeton d'accès absent, serveur en réveil (aucune réponse).
  useAuthStore.getState().setUser({ id: 'u1', role: 'client' });
  refreshMock.mockReturnValue(new Promise(() => undefined));
  getMock.mockImplementation(() => new Promise(() => undefined));
});

describe('session restaurée en arrière-plan', () => {
  it('accueil affiché tout de suite (titre principal), sans écran de session bloquant', async () => {
    renderApp('/');
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByText(/Chargement de votre session/)).not.toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });

  it('route protégée : attente annoncée (traduite) au lieu d’une redirection vers la connexion', async () => {
    renderApp('/dashboard');
    expect(await screen.findByRole('status', { name: tr('app.session_loading') })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: tr('auth.login') })).not.toBeInTheDocument();
  });
});

describe('chargement des pages', () => {
  it('accueil importé statiquement ; repli de chargement à pleine hauteur, traduit', () => {
    expect(appSource).not.toMatch(/lazy\(\(\) => import\('\.\/pages\/Home\/Home'\)\)/);
    expect(appSource).toMatch(/import Home from '\.\/pages\/Home\/Home'/);
    expect(appSource).not.toMatch(/min-h-\[50vh\]/);
    expect(appSource).not.toMatch(/aria-label="Chargement"/);
  });
});

describe('adresses usuelles', () => {
  it('/signup mène à l’inscription (plus de page 404)', async () => {
    useAuthStore.getState().logout();
    // Module de la page préchargé : le test vérifie la redirection, pas la durée de compilation
    // à la demande (dépassait 10 s quand la machine est chargée).
    await import('../pages/Auth/Register');
    renderApp('/signup');
    expect(await screen.findByRole('heading', { level: 1, name: tr('auth.register') }, { timeout: 10_000 })).toBeInTheDocument();
  });
});
