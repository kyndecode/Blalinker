/**
 * Tableau de bord (phase 3) :
 * - C-D2 / P-D6 : « Bonjour, Client » / « Bonjour, Prestataire » au lieu du prénom ; un nouveau
 *   prestataire ne voyait aucune indication pour devenir visible (position, service, pièce
 *   d'identité). Attendu : prénom du compte ; étapes restantes, chacune marquée par une icône et
 *   un texte (« fait » / « à faire »), pas seulement par la couleur.
 */
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Dashboard from '../../pages/Dashboard/Dashboard';
import { useAuthStore } from '../../store/authStore';
import { tr } from '../tr';

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: getMock, post: vi.fn(), put: vi.fn() } }));

interface Setup {
  role: 'client' | 'provider';
  me: Record<string, unknown>;
  providerMe?: Record<string, unknown>;
  services?: unknown[];
}

function renderDashboard({ role, me, providerMe = { providerProfile: {}, profile: {} }, services = [] }: Setup) {
  useAuthStore.setState({ user: { id: 'u1', role }, isAuthenticated: true } as never);
  getMock.mockImplementation((url: string) => Promise.resolve({ data:
    url === '/users/me' ? me
      : url === '/providers/me/profile' ? providerMe
        : url === '/providers/me/services' ? { data: services }
          : { data: [] } }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><Dashboard /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => { getMock.mockReset(); });

describe('tableau de bord : salutation (C-D2 / P-D6)', () => {
  it('client : prénom du compte, jamais le libellé du rôle', async () => {
    renderDashboard({ role: 'client', me: { firstName: 'Aminata', lastName: 'Koné', role: 'client' } });
    const heading = await screen.findByRole('heading', { level: 1, name: /Aminata/ });
    expect(heading).not.toHaveTextContent(tr('auth.role_client'));
  });

  it('prestataire : prénom du compte', async () => {
    renderDashboard({ role: 'provider', me: { firstName: 'Awa', lastName: 'Diallo', role: 'provider', isVerified: true } });
    const heading = await screen.findByRole('heading', { level: 1, name: /Awa/ });
    expect(heading).not.toHaveTextContent(tr('auth.role_provider'));
  });
});

describe('tableau de bord : étapes pour devenir visible (P-D6)', () => {
  it('nouveau prestataire : position, service et pièce d’identité à faire, lien vers le profil', async () => {
    renderDashboard({ role: 'provider', me: { firstName: 'Awa', role: 'provider', isVerified: false } });
    const card = await screen.findByRole('region', { name: tr('dashboard.visibility_title') });
    expect(within(card).getAllByText(tr('dashboard.step_todo'))).toHaveLength(3);
    expect(within(card).getByText(tr('dashboard.step_location'))).toBeInTheDocument();
    expect(within(card).getByText(tr('dashboard.step_service'))).toBeInTheDocument();
    expect(within(card).getByText(tr('dashboard.step_identity'))).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: tr('dashboard.visibility_cta') })).toHaveAttribute('href', '/profile');
  });

  it('position et service faits, pièce en cours de vérification : chaque état écrit', async () => {
    renderDashboard({
      role: 'provider',
      me: { firstName: 'Awa', role: 'provider', isVerified: false },
      providerMe: { providerProfile: {}, profile: { latitude: 5.3, longitude: -4, kycStatus: 'pending' } },
      services: [{ id: 's1', title: 'Plomberie', price: 15000, isActive: true }],
    });
    const card = await screen.findByRole('region', { name: tr('dashboard.visibility_title') });
    expect(await within(card).findAllByText(tr('dashboard.step_done'))).toHaveLength(2);
    expect(within(card).getByText(tr('dashboard.step_identity_pending'))).toBeInTheDocument();
  });

  it('prestataire vérifié, positionné, avec un service : aucune étape affichée', async () => {
    renderDashboard({
      role: 'provider',
      me: { firstName: 'Awa', role: 'provider', isVerified: true },
      providerMe: { providerProfile: {}, profile: { latitude: 5.3, longitude: -4 } },
      services: [{ id: 's1', title: 'Plomberie', price: 15000, isActive: true }],
    });
    await screen.findByRole('heading', { level: 1, name: /Awa/ });
    expect(screen.queryByRole('region', { name: tr('dashboard.visibility_title') })).not.toBeInTheDocument();
  });

  it('client : jamais d’étapes de prestataire', async () => {
    renderDashboard({ role: 'client', me: { firstName: 'Aminata', role: 'client' } });
    await screen.findByRole('heading', { level: 1, name: /Aminata/ });
    expect(getMock).not.toHaveBeenCalledWith('/providers/me/profile');
  });
});
