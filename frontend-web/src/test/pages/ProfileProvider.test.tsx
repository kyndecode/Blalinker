/**
 * Profil d'un PRESTATAIRE (phase 3, défauts relevés par le testeur prestataire) :
 * - P-D2 : « Vous êtes désormais visible » n'est annoncé qu'à un prestataire dont l'identité est
 *   validée ; sinon on explique qu'il sera visible après la validation de sa pièce d'identité.
 * - P-D3 : tarif négatif : « Too small: expected number to be >0 » (anglais technique, champ non
 *   désigné). Attendu : motif traduit sous le champ, focus, rien envoyé ; refus du serveur sous le
 *   champ concerné, dans la langue du site.
 * - P-D9 : zones « Présentation professionnelle » et « Description » (service) sans libellé relié.
 * - P-D8 : dans l'encadré position / pièce d'identité, l'ancien message d'erreur du fichier restait
 *   affiché à côté du nouveau message GPS : un seul message, celui de la dernière action.
 * - P-D7 : la règle « un seul service par sous-catégorie » n'était découverte qu'après l'envoi.
 *   Attendu : règle écrite sous la liste, sous-catégories déjà proposées signalées et non
 *   sélectionnables, première sous-catégorie libre choisie par défaut.
 * - P-D5 : aucun état de la vérification d'identité (non envoyée, en attente, refusée + motif) sur
 *   le profil ; seul le badge « Identité vérifiée » existait.
 * - P-D15 : doublon de service (409 SERVICE_ALREADY_EXISTS) : message précis et liste à jour.
 * - P-D4 : « Supprimer » un service : la carte disparaît (plus de bascule « Inactif »), message
 *   « Service supprimé », sous-catégorie de nouveau disponible.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProfilePage from '../../pages/Profile/ProfilePage';
import { useAuthStore } from '../../store/authStore';
import { tr, trRx } from '../tr';

const { getMock, putMock, postMock } = vi.hoisted(() => ({ getMock: vi.fn(), putMock: vi.fn(), postMock: vi.fn() }));
const { postFormMock, deleteMock } = vi.hoisted(() => ({ postFormMock: vi.fn(), deleteMock: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: getMock, patch: vi.fn(), post: postMock, put: putMock, delete: deleteMock, postForm: postFormMock } }));

const CATEGORIES = [
  { id: 'c-bat', name: 'Bâtiment & Travaux', slug: 'batiment', children: [
    { id: 's-plomb', name: 'Plomberie', slug: 'plomberie' },
    { id: 's-elec', name: 'Électricité', slug: 'electricite' },
  ] },
];

function mockProvider({ verified = false, services = [] as unknown[] | (() => unknown[]), profile = {} as Record<string, unknown> } = {}) {
  getMock.mockImplementation((url: string) => {
    if (url === '/users/me') return Promise.resolve({ data: { firstName: 'Awa', lastName: 'Koné', email: 'awa@example.test', role: 'provider', isVerified: verified } });
    if (url === '/providers/me/profile') return Promise.resolve({ data: { providerProfile: { businessName: 'Awa Services' }, profile } });
    if (url === '/providers/me/services') return Promise.resolve({ data: { data: typeof services === 'function' ? services() : services } });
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

describe('profil prestataire : tarifs et champs vérifiés avant l’envoi (P-D3)', () => {
  it('tarif horaire négatif : motif traduit sous le champ, focus, aucun envoi', async () => {
    mockProvider();
    const user = userEvent.setup();
    renderProfile();
    const hourly = await screen.findByLabelText(trRx('profile.hourly_rate'));
    await user.type(hourly, '-500');
    await user.click(screen.getByRole('button', { name: tr('profile.save_provider') }));
    expect(await screen.findByText(tr('profile.field_errors.rate'))).toBeInTheDocument();
    expect(hourly).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(hourly).toHaveFocus());
    expect(putMock).not.toHaveBeenCalled();
  });

  it('refus du serveur avec un message anglais par défaut : motif traduit sous le champ concerné', async () => {
    mockProvider();
    putMock.mockRejectedValueOnce({ response: { status: 422, data: { error: 'Données invalides', code: 'VALIDATION_ERROR', errors: { dailyRate: ['Too small: expected number to be >0'] } } } });
    const user = userEvent.setup();
    renderProfile();
    const daily = await screen.findByLabelText(trRx('profile.daily_rate'));
    await user.type(daily, '30000');
    await user.click(screen.getByRole('button', { name: tr('profile.save_provider') }));
    await waitFor(() => expect(daily).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByText(tr('profile.field_errors.rate'))).toBeInTheDocument();
    expect(screen.queryByText(/Too small/)).not.toBeInTheDocument();
  });
});

describe('profil prestataire : zones de texte nommées (P-D9)', () => {
  it('« Présentation professionnelle » et « Description » du service ont un nom accessible', async () => {
    mockProvider();
    renderProfile();
    const bio = await screen.findByLabelText(trRx('profile.bio_pro'));
    expect(bio.tagName).toBe('TEXTAREA');
    const description = screen.getByLabelText(trRx('service_edit.field_description'));
    expect(description.tagName).toBe('TEXTAREA');
  });
});

describe('profil prestataire : un seul message dans l’encadré position / pièce (P-D8)', () => {
  it('erreur d’envoi de la pièce puis position enregistrée : l’ancienne erreur disparaît', async () => {
    mockProvider();
    postFormMock.mockRejectedValueOnce({ response: { status: 503, data: { error: tr('errors.codes.STORAGE_UNAVAILABLE'), code: 'STORAGE_UNAVAILABLE' } } });
    const user = userEvent.setup();
    const { container } = renderProfile();
    await screen.findByRole('button', { name: tr('profile.use_my_location') });
    const file = new File(['x'], 'piece.png', { type: 'image/png' });
    const kycInput = container.querySelector<HTMLInputElement>('input[type="file"][accept*="pdf"]')!;
    fireEvent.change(kycInput, { target: { files: [file] } });
    expect(await screen.findByText(tr('errors.codes.STORAGE_UNAVAILABLE'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: tr('profile.use_my_location') }));
    await user.click(screen.getByRole('button', { name: tr('profile.save_location') }));
    expect(await screen.findByText(tr('profile.location_saved_pending'))).toBeInTheDocument();
    expect(screen.queryByText(tr('errors.codes.STORAGE_UNAVAILABLE'))).not.toBeInTheDocument();
  });

  it('message de position puis envoi d’une pièce : le message de position disparaît', async () => {
    mockProvider();
    postFormMock.mockResolvedValueOnce({ data: {} });
    const user = userEvent.setup();
    const { container } = renderProfile();
    await user.click(await screen.findByRole('button', { name: tr('profile.save_location') }));
    expect(await screen.findByText(tr('profile.location_missing'))).toBeInTheDocument();
    const kycInput = container.querySelector<HTMLInputElement>('input[type="file"][accept*="pdf"]')!;
    fireEvent.change(kycInput, { target: { files: [new File(['x'], 'piece.png', { type: 'image/png' })] } });
    expect(await screen.findByText(tr('profile.kyc_sent'))).toBeInTheDocument();
    expect(screen.queryByText(tr('profile.location_missing'))).not.toBeInTheDocument();
  });
});

describe('profil prestataire : un service par sous-catégorie, annoncé avant l’envoi (P-D7)', () => {
  const PLUMBING_SERVICE = { id: 'sv1', title: 'Réparation de fuite', price: 15000, isActive: true, category: { id: 's-plomb', name: 'Plomberie', slug: 'plomberie' } };

  it('règle écrite sous la liste et reliée à elle', async () => {
    mockProvider();
    renderProfile();
    const select = await screen.findByLabelText(tr('profile.category'));
    expect(select).toHaveAccessibleDescription(tr('profile.one_service_per_category'));
  });

  it('sous-catégorie déjà proposée : signalée, non sélectionnable ; la suivante est choisie', async () => {
    mockProvider({ services: [PLUMBING_SERVICE] });
    renderProfile();
    const select = await screen.findByLabelText(tr('profile.category')) as HTMLSelectElement;
    const taken = await within(select).findByRole('option', { name: new RegExp(`Plomberie.*${tr('profile.category_taken').replace(/[()]/g, '\\$&')}`) });
    expect(taken).toBeDisabled();
    await waitFor(() => expect(select.value).toBe('s-elec'));
  });
});

describe('profil prestataire : état de la vérification d’identité (P-D5)', () => {
  it('pièce refusée : état et motif affichés', async () => {
    mockProvider({ profile: { kycStatus: 'rejected', idRejectionReason: 'Photo floue, document illisible.' } });
    renderProfile();
    const state = await screen.findByText(tr('profile.kyc_state.rejected'));
    expect(state.closest('#kyc-state')).toHaveTextContent('Photo floue, document illisible.');
  });

  it('pièce en attente puis aucune pièce : texte propre à chaque état', async () => {
    mockProvider({ profile: { kycStatus: 'pending' } });
    const { unmount } = renderProfile();
    expect(await screen.findByText(tr('profile.kyc_state.pending'))).toBeInTheDocument();
    unmount();
    mockProvider({ profile: { kycStatus: 'none' } });
    renderProfile();
    expect(await screen.findByText(tr('profile.kyc_state.none'))).toBeInTheDocument();
  });

  it('pièce envoyée avec succès : l’état passe à « en attente »', async () => {
    mockProvider({ profile: { kycStatus: 'rejected', idRejectionReason: 'Photo floue.' } });
    postFormMock.mockResolvedValueOnce({ data: {} });
    const { container } = renderProfile();
    await screen.findByText(tr('profile.kyc_state.rejected'));
    const kycInput = container.querySelector<HTMLInputElement>('input[type="file"][accept*="pdf"]')!;
    expect(kycInput).toHaveAttribute('aria-describedby', 'kyc-state');
    fireEvent.change(kycInput, { target: { files: [new File(['x'], 'piece.png', { type: 'image/png' })] } });
    expect(await screen.findByText(tr('profile.kyc_state.pending'))).toBeInTheDocument();
    expect(screen.queryByText(tr('profile.kyc_state.rejected'))).not.toBeInTheDocument();
  });
});

describe('profil prestataire : doublon et suppression d’un service (P-D15, P-D4)', () => {
  const PLUMBING_SERVICE = { id: 'sv1', title: 'Réparation de fuite', price: 15000, isActive: true, category: { id: 's-plomb', name: 'Plomberie', slug: 'plomberie' } };
  const DUPLICATE = 'Vous proposez déjà un service dans cette catégorie : modifiez-le plutôt que d’en créer un nouveau.';

  it('doublon refusé par le serveur : message précis, liste rechargée, sous-catégorie signalée', async () => {
    let created = false;
    mockProvider({ services: () => (created ? [PLUMBING_SERVICE] : []) });
    postMock.mockImplementation(() => {
      created = true; // service créé entre-temps (autre onglet) : le serveur refuse le doublon
      return Promise.reject({ response: { status: 409, data: { code: 'SERVICE_ALREADY_EXISTS', error: DUPLICATE } } });
    });
    const user = userEvent.setup();
    renderProfile();
    const select = await screen.findByLabelText(tr('profile.category')) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('s-plomb'));
    await user.type(screen.getByLabelText(tr('profile.service_title')), 'Fuite');
    await user.type(screen.getByLabelText(tr('service_edit.field_price')), '15000');
    await user.click(screen.getByRole('button', { name: tr('profile.add_service') }));
    // E3 : le texte du site (traduction du code, « sous-catégorie ») prime sur celui du serveur.
    expect(await screen.findByText(tr('errors.codes.SERVICE_ALREADY_EXISTS'))).toBeInTheDocument();
    expect(screen.queryByText(DUPLICATE)).not.toBeInTheDocument();
    const taken = await within(select).findByRole('option', { name: new RegExp(`Plomberie.*${tr('profile.category_taken').replace(/[()]/g, '\\$&')}`) });
    expect(taken).toBeDisabled();
  });

  it('suppression : carte retirée, « Service supprimé » annoncé, sous-catégorie libérée', async () => {
    let deleted = false;
    mockProvider({ services: () => (deleted ? [] : [PLUMBING_SERVICE]) });
    deleteMock.mockImplementation(() => { deleted = true; return Promise.resolve({ data: { message: 'Service archivé', archived: true } }); });
    const user = userEvent.setup();
    renderProfile();
    expect(await screen.findByText('Réparation de fuite')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: tr('common.delete') }));
    const dialog = screen.getByRole('dialog', { name: tr('profile.delete_service_title') });
    await user.click(within(dialog).getByRole('button', { name: tr('common.delete') }));
    expect(deleteMock).toHaveBeenCalledWith('/providers/me/services/sv1');
    expect(await screen.findByText(tr('profile.service_deleted'))).toBeInTheDocument();
    expect(screen.queryByText('Réparation de fuite')).not.toBeInTheDocument();
    expect(screen.queryByText(tr('profile.service_inactive'))).not.toBeInTheDocument();
    const select = screen.getByLabelText(tr('profile.category')) as HTMLSelectElement;
    const plumbing = within(select).getByRole('option', { name: /Plomberie/ });
    expect(plumbing).toBeEnabled();
    expect(plumbing).not.toHaveTextContent(tr('profile.category_taken'));
  });
});
