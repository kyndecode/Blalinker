/**
 * En-tête simplifié (28/12/2026) : hors connexion, seul « Se connecter » y figure. La page de
 * connexion devient donc l'entrée vers l'inscription : « Créer un compte » doit y être un vrai
 * bouton (zone tactile de 44 px), à un clic, et non un petit lien dans une phrase.
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import Login from '../../pages/Auth/Login';
import { tr } from '../tr';

vi.mock('../../services/api', () => ({ default: { post: vi.fn() } }));
vi.mock('../../store/authStore', () => ({
  useAuthStore: () => ({ setTokens: vi.fn(), setUser: vi.fn() }),
}));

describe('page de connexion : « Créer un compte » à un clic', () => {
  it('bouton vers /register, hors du texte, zone tactile de 44 px', () => {
    render(<MemoryRouter initialEntries={['/login']}><Login /></MemoryRouter>);
    const link = screen.getByRole('link', { name: tr('auth.register') });
    expect(link).toHaveAttribute('href', '/register');
    expect(link.closest('p')).toBeNull();
    expect(link.className).toMatch(/\bmin-h-11\b/);
    expect(screen.getByText(tr('auth.no_account'))).toBeInTheDocument();
  });
});
