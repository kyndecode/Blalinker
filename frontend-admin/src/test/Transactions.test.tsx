/**
 * A-D11 (phase 3) : retrouver un paiement (par exemple celui d'un litige à rembourser) :
 * client, prestataire et référence de la réservation affichés (l'API les renvoie déjà :
 * payer, payee, bookingId). La même référence figure sur la carte du litige.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import Transactions from '../pages/Transactions';
import Reports from '../pages/Reports';
import { ToastProvider } from '../components/ui/Toast';
import { useAdminAuthStore } from '../store/adminAuthStore';

const person = (id: string, first: string, last: string, email: string, role: string) =>
  ({ id, email, phone: null, role, status: 'active', profile: { firstName: first, lastName: last } });

const TX = {
  id: '32d336b9-aaaa-4bbb-8ccc-000000000001', bookingId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
  amount: '30000', commission: '3000', netAmount: '27000', currency: 'XOF', method: 'wave', status: 'completed',
  paidAt: '2026-12-20T10:00:00.000Z', releasedAt: null, createdAt: '2026-12-20T10:00:00.000Z',
  payer: person('c1', 'Koffi', 'Yao', 'koffi@example.test', 'client'),
  payee: person('p1', 'Awa', 'Ndiaye', 'awa@example.test', 'provider'),
};

function renderPage(page: JSX.Element) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><ToastProvider>{page}</ToastProvider></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  Object.values(apiMock).forEach((m) => m.mockReset());
  useAdminAuthStore.getState().setTokens('jeton', null, { id: 's1', role: 'super_admin' });
});

describe('Transactions : retrouver un paiement (A-D11)', () => {
  it('client, prestataire et référence de réservation affichés', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [TX], meta: { total: 1, totalPages: 1 } } });
    renderPage(<Transactions />);
    const table = within(await screen.findByRole('table'));
    expect(table.getByRole('columnheader', { name: 'Client' })).toBeInTheDocument();
    expect(table.getByRole('columnheader', { name: 'Prestataire' })).toBeInTheDocument();
    expect(table.getByRole('columnheader', { name: 'Réservation' })).toBeInTheDocument();
    const row = (await table.findByText('Koffi Yao')).closest('tr') as HTMLElement;
    expect(within(row).getByText('koffi@example.test')).toBeInTheDocument();
    expect(within(row).getByText('Awa Ndiaye')).toBeInTheDocument();
    expect(within(row).getByText('7c9e6679')).toBeInTheDocument();
  });

  it('la carte du litige montre la même référence de réservation', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [{
      id: 'r1', reason: 'no_show', description: null, status: 'pending', createdAt: '2026-12-21T10:00:00.000Z',
      reporter: { email: 'koffi@example.test', profile: { firstName: 'Koffi', lastName: 'Yao' } },
      reported: { email: 'awa@example.test', profile: { firstName: 'Awa', lastName: 'Ndiaye' } },
      booking: { id: TX.bookingId, status: 'disputed', amount: '30000', currency: 'XOF', transaction: { status: 'completed' } },
    }], meta: { total: 1, totalPages: 1 } } });
    renderPage(<Reports />);
    expect(await screen.findByRole('article')).toHaveTextContent('Réservation 7c9e6679');
  });
});

/** E6 (A-D11, fin) : champ de recherche transmis au serveur (`search`), export compris. */
describe('Transactions : recherche (E6)', () => {
  it('la recherche (client, prestataire, référence) est envoyée au serveur et remet la page 1', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [TX], meta: { total: 1, totalPages: 1 } } });
    renderPage(<Transactions />);
    const user = userEvent.setup();
    const field = await screen.findByRole('searchbox', { name: /Rechercher/ });
    expect(field).toHaveAttribute('placeholder', expect.stringMatching(/Client, prestataire, référence/));
    await user.type(field, '7c9e6679');
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledWith('/admin/transactions', {
      params: expect.objectContaining({ search: '7c9e6679', page: 1 }),
    }));
  });

  it('aucune transaction trouvée pour une recherche : message adapté', async () => {
    apiMock.get.mockImplementation((_url: string, opts?: { params?: { search?: string } }) => Promise.resolve({
      data: opts?.params?.search ? { data: [], meta: { total: 0, totalPages: 0 } } : { data: [TX], meta: { total: 1, totalPages: 1 } },
    }));
    renderPage(<Transactions />);
    const user = userEvent.setup();
    await user.type(await screen.findByRole('searchbox', { name: /Rechercher/ }), 'introuvable');
    expect(await screen.findByText('Aucune transaction ne correspond.')).toBeInTheDocument();
  });
});
