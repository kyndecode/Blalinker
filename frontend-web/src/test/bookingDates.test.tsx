/**
 * Phase 3, C-D8 / P-D17 : dates des réservations.
 * - Détail : « Mercredi 30 Décembre 2026 À 09:00 » (majuscules forcées par CSS) ; attendu
 *   « mercredi 30 décembre 2026 à 09:00 ».
 * - Liste : « 02/01/2027 12:00:00 » (secondes) alors que le tableau de bord écrit « 2 janvier à
 *   12:00 » : un seul format, sans secondes, pour la liste et le tableau de bord.
 * - Indicateur d'étapes du détail : aucun libellé visible ; attendu : le nom de chaque étape.
 */
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiMock } = vi.hoisted(() => ({ apiMock: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock('../services/api', () => ({ default: apiMock }));

import BookingDetail from '../pages/Booking/BookingDetail';
import BookingsList from '../pages/Booking/BookingsList';
import Dashboard from '../pages/Dashboard/Dashboard';
import { formatDateTime } from '../utils/dates';
import { useAuthStore } from '../store/authStore';
import { tr } from './tr';

const WHEN = '2027-01-02T12:00:00.000Z';
const person = (id: string, firstName: string, lastName: string) => ({ id, firstName, lastName, profile: { firstName, lastName } });
const BOOKING = {
  id: 'b1', clientId: 'c1', providerId: 'p1', status: 'accepted', scheduledAt: WHEN, createdAt: '2026-12-26T09:00:00.000Z',
  clientAddress: 'Cocody', description: 'Fuite', amount: '15000', currency: 'XOF', cancellationReason: null,
  client: person('c1', 'Koffi', 'Yao'), provider: person('p1', 'Awa', 'Ndiaye'), service: { title: 'Réparation fuite', name: 'Réparation fuite' },
  transaction: null, review: null,
};

function renderAt(path: string, route: string, ui: JSX.Element) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={ui} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useAuthStore.setState({ user: { id: 'c1', role: 'client' }, isAuthenticated: true } as never);
  apiMock.get.mockImplementation((url: string) => Promise.resolve({ data:
    url === '/site/config' ? { onlinePayment: { available: false } }
      : url.startsWith('/bookings/') ? BOOKING
        : url.startsWith('/bookings') ? { data: [BOOKING], meta: { total: 1, page: 1, totalPages: 1 } }
          : url === '/users/me' ? { firstName: 'Koffi' } : { data: [] } }));
});

describe('format des dates de réservation (C-D8 / P-D17)', () => {
  it('formatDateTime : jour, mois en toutes lettres, année, heure sans secondes', () => {
    const text = formatDateTime(WHEN, 'fr-FR');
    expect(text).toMatch(/janvier 2027/);
    expect(text).not.toMatch(/\d{1,2}:\d{2}:\d{2}/);
    expect(formatDateTime(WHEN, 'fr-FR', { weekday: true })).toMatch(/^samedi /);
  });

  it('détail : date en minuscules (aucune majuscule forcée), jour de la semaine compris', async () => {
    renderAt('/bookings/b1', '/bookings/:id', <BookingDetail />);
    const date = await screen.findByText(formatDateTime(WHEN, 'fr-FR', { weekday: true }));
    expect(date).not.toHaveClass('capitalize');
    expect(getComputedStyle(date).textTransform).not.toBe('capitalize');
  });

  it('détail : chaque étape a un libellé visible', async () => {
    renderAt('/bookings/b1', '/bookings/:id', <BookingDetail />);
    const steps = await screen.findByRole('list', { name: tr('booking_detail.progress') });
    for (const key of ['booking_detail.step_request', 'booking.status.accepted', 'booking.status.in_progress', 'booking.status.completed', 'booking.status.validated']) {
      const label = within(steps).getByText(tr(key));
      expect(label.closest('.sr-only')).toBeNull();
    }
  });

  it('liste et tableau de bord : même format, sans secondes', async () => {
    const expected = formatDateTime(WHEN, 'fr-FR');
    renderAt('/bookings', '/bookings', <BookingsList />);
    expect(await screen.findByText(expected)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\d{1,2}:\d{2}:\d{2}/);
  });

  it('tableau de bord : même format que la liste', async () => {
    renderAt('/dashboard', '/dashboard', <Dashboard />);
    expect(await screen.findByText(formatDateTime(WHEN, 'fr-FR'))).toBeInTheDocument();
  });
});
