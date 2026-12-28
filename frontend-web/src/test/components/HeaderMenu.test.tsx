/**
 * Menu mobile accessible (UX-04) : état annoncé (aria-expanded, aria-controls), focus placé
 * dans le menu à l'ouverture, Échap ferme et rend le focus au bouton ; « S'inscrire » visible
 * sur mobile sans ouvrir le menu ; langue active annoncée.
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

  it('visiteur : « S’inscrire » visible sur mobile sans ouvrir le menu', () => {
    renderHeader();
    const mobile = screen.getByTestId('header-mobile-actions');
    // Libellé court (« S’inscrire ») : tient dans la barre à 360 px.
    expect(within(mobile).getByRole('link', { name: tr('nav.register_short') })).toHaveAttribute('href', '/register');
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
