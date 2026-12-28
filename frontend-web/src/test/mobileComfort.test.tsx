/**
 * Confort mobile (consigne du propriétaire) : champs à 16 px minimum (pas de zoom automatique
 * d'iOS) et zones cliquables d'au moins 44 x 44 px sous 768 px. Le navigateur de test n'applique
 * pas la feuille de style : on vérifie la règle CSS et son emploi ; la mesure réelle (Chrome,
 * 360 à 1440 px) est faite par .claude/banc-local/tools/travail/c2/responsive.mjs.
 */
import { render, screen, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Header from '../components/layout/Header';
import Footer from '../components/layout/Footer';
import { useAuthStore } from '../store/authStore';
import { queryClient } from '../services/queryClient';
import { tr } from './tr';

vi.mock('../services/api', () => ({ default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn() } }));
vi.mock('../services/logout', () => ({ logout: vi.fn() }));
vi.mock('../components/notifications/NotificationBell', () => ({ default: () => null }));

const NODE_FS = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ NODE_FS)) as { readFileSync: (path: string, encoding: 'utf8') => string };
const ROOT = decodeURIComponent(import.meta.url.replace(/^file:\/\/\/?/, '').replace(/src\/test\/[^/]+$/, ''))
  .replace(/^(?![A-Za-z]:)/, '/');
const css = readFileSync(`${ROOT}src/styles/globals.css`, 'utf8');
const mobileBlock = css.match(/@media \(max-width: 767\.98px\) \{([\s\S]*?)\n\}/)?.[1] ?? '';

beforeEach(() => { useAuthStore.getState().logout(); queryClient.clear(); });

describe('confort mobile', () => {
  it('feuille de style : champs 16 px, boutons et listes 44 x 44 px, classe .tap pour les liens d’action', () => {
    expect(mobileBlock).toMatch(/select,\s*textarea\s*\{\s*font-size: 16px !important;/);
    expect(mobileBlock).toMatch(/button,\s*select,\s*\[role='button'\]\s*\{\s*min-height: 44px;\s*min-width: 44px;/);
    expect(mobileBlock).toMatch(/\.tap\s*\{[^}]*min-height: 44px;/);
  });

  it('en-tête et pied de page : liens d’action marqués .tap ou de 44 px', () => {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter><Header /><Footer /></MemoryRouter>
      </QueryClientProvider>,
    );
    const mobile = screen.getByTestId('header-mobile-actions');
    expect(within(mobile).getByRole('link', { name: tr('nav.register_short') }).className).toMatch(/\btap\b/);
    const footer = screen.getByRole('contentinfo');
    const links = within(footer).getAllByRole('link');
    expect(links.length).toBeGreaterThan(5);
    for (const link of links) expect(link.className).toMatch(/\btap\b|\bmin-h-11\b|\bh-11\b/);
  });
});
