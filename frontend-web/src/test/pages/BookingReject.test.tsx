/** P-D13 : refus d'une demande avec un motif facultatif, transmis au client. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiMock } = vi.hoisted(() => ({ apiMock: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock('../../services/api', () => ({ default: apiMock }));

import BookingDetail from '../../pages/Booking/BookingDetail';
import { tr } from '../tr';
import { useAuthStore } from '../../store/authStore';

const CLIENT = 'c0000000-0000-0000-0000-000000000001';
const PROVIDER = 'p0000000-0000-0000-0000-000000000002';
const FUTURE = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();

function booking(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1', clientId: CLIENT, providerId: PROVIDER, status: 'pending', scheduledAt: FUTURE, clientAddress: 'Cocody',
    description: 'Fuite sous l’évier', amount: '15000', currency: 'XOF', cancellationReason: null,
    client: { id: CLIENT, firstName: 'Koffi', lastName: 'Yao' },
    provider: { id: PROVIDER, firstName: 'Awa', lastName: 'Ndiaye', providerProfile: { businessName: 'Awa Plomberie' } },
    service: { title: 'Réparation fuite' }, transaction: null, review: null,
    ...overrides,
  };
}

function setup(as: 'client' | 'provider', data: Record<string, unknown>) {
  useAuthStore.setState({ user: { id: as === 'client' ? CLIENT : PROVIDER, role: as }, isAuthenticated: true } as never);
  apiMock.get.mockImplementation((url: string) => Promise.resolve({ data: url === '/site/config' ? { onlinePayment: { available: false } } : data }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/bookings/b1']}>
        <Routes><Route path="/bookings/:id" element={<BookingDetail />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('P-D13 : refus d’une demande avec motif facultatif', () => {
  beforeEach(() => {
    apiMock.put.mockReset();
    apiMock.put.mockResolvedValue({ data: {} });
  });

  it('la fenêtre de refus propose un motif (500 caractères) et l’envoie au serveur', async () => {
    setup('provider', booking());
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: tr('booking_detail.reject') }));
    const dialog = screen.getByRole('dialog', { name: tr('booking_detail.reject_title') });
    const reason = within(dialog).getByLabelText(tr('booking_dialogs.reject_reason'));
    expect(reason).toHaveAttribute('maxlength', '500');
    await user.type(reason, '  Je suis absent cette semaine.  ');
    await user.click(within(dialog).getByRole('button', { name: tr('booking_detail.reject') }));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalledWith('/bookings/b1/reject', { reason: 'Je suis absent cette semaine.' }));
  });

  it('sans motif : refus envoyé sans champ reason', async () => {
    setup('provider', booking());
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: tr('booking_detail.reject') }));
    const dialog = screen.getByRole('dialog', { name: tr('booking_detail.reject_title') });
    await user.click(within(dialog).getByRole('button', { name: tr('booking_detail.reject') }));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalledWith('/bookings/b1/reject', {}));
  });

  it('le client voit le motif du refus', async () => {
    setup('client', booking({ status: 'rejected', cancellationReason: 'Je suis absent cette semaine.' }));
    expect(await screen.findByText('Je suis absent cette semaine.')).toBeInTheDocument();
  });
});
