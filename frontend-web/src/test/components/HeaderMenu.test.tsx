/**
 * Menu mobile accessible (UX-04) : état annoncé (aria-expanded, aria-controls), focus placé
 * dans le menu à l'ouverture, Échap ferme et rend le focus au bouton ; un seul bouton
 * « Se connecter », visible sur mobile sans ouvrir le menu ; langue active annoncée.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Header from '../../components/layout/Header';
import { useAuthStore } from '../../store/authStore';
import { queryClient } from '../../services/queryClient';
import { tr } from '../tr';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn() } }));
vi.mock('../../services/logout', () => ({ logout: vi.fn() }));
vi.mock('../../components/notifications/NotificationBell', () => ({ default: () => null }));

function renderHeader() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter><Header /></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { useAuthStore.getState().logout(); queryClient.clear(); });

describe('menu mobile', () => {
  it('bouton : état annoncé, menu relié, focus dans le menu à l’ouverture', async () => {
    renderHeader();
    const user = userEvent.setup();
    const toggle = screen.getByRole('button', { name: tr('common.menu') });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const menuId = toggle.getAttribute('aria-controls');
    expect(menuId).toBeTruthy();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const menu = document.getElementById(menuId!);
    expect(menu).not.toBeNull();
    expect(menu).toBeVisible();
    expect(menu!.contains(document.activeElement)).toBe(true);
  });

  it('Échap ferme le menu et rend le focus au bouton', async () => {
    renderHeader();
    const user = userEvent.setup();
    const toggle = screen.getByRole('button', { name: tr('common.menu') });
    await user.click(toggle);
    await user.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  // Demande du propriétaire (28/12/2026) : plus de doublon « Se connecter » + « Créer un compte » ;
  // un seul bouton « Se connecter » ; « Créer un compte » reste à un clic depuis la page de connexion.
  it('visiteur : un seul bouton de connexion (barre large, barre mobile, menu), aucun « Créer un compte » dans l’en-tête', async () => {
    renderHeader();
    const user = userEvent.setup();
    const header = screen.getByRole('banner');
    expect(header.querySelectorAll('a[href^="/register"]')).toHaveLength(0);
    // Barre mobile : visible sans ouvrir le menu ; libellé court (« Connexion »), tient à 360 px.
    const mobile = screen.getByTestId('header-mobile-actions');
    expect(within(mobile).getAllByRole('link')).toHaveLength(1);
    expect(within(mobile).getByRole('link', { name: tr('nav.login_short') })).toHaveAttribute('href', '/login');
    // Barre large : un seul lien, celui de la connexion.
    const desktop = screen.getByTestId('header-desktop-actions');
    expect(within(desktop).getAllByRole('link')).toHaveLength(1);
    expect(within(desktop).getByRole('link', { name: tr('auth.login') })).toHaveAttribute('href', '/login');
    // Menu mobile ouvert : une seule entrée de connexion, aucune d'inscription.
    await user.click(screen.getByRole('button', { name: tr('common.menu') }));
    const menu = document.getElementById('mobile-menu')!;
    expect(within(menu).getAllByRole('link', { name: tr('auth.login') })).toHaveLength(1);
    expect(within(menu).getByRole('link', { name: tr('auth.login') })).toHaveAttribute('href', '/login');
    expect(header.querySelectorAll('a[href^="/register"]')).toHaveLength(0);
  });

  it('langue active annoncée dans le menu (aria-pressed)', async () => {
    renderHeader();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: tr('common.menu') }));
    const menu = document.getElementById(screen.getByRole('button', { name: tr('common.menu') }).getAttribute('aria-controls')!)!;
    const pressed = within(menu).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(1);
  });
});
