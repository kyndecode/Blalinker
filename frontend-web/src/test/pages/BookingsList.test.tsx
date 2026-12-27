/**
 * Liste « Mes réservations » / « Mes missions » (phase 3) :
 * - P-D11 : un prestataire voyait son PROPRE nom sous chaque mission ; on affiche l'autre partie
 *   (le client pour un prestataire, le prestataire pour un client).
 * - P-D12 : « Mes missions » ouvrait une page « Mes réservations » avec « Nouvelle réservation »
 *   (inutile à un prestataire). Attendu : titre « Mes missions », sans ce bouton ; le retour du
 *   détail d'une mission s'appelle aussi « Mes missions ».
 */
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BookingsList from '../../pages/Booking/BookingsList';
import BookingDetail from '../../pages/Booking/BookingDetail';
import { useAuthStore } from '../../store/authStore';
import { tr } from '../tr';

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

describe('« Mes missions » d’un prestataire (P-D12)', () => {
  it('prestataire : titre « Mes missions », pas de « Nouvelle réservation »', async () => {
    renderList('provider');
    expect(await screen.findByRole('heading', { level: 1, name: tr('dashboard.my_jobs') })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: tr('booking.new') })).not.toBeInTheDocument();
  });

  it('prestataire sans mission : « Aucune mission pour le moment »', async () => {
    useAuthStore.setState({ user: { id: 'p1', role: 'provider' }, isAuthenticated: true } as never);
    getMock.mockResolvedValue({ data: { data: [], meta: { total: 0, page: 1, totalPages: 0 } } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><BookingsList /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText(tr('dashboard.no_jobs'))).toBeInTheDocument();
  });

  it('client : titre « Mes réservations » et bouton « Nouvelle réservation »', async () => {
    renderList('client');
    expect(await screen.findByRole('heading', { level: 1, name: tr('nav.bookings') })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: tr('booking.new') })).toBeInTheDocument();
  });

  it('détail d’une mission : retour « Mes missions » pour le prestataire', async () => {
    useAuthStore.setState({ user: { id: 'p1', role: 'provider' }, isAuthenticated: true } as never);
    getMock.mockImplementation((url: string) => Promise.resolve({ data: url === '/site/config' ? { onlinePayment: { available: false } } : { ...ROW, clientId: 'c1', providerId: 'p1' } }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/bookings/b1']}><Routes><Route path="/bookings/:id" element={<BookingDetail />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('button', { name: tr('dashboard.my_jobs') })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr('nav.bookings') })).not.toBeInTheDocument();
  });
});
