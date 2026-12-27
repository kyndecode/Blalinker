/**
 * Écrans connectés en anglais (I18N-02) : tableau de bord, réservations, nouvelle réservation,
 * détail, fenêtres et profil suivent la langue affichée. Avant : 271 textes français écrits en
 * dur dans ces 6 fichiers (inventaire textes-en-dur.cjs), affichés tels quels sur le site anglais.
 */
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async () => (await import('../i18nBilingual')).bilingualModule());
const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../../services/api', () => ({ default: apiMock, api: apiMock }));

import { testI18n } from '../i18nBilingual';
import en from '../../i18n/en.json';
import Dashboard from '../../pages/Dashboard/Dashboard';
import BookingsList from '../../pages/Booking/BookingsList';
import BookingNew from '../../pages/Booking/BookingNew';
import BookingDetail from '../../pages/Booking/BookingDetail';
import ProfilePage from '../../pages/Profile/ProfilePage';
import { useAuthStore } from '../../store/authStore';

const FRENCH = /Mes réservations|Réservation|Prestataire|Enregistrer|Mon profil|Aucune|Retour|Annuler|Démarrer|Signaler|Date et heure|Choisir/;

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
  useAuthStore.setState({ user: { id: 'p1', role: 'provider', email: 'qa.test.blalinker@example.com' }, isAuthenticated: true } as never);
  await act(() => testI18n.changeLanguage('en'));
});
afterEach(async () => { await act(() => testI18n.changeLanguage('fr')); });

describe('écrans connectés en anglais', () => {
  it('tableau de bord prestataire', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [] } });
    renderAt('/dashboard', '/dashboard', <Dashboard />);
    expect(await screen.findByText(en.dashboard.no_jobs)).toBeInTheDocument();
    expect(screen.getByText(en.dashboard.quick_actions)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(FRENCH);
  });

  it('liste des réservations', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [], meta: { total: 0, page: 1, totalPages: 0 } } });
    renderAt('/bookings', '/bookings', <BookingsList />);
    // Compte prestataire (beforeEach) : liste « My jobs », texte vide des missions (P-D12).
    expect(await screen.findByText(en.dashboard.no_jobs)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: en.dashboard.my_jobs })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: en.booking.status.disputed })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(FRENCH);
  });

  it('nouvelle réservation', async () => {
    apiMock.get.mockResolvedValue({ data: { id: 'p1', firstName: 'Awa', lastName: 'Koné', services: [{ id: 's1', title: 'Plumbing', price: 15000 }] } });
    renderAt('/bookings/new?provider=p1', '/bookings/new', <BookingNew />);
    expect(await screen.findByLabelText(new RegExp(en.booking.scheduled_at))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: en.booking.confirm })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(FRENCH);
  });

  it('détail de réservation (prestataire, demande en attente)', async () => {
    apiMock.get.mockImplementation((url: string) => Promise.resolve({ data: url === '/site/config' ? { onlinePayment: { available: false } } : {
      id: 'b1', clientId: 'c1', providerId: 'p1', status: 'pending', scheduledAt: null, clientAddress: 'Cocody', description: 'Leak',
      amount: '15000', currency: 'XOF', cancellationReason: null, client: { id: 'c1', firstName: 'Koffi', lastName: 'Yao' },
      provider: { id: 'p1', firstName: 'Awa', lastName: 'Koné' }, service: { title: 'Plumbing' }, transaction: null, review: null,
    } }));
    renderAt('/bookings/b1', '/bookings/:id', <BookingDetail />);
    expect(await screen.findByRole('button', { name: en.booking_detail.accept })).toBeInTheDocument();
    expect(screen.getByText(en.booking.status.pending)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(FRENCH);
  });

  it('profil', async () => {
    apiMock.get.mockImplementation((url: string) => Promise.resolve({ data: url === '/users/me'
      ? { firstName: 'Awa', lastName: 'Koné', email: 'qa.test.blalinker@example.com', role: 'provider' }
      : url === '/categories' ? [] : { data: [] } }));
    renderAt('/profile', '/profile', <ProfilePage />);
    expect(await screen.findByText(en.profile.personal_info)).toBeInTheDocument();
    expect(await screen.findByText(en.profile.services_title)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: en.profile.save_changes })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(FRENCH);
  });
});
