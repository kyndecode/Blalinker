import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import Team, { passwordIssues } from '../pages/Team';
import { ToastProvider } from '../components/ui/Toast';
import { useAdminAuthStore } from '../store/adminAuthStore';

describe('réinitialisation de mot de passe (équipe)', () => {
  it('même règle que le serveur, saisie masquée (plus de prompt du navigateur)', () => {
    expect(passwordIssues('court')).toEqual(['10 caractères minimum', 'une majuscule', 'un chiffre']);
    expect(passwordIssues('sansmajuscule1')).toEqual(['une majuscule']);
    expect(passwordIssues('Correct-Horse9')).toEqual([]);
  });
});

/** A-D6 : un membre sans « admins.manage » ne déclenche aucun appel refusé (403) inutile. */
describe('page Équipe selon la permission « Gérer les admins » (A-D6)', () => {
  beforeEach(() => {
    Object.values(apiMock).forEach((m) => m.mockReset());
  });

  function renderTeam(permissions: string[]) {
    useAdminAuthStore.getState().setTokens('jeton', null, { id: 'a1', email: 'admin@example.test', role: 'admin' });
    apiMock.get.mockImplementation(async (url: string) => {
      if (url === '/users/me') return { data: { id: 'a1', role: 'admin', permissions } };
      if (url === '/admin/team/meta') return { data: { permissions: ['users.read'], presets: [] } };
      return { data: { data: [] } };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><ToastProvider><Team /></ToastProvider></MemoryRouter></QueryClientProvider>);
  }

  const teamCalls = () => apiMock.get.mock.calls.filter(([url]) => String(url).startsWith('/admin/team'));

  it('sans la permission : écran « Accès réservé » et aucun appel à /admin/team', async () => {
    renderTeam(['users.read']);
    expect(await screen.findByText(/Accès réservé au super administrateur/)).toBeInTheDocument();
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledWith('/users/me'));
    // Laisse le temps à d'éventuels appels différés.
    await new Promise((r) => setTimeout(r, 50));
    expect(teamCalls()).toEqual([]);
    expect(screen.queryByRole('button', { name: /Nouveau membre/ })).not.toBeInTheDocument();
  });

  it('avec la permission : la liste et les rôles sont chargés', async () => {
    renderTeam(['admins.manage']);
    expect(await screen.findByRole('button', { name: /Nouveau membre/ })).toBeInTheDocument();
    await waitFor(() => expect(teamCalls().map(([url]) => url).sort()).toEqual(['/admin/team', '/admin/team/meta']));
  });

  it('super-administrateur : chargement direct, sans attendre /users/me', async () => {
    useAdminAuthStore.getState().setTokens('jeton', null, { id: 's1', role: 'super_admin' });
    apiMock.get.mockImplementation(async (url: string) => (url === '/admin/team/meta'
      ? { data: { permissions: [], presets: [] } } : { data: { data: [] } }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><ToastProvider><Team /></ToastProvider></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByRole('button', { name: /Nouveau membre/ })).toBeInTheDocument();
    expect(apiMock.get).not.toHaveBeenCalledWith('/users/me');
  });
});
