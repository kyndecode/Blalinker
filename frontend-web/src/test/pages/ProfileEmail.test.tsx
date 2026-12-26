/**
 * Profil : changement d'adresse e-mail protégé (SEC-08, exigence du serveur) : le mot de passe
 * actuel est demandé et envoyé dans currentPassword ; il n'est jamais envoyé si l'adresse ne
 * change pas ; cas d'un compte créé avec Google expliqué ; refus du serveur sous le champ.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProfilePage from '../../pages/Profile/ProfilePage';
import { useAuthStore } from '../../store/authStore';
import { tr, trRx } from '../tr';

const { getMock, patchMock } = vi.hoisted(() => ({ getMock: vi.fn(), patchMock: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: getMock, patch: patchMock, post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

function renderProfile() {
  return render(<MemoryRouter><ProfilePage /></MemoryRouter>);
}

beforeEach(() => {
  getMock.mockReset();
  patchMock.mockReset();
  useAuthStore.setState({ user: { id: 'u1', role: 'client', email: 'awa@example.test' }, isAuthenticated: true });
  getMock.mockResolvedValue({ data: { firstName: 'Awa', lastName: 'Koné', email: 'awa@example.test', phone: '', role: 'client' } });
  patchMock.mockResolvedValue({ data: {} });
});

describe('profil : changement d’adresse e-mail', () => {
  it('adresse inchangée : aucun mot de passe demandé ni envoyé', async () => {
    renderProfile();
    const user = userEvent.setup();
    await screen.findByDisplayValue('awa@example.test');
    expect(screen.queryByLabelText(trRx('profile.current_password'))).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: tr('profile.save_changes') }));
    await waitFor(() => expect(patchMock).toHaveBeenCalledTimes(1));
    expect(patchMock.mock.calls[0][1]).not.toHaveProperty('currentPassword');
  });

  it('adresse modifiée sans mot de passe : motif sous le champ, focus, rien envoyé', async () => {
    renderProfile();
    const user = userEvent.setup();
    const email = await screen.findByDisplayValue('awa@example.test');
    await user.clear(email);
    await user.type(email, 'awa.k@example.test');
    const current = screen.getByLabelText(trRx('profile.current_password'));
    expect(current).toHaveAttribute('type', 'password');
    expect(current).toHaveAttribute('autocomplete', 'current-password');
    await user.click(screen.getByRole('button', { name: tr('profile.save_changes') }));
    expect(await screen.findByText(tr('profile.current_password_required'))).toBeInTheDocument();
    expect(current).toHaveFocus();
    expect(patchMock).not.toHaveBeenCalled();
  });

  it('adresse modifiée avec mot de passe : envoyé dans currentPassword', async () => {
    renderProfile();
    const user = userEvent.setup();
    const email = await screen.findByDisplayValue('awa@example.test');
    await user.clear(email);
    await user.type(email, 'awa.k@example.test');
    await user.type(screen.getByLabelText(trRx('profile.current_password')), 'Secret123');
    await user.click(screen.getByRole('button', { name: tr('profile.save_changes') }));
    await waitFor(() => expect(patchMock).toHaveBeenCalledTimes(1));
    expect(patchMock.mock.calls[0][1]).toMatchObject({ email: 'awa.k@example.test', currentPassword: 'Secret123' });
  });

  it('mot de passe refusé par le serveur : message sous le champ', async () => {
    patchMock.mockRejectedValueOnce({ response: { status: 403, data: { error: 'Mot de passe actuel incorrect.', code: 'INVALID_CURRENT_PASSWORD' } } });
    renderProfile();
    const user = userEvent.setup();
    const email = await screen.findByDisplayValue('awa@example.test');
    await user.clear(email);
    await user.type(email, 'awa.k@example.test');
    const current = screen.getByLabelText(trRx('profile.current_password'));
    await user.type(current, 'Mauvais1');
    await user.click(screen.getByRole('button', { name: tr('profile.save_changes') }));
    await waitFor(() => expect(current).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByText('Mot de passe actuel incorrect.')).toBeInTheDocument();
  });

  it('compte créé avec Google : explication et lien « Mot de passe oublié »', async () => {
    renderProfile();
    const user = userEvent.setup();
    const email = await screen.findByDisplayValue('awa@example.test');
    await user.type(email, 'x');
    expect(screen.getByText(tr('profile.current_password_google'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: tr('auth.forgot_password') })).toHaveAttribute('href', '/forgot-password');
  });
});
