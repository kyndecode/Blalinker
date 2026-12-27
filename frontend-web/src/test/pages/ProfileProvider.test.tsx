/**
 * Profil d'un PRESTATAIRE (phase 3, défauts relevés par le testeur prestataire) :
 * - P-D2 : « Vous êtes désormais visible » n'est annoncé qu'à un prestataire dont l'identité est
 *   validée ; sinon on explique qu'il sera visible après la validation de sa pièce d'identité.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProfilePage from '../../pages/Profile/ProfilePage';
import { useAuthStore } from '../../store/authStore';
import { tr } from '../tr';

const { getMock, putMock, postMock } = vi.hoisted(() => ({ getMock: vi.fn(), putMock: vi.fn(), postMock: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: getMock, patch: vi.fn(), post: postMock, put: putMock, delete: vi.fn(), postForm: vi.fn() } }));

const CATEGORIES = [
  { id: 'c-bat', name: 'Bâtiment & Travaux', slug: 'batiment', children: [
    { id: 's-plomb', name: 'Plomberie', slug: 'plomberie' },
    { id: 's-elec', name: 'Électricité', slug: 'electricite' },
  ] },
];

function mockProvider({ verified = false, services = [] as unknown[] } = {}) {
  getMock.mockImplementation((url: string) => {
    if (url === '/users/me') return Promise.resolve({ data: { firstName: 'Awa', lastName: 'Koné', email: 'awa@example.test', role: 'provider', isVerified: verified } });
    if (url === '/providers/me/profile') return Promise.resolve({ data: { providerProfile: { businessName: 'Awa Services' }, profile: {} } });
    if (url === '/providers/me/services') return Promise.resolve({ data: { data: services } });
    if (url === '/categories') return Promise.resolve({ data: CATEGORIES });
    if (url === '/payouts/me/balance') return Promise.resolve({ data: { available: 0, held: 0, pendingWithdrawal: 0, currency: 'XOF' } });
    if (url === '/payouts/me') return Promise.resolve({ data: { data: [] } });
    return Promise.resolve({ data: {} });
  });
}

function renderProfile() {
  return render(<MemoryRouter><ProfilePage /></MemoryRouter>);
}

const originalGeolocation = navigator.geolocation;

beforeEach(() => {
  getMock.mockReset();
  putMock.mockReset();
  postMock.mockReset();
  putMock.mockResolvedValue({ data: {} });
  useAuthStore.setState({ user: { id: 'p1', role: 'provider', email: 'awa@example.test' }, isAuthenticated: true });
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 5.36, longitude: -3.99 } } as GeolocationPosition) },
  });
});

afterEach(() => {
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: originalGeolocation });
});

async function saveGpsPosition() {
  const user = userEvent.setup();
  renderProfile();
  await user.click(await screen.findByRole('button', { name: tr('profile.use_my_location') }));
  await user.click(screen.getByRole('button', { name: tr('profile.save_location') }));
  await waitFor(() => expect(putMock).toHaveBeenCalledWith('/providers/me/profile', expect.objectContaining({ latitude: 5.36, longitude: -3.99 })));
  return user;
}

describe('profil prestataire : position (P-D2)', () => {
  it('identité non validée : position enregistrée, visibilité annoncée après validation de la pièce', async () => {
    mockProvider({ verified: false });
    await saveGpsPosition();
    expect(await screen.findByText(tr('profile.location_saved_pending'))).toBeInTheDocument();
    expect(screen.queryByText(tr('profile.location_saved'))).not.toBeInTheDocument();
  });

  it('identité validée : « Vous êtes désormais visible dans la recherche »', async () => {
    mockProvider({ verified: true });
    await saveGpsPosition();
    expect(await screen.findByText(tr('profile.location_saved'))).toBeInTheDocument();
  });
});
