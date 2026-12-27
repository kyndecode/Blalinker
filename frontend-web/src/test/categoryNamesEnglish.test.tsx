/**
 * Phase 3, P-D14 / C-D11 : sur le site anglais, les noms de catégories venus de la base restaient
 * en français (formulaire de service et cartes de service du profil, cartes de la recherche sur
 * carte, étiquettes « Services offered » de la fiche prestataire, nouvelle réservation).
 * Tout nom de catégorie affiché passe par categoryLabel / subcategoryLabel (leçon 30).
 */
import { act, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async () => (await import('./i18nBilingual')).bilingualModule());
const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock, api: apiMock }));
// La carte (Leaflet) ne fonctionne pas sous jsdom ; seules les cartes de prestataires comptent ici.
vi.mock('react-leaflet', () => ({ MapContainer: () => null, TileLayer: () => null, Marker: () => null, Popup: () => null, Circle: () => null, useMap: () => ({}) }));

import { testI18n } from './i18nBilingual';
import en from '../i18n/en.json';
import ProfilePage from '../pages/Profile/ProfilePage';
import SearchPage from '../pages/Search/SearchPage';
import ProviderProfile from '../pages/ProviderProfile/ProviderProfile';
import BookingNew from '../pages/Booking/BookingNew';
import { useAuthStore } from '../store/authStore';

const CONSTRUCTION = en.home.categories.batiment.label;
const PLUMBING = en.categories_sub.plomberie;
const FRENCH_NAMES = /Bâtiment|Plomberie|Électricité/;

const CATEGORIES = [
  { id: 'c-bat', name: 'Bâtiment & Travaux', slug: 'batiment', iconUrl: 'building', children: [
    { id: 's-plomb', name: 'Plomberie', slug: 'plomberie' },
    { id: 's-elec', name: 'Électricité', slug: 'electricite' },
  ] },
];
const SERVICE = { id: 'sv1', title: 'Réparation de fuite', price: 15000, priceType: 'fixed', isActive: true, categoryId: 's-plomb', category: { id: 's-plomb', name: 'Plomberie', slug: 'plomberie' } };

function renderAt(path: string, route: string, ui: JSX.Element) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={ui} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  for (const m of Object.values(apiMock)) m.mockReset();
  await act(() => testI18n.changeLanguage('en'));
});
afterEach(async () => { await act(() => testI18n.changeLanguage('fr')); });

describe('noms de catégories en anglais (P-D14 / C-D11)', () => {
  it('profil prestataire : liste « Category » du formulaire et cartes de service', async () => {
    useAuthStore.setState({ user: { id: 'p1', role: 'provider' }, isAuthenticated: true } as never);
    apiMock.get.mockImplementation((url: string) => Promise.resolve({ data:
      url === '/users/me' ? { firstName: 'Awa', lastName: 'Koné', role: 'provider' }
        : url === '/categories' ? CATEGORIES
          : url === '/providers/me/services' ? { data: [SERVICE] }
            : url === '/providers/me/profile' ? { providerProfile: {}, profile: {} }
              : url === '/payouts/me/balance' ? { available: 0, held: 0, pendingWithdrawal: 0 } : { data: [] } }));
    renderAt('/profile', '/profile', <ProfilePage />);
    // Sous-catégorie déjà proposée par ce prestataire : signalée en anglais aussi (P-D7).
    expect(await screen.findByRole('option', { name: `${CONSTRUCTION} - ${PLUMBING} ${en.profile.category_taken}` })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: `${CONSTRUCTION} - ${en.categories_sub.electricite}` })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`^${PLUMBING} •`))).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(FRENCH_NAMES);
  });

  it('recherche sur carte : catégories des cartes de prestataires', async () => {
    apiMock.get.mockImplementation((url: string) => Promise.resolve({ data:
      url === '/categories' ? CATEGORIES
        : url === '/providers/search' ? { data: [{ id: 'p1', firstName: 'Awa', lastName: 'Koné', ratingAverage: 4, ratingCount: 2, distanceKm: 2, isAvailable: true, isPremium: false, latitude: 5.3, longitude: -4, categories: ['Bâtiment & Travaux', 'Plomberie'] }], meta: { total: 1, page: 1, totalPages: 1 } }
          : [] }));
    renderAt('/search?mode=map', '/search', <SearchPage />);
    const card = (await screen.findByRole('heading', { name: 'Awa Koné' }, { timeout: 5000 })).closest('article') as HTMLElement;
    expect(within(card).getByText(`${CONSTRUCTION} · ${PLUMBING}`)).toBeInTheDocument();
    expect(card.textContent).not.toMatch(FRENCH_NAMES);
  });

  it('fiche prestataire : étiquettes « Services offered »', async () => {
    apiMock.get.mockImplementation((url: string) => Promise.resolve({ data: url === '/providers/p1'
      ? { id: 'p1', profile: { firstName: 'Awa', lastName: 'Koné' }, isVerified: true, services: [SERVICE, { ...SERVICE, id: 'sv2', title: 'Débouchage' }] }
      : { data: [], meta: { total: 0 } } }));
    renderAt('/provider/p1', '/provider/:id', <ProviderProfile />);
    const heading = await screen.findByRole('heading', { name: en.provider_page.services });
    const section = heading.parentElement as HTMLElement;
    // Une seule étiquette par catégorie, même avec deux services de plomberie.
    expect(within(section).getAllByText(PLUMBING)).toHaveLength(1);
    expect(section.textContent).not.toMatch(FRENCH_NAMES);
  });

  it('nouvelle réservation : catégorie du service choisi', async () => {
    useAuthStore.setState({ user: { id: 'c1', role: 'client' }, isAuthenticated: true } as never);
    apiMock.get.mockResolvedValue({ data: { id: 'p1', firstName: 'Awa', lastName: 'Koné', services: [SERVICE] } });
    renderAt('/bookings/new?provider=p1', '/bookings/new', <BookingNew />);
    expect(await screen.findByText(new RegExp(`^${PLUMBING} •`))).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Plomberie •/);
  });
});
