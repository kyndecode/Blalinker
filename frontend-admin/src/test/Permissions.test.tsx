/**
 * A-D12 (phase 3) : une action que le serveur refuserait faute de permission n'est pas proposée
 * (comme le bouton « Exporter ») ; un texte dit quelle permission la débloque.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import Users from '../pages/Users';
import Transactions from '../pages/Transactions';
import Payouts from '../pages/Payouts';
import { ToastProvider } from '../components/ui/Toast';
import { useAdminAuthStore } from '../store/adminAuthStore';

const USER_ROW = { id: 'u1', email: 'pro@example.test', phone: null, role: 'provider', status: 'pending', createdAt: '2026-11-01T00:00:00.000Z', profile: { firstName: 'Awa', lastName: 'Ndiaye' } };
const USER_DETAIL = { ...USER_ROW, lastLoginAt: null, profile: { ...USER_ROW.profile, idVerified: false, hasIdDocument: true }, _count: { clientBookings: 0, providerBookings: 0, receivedReviews: 0 } };
const TX = { id: 'tx123456789', bookingId: 'b1', amount: '30000', commission: '3000', netAmount: '27000', currency: 'XOF', method: 'wave', status: 'completed', paidAt: '2026-12-01T00:00:00.000Z', releasedAt: null, createdAt: '2026-12-01T00:00:00.000Z' };
const PAYOUT = { id: 'p1', amount: 19000, currency: 'XOF', method: 'wave', destination: null, status: 'pending', reference: null, createdAt: '2026-12-20T10:00:00.000Z', provider: { email: 'pro@example.test', profile: { firstName: 'Awa', lastName: 'Ndiaye' } } };

function setup(permissions: string[]) {
  useAdminAuthStore.getState().setTokens('jeton', null, { id: 'a1', role: 'admin' });
  apiMock.get.mockImplementation(async (url: string) => {
    if (url === '/users/me') return { data: { id: 'a1', role: 'admin', permissions } };
    if (url === '/admin/users') return { data: { data: [USER_ROW], meta: { total: 1, totalPages: 1 } } };
    if (url === '/admin/users/u1') return { data: USER_DETAIL };
    if (url === '/admin/users/u1/activity') return { data: { lastLoginAt: null, failedAttempts: 0, lockedUntil: null, logins: [], sessions: [] } };
    if (url === '/admin/transactions') return { data: { data: [TX], meta: { total: 1, totalPages: 1 } } };
    if (url === '/admin/payouts') return { data: { data: [PAYOUT], meta: { total: 1, totalPages: 1 } } };
    throw new Error(`inattendu : ${url}`);
  });
}

function renderPage(page: JSX.Element) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><ToastProvider>{page}</ToastProvider></MemoryRouter></QueryClientProvider>);
}

const permissionsLoaded = () => waitFor(() => expect(apiMock.get).toHaveBeenCalledWith('/users/me'));

beforeEach(() => { Object.values(apiMock).forEach((m) => m.mockReset()); });

describe('fiche utilisateur (Support Client : users.read seul)', () => {
  async function openPanel() {
    renderPage(<Users />);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Ouvrir la fiche de Awa Ndiaye' }));
    await screen.findByText(/Pièce déposée/);
    await permissionsLoaded();
  }

  it('sans users.suspend ni providers.verify : aucune action impossible, motif affiché', async () => {
    setup(['users.read']);
    await openPanel();
    for (const name of [/Valider l’identité/, /Refuser la pièce/, /Voir la pièce/, /^Réactiver$/, /^Suspendre$/, /^Bannir$/]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.getByText(/permission « Valider KYC »/)).toBeInTheDocument();
    expect(screen.getByText(/permission « Suspendre \/ bannir »/)).toBeInTheDocument();
  });

  it('avec les permissions : les actions sont proposées', async () => {
    setup(['users.read', 'users.suspend', 'providers.verify']);
    await openPanel();
    expect(await screen.findByRole('button', { name: /Valider l’identité/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Refuser la pièce/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Voir la pièce/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Suspendre$/ })).toBeInTheDocument();
    expect(screen.queryByText(/permission « Valider KYC »/)).not.toBeInTheDocument();
  });
});

describe('Transactions (Comptabilité sans payments.refund)', () => {
  it('« Rembourser » masqué sans la permission, proposé avec', async () => {
    setup(['payments.read']);
    const { unmount } = renderPage(<Transactions />);
    expect(await screen.findByText('tx123456')).toBeInTheDocument();
    await permissionsLoaded();
    expect(screen.queryByRole('button', { name: 'Rembourser' })).not.toBeInTheDocument();
    expect(screen.getByText(/permission « Rembourser »/)).toBeInTheDocument();
    unmount();

    setup(['payments.read', 'payments.refund']);
    renderPage(<Transactions />);
    expect(await screen.findByRole('button', { name: 'Rembourser' })).toBeInTheDocument();
  });
});

describe('Retraits (traitement réservé à payments.refund, comme sur le serveur)', () => {
  it('actions masquées sans la permission, proposées avec', async () => {
    setup(['payments.read']);
    const { unmount } = renderPage(<Payouts />);
    expect(await screen.findByText('pro@example.test')).toBeInTheDocument();
    await permissionsLoaded();
    for (const name of ['Approuver le retrait', 'Marquer le retrait comme payé', 'Rejeter le retrait']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.getByText(/permission « Rembourser »/)).toBeInTheDocument();
    unmount();

    setup(['payments.read', 'payments.refund']);
    renderPage(<Payouts />);
    expect(await screen.findByRole('button', { name: 'Approuver le retrait' })).toBeInTheDocument();
  });
});
