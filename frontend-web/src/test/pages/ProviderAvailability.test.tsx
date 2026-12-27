/**
 * Phase 3, C-D9 : prestataire vérifié mais indisponible. Sa fiche proposait « Réserver » et le
 * formulaire complet ; le client n'apprenait le refus (409) qu'après avoir tout rempli.
 * Contrat D1 (c55e62e) : GET /providers/:id renvoie `isAvailable` et `bookable`. Attendu :
 * « Réserver » désactivé avec une explication visible et reliée au bouton, formulaire non
 * envoyable ; une API plus ancienne (sans `bookable`) garde le comportement actuel.
 */
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../services/api', () => ({ default: apiMock, api: apiMock }));

import ProviderProfile from '../../pages/ProviderProfile/ProviderProfile';
import BookingNew from '../../pages/Booking/BookingNew';
import { tr, trRx } from '../tr';

const SERVICE = { id: 's1', title: 'Ménage', price: 20000, category: { name: 'Ménage à domicile', slug: 'menage-domicile' } };
const provider = (extra: Record<string, unknown>) => ({ id: 'p2', profile: { firstName: 'Mariam', lastName: 'Traoré' }, isVerified: true, services: [SERVICE], ...extra });

function renderAt(path: string, route: string, ui: JSX.Element) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={ui} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockProvider(data: Record<string, unknown>) {
  apiMock.get.mockImplementation((url: string) => Promise.resolve({ data: url === '/providers/p2' ? data : { data: [], meta: { total: 0 } } }));
}

beforeEach(() => { apiMock.get.mockReset(); apiMock.post.mockReset(); });

describe('prestataire indisponible (C-D9)', () => {
  it('fiche : « Réserver » désactivé, explication visible et reliée au bouton', async () => {
    mockProvider(provider({ isAvailable: false, bookable: false }));
    renderAt('/provider/p2', '/provider/:id', <ProviderProfile />);
    const book = await screen.findByRole('button', { name: trRx('provider.book') });
    expect(book).toBeDisabled();
    expect(book).toHaveAccessibleDescription(tr('provider_page.unavailable_notice'));
    expect(screen.getByText(tr('provider_page.unavailable_notice'))).toBeVisible();
  });

  it('fiche : aucun service réservable (disponible mais sans prix) : explication propre', async () => {
    mockProvider(provider({ isAvailable: true, bookable: false }));
    renderAt('/provider/p2', '/provider/:id', <ProviderProfile />);
    const book = await screen.findByRole('button', { name: trRx('provider.book') });
    expect(book).toBeDisabled();
    expect(book).toHaveAccessibleDescription(tr('provider_page.not_bookable_notice'));
  });

  it('fiche : prestataire réservable, ou API sans `bookable` : « Réserver » actif', async () => {
    mockProvider(provider({ isAvailable: true, bookable: true }));
    const first = renderAt('/provider/p2', '/provider/:id', <ProviderProfile />);
    expect(await screen.findByRole('button', { name: trRx('provider.book') })).toBeEnabled();
    first.unmount();
    mockProvider(provider({}));
    renderAt('/provider/p2', '/provider/:id', <ProviderProfile />);
    expect(await screen.findByRole('button', { name: trRx('provider.book') })).toBeEnabled();
  });

  it('formulaire de réservation : explication en tête, envoi impossible', async () => {
    mockProvider(provider({ isAvailable: false, bookable: false }));
    renderAt('/bookings/new?provider=p2', '/bookings/new', <BookingNew />);
    expect(await screen.findByText(tr('provider_page.unavailable_notice'))).toBeInTheDocument();
    const submit = screen.getByRole('button', { name: trRx('booking.confirm') });
    expect(submit).toBeDisabled();
    expect(submit).toHaveAccessibleDescription(tr('provider_page.unavailable_notice'));
  });
});
