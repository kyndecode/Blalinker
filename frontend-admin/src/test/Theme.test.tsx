/**
 * Mode clair / sombre de l'administration : sombre par défaut, bascule mémorisée, libellés FR/EN,
 * script anti-flash (appliqué avant le premier affichage) compatible avec la CSP de Vercel.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import themeInitSource from '../../public/theme-init.js?raw';
import indexHtml from '../../index.html?raw';
import vercelJson from '../../vercel.json?raw';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import ThemeToggle from '../components/ThemeToggle';
import AdminLayout from '../components/AdminLayout';
import AdminLogin from '../pages/Login';
import { ADMIN_THEME_KEY, applyTheme, initTheme, readStoredTheme, useThemeStore } from '../store/themeStore';
import { useAdminAuthStore } from '../store/adminAuthStore';

const root = document.documentElement;

/** Page « fraîche » : aucune classe, aucune préférence, store relu depuis le stockage. */
function resetTheme() {
  localStorage.clear();
  root.className = '';
  root.style.colorScheme = '';
  root.lang = 'fr';
  useThemeStore.setState({ theme: readStoredTheme() });
}

/** Exécute public/theme-init.js comme le navigateur le ferait dans <head>. */
function runThemeInit() {
  new Function(themeInitSource)();
}

beforeEach(resetTheme);
afterEach(() => {
  vi.restoreAllMocks();
});

describe('thème de l’administration', () => {
  it('sombre par défaut sans préférence enregistrée', () => {
    expect(readStoredTheme()).toBe('dark');
    expect(useThemeStore.getState().theme).toBe('dark');
    const stop = initTheme();
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.colorScheme).toBe('dark');
    stop();
  });

  it('bascule clair puis sombre, appliquée à la page et mémorisée', () => {
    applyTheme('dark');
    render(<ThemeToggle />);
    fireEvent.click(screen.getByRole('button', { name: 'Passer en mode clair' }));
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.style.colorScheme).toBe('light');
    expect(localStorage.getItem(ADMIN_THEME_KEY)).toBe('light');

    fireEvent.click(screen.getByRole('button', { name: 'Passer en mode sombre' }));
    expect(root.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem(ADMIN_THEME_KEY)).toBe('dark');
  });

  it('préférence claire relue au démarrage (après rechargement)', () => {
    localStorage.setItem(ADMIN_THEME_KEY, 'light');
    useThemeStore.setState({ theme: readStoredTheme() });
    const stop = initTheme();
    expect(root.classList.contains('dark')).toBe(false);
    render(<ThemeToggle />);
    expect(screen.getByRole('button', { name: 'Passer en mode sombre' })).toBeInTheDocument();
    stop();
  });

  it('suit un changement fait dans un autre onglet', () => {
    const stop = initTheme();
    localStorage.setItem(ADMIN_THEME_KEY, 'light');
    window.dispatchEvent(new StorageEvent('storage', { key: ADMIN_THEME_KEY, newValue: 'light' }));
    expect(root.classList.contains('dark')).toBe(false);
    expect(useThemeStore.getState().theme).toBe('light');
    stop();
  });

  it('libellés en anglais (préférence de langue de l’administration)', () => {
    localStorage.setItem('bla_admin_lang', 'en');
    render(<ThemeToggle />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    expect(screen.getByRole('button', { name: 'Switch to dark mode' })).toBeInTheDocument();
  });

  it('cible tactile de 44 px et icône décorative', () => {
    render(<ThemeToggle />);
    const button = screen.getByTestId('theme-toggle');
    expect(button.className).toContain('h-[44px]');
    expect(button.className).toContain('w-[44px]');
    expect(button).toHaveAttribute('title', 'Passer en mode clair');
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('présent sur l’écran de connexion', () => {
    useAdminAuthStore.getState().logout();
    render(<MemoryRouter><AdminLogin /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Passer en mode clair' })).toBeInTheDocument();
  });

  it('présent dans l’en-tête de l’administration', () => {
    useAdminAuthStore.setState({ user: { id: 'u1', email: 'admin@example.test', role: 'super_admin' }, isAuthenticated: true, accessToken: 't', refreshToken: null });
    apiMock.get.mockResolvedValue({ data: { status: 'ok' } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}><Routes><Route path="/" element={<AdminLayout />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    );
    const header = container.querySelector('header');
    expect(header).not.toBeNull();
    expect(within(header as HTMLElement).getByRole('button', { name: 'Passer en mode clair' })).toBeInTheDocument();
  });
});

describe('script anti-flash (public/theme-init.js)', () => {
  it('sans préférence : sombre', () => {
    runThemeInit();
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.colorScheme).toBe('dark');
  });

  it('préférence « light » : clair, même si la page arrive avec la classe dark', () => {
    root.classList.add('dark');
    localStorage.setItem(ADMIN_THEME_KEY, 'light');
    runThemeInit();
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.style.colorScheme).toBe('light');
  });

  it('valeur invalide : sombre', () => {
    localStorage.setItem(ADMIN_THEME_KEY, 'violet');
    runThemeInit();
    expect(root.classList.contains('dark')).toBe(true);
  });

  it('stockage indisponible : sombre, sans erreur', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError'); });
    expect(runThemeInit).not.toThrow();
    expect(root.classList.contains('dark')).toBe(true);
    expect(readStoredTheme()).toBe('dark');
  });

  it('même clé de stockage que l’application', () => {
    expect(themeInitSource).toContain(`'${ADMIN_THEME_KEY}'`);
  });

  it('chargé de façon synchrone dans <head>, avant l’application ; <html> sombre par défaut', () => {
    const head = indexHtml.slice(indexHtml.indexOf('<head>'), indexHtml.indexOf('</head>'));
    expect(indexHtml).toMatch(/<html[^>]*\bclass="dark"/);
    const tag = head.match(/<script[^>]*src="\/theme-init\.js"[^>]*><\/script>/)?.[0] ?? '';
    expect(tag).not.toBe('');
    expect(tag).not.toMatch(/\b(async|defer|type="module")\b/);
    expect(indexHtml.indexOf('/theme-init.js')).toBeLessThan(indexHtml.indexOf('/src/main.tsx'));
  });

  it('compatible avec la CSP : aucun script en ligne, script-src limité à self', () => {
    const scripts = [...indexHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attrs, body] of scripts) {
      expect(attrs).toMatch(/\bsrc="\/[^/"][^"]*"/); // fichier de la même origine
      expect(body.trim()).toBe('');                  // aucun code en ligne (bloqué par la CSP)
    }
    const config = JSON.parse(vercelJson) as { headers: Array<{ headers: Array<{ key: string; value: string }> }> };
    const csp = config.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
    const scriptSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src ')) ?? '';
    expect(scriptSrc.split(/\s+/).slice(1)).toEqual(["'self'"]);
  });
});
