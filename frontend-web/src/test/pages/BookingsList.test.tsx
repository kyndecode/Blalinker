/**
 * Liste « Mes réservations » / « Mes missions » (phase 3) :
 * - P-D11 : un prestataire voyait son PROPRE nom sous chaque mission ; on affiche l'autre partie
 *   (le client pour un prestataire, le prestataire pour un client).
 */
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BookingsList from '../../pages/Booking/BookingsList';
import { useAuthStore } from '../../store/authStore';

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: getMock } }));

const person = (id: string, role: string, firstName: string, lastName: string) => ({ id, role, firstName, lastName, profile: { firstName, lastName } });

const ROW = {
  id: 'b1',
  status: 'pending',
  scheduledAt: '2027-01-02T12:00:00.000Z',
  createdAt: '2026-12-26T09:00:00.000Z',
  service: { title: 'Réparation fuite', name: 'Réparation fuite' },
  client: person('c1', 'client', 'Koffi', 'Yao'),
  provider: person('p1', 'provider', 'Awa', 'Ndiaye'),
};

function renderList(role: 'client' | 'provider') {
  useAuthStore.setState({ user: { id: role === 'client' ? 'c1' : 'p1', role }, isAuthenticated: true } as never);
  getMock.mockResolvedValue({ data: { data: [ROW], meta: { total: 1, page: 1, totalPages: 1 } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><BookingsList /></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { getMock.mockReset(); });

describe('liste des réservations : autre partie selon le rôle (P-D11)', () => {
  it('prestataire : nom du CLIENT sous la mission, jamais le sien', async () => {
    renderList('provider');
    expect(await screen.findByText('Koffi Yao')).toBeInTheDocument();
    expect(screen.queryByText('Awa Ndiaye')).not.toBeInTheDocument();
  });

  it('client : nom du PRESTATAIRE sous la réservation', async () => {
    renderList('client');
    expect(await screen.findByText('Awa Ndiaye')).toBeInTheDocument();
    expect(screen.queryByText('Koffi Yao')).not.toBeInTheDocument();
  });
});
