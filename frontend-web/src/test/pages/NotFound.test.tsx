/**
 * Page 404 (I18N-04, SEO-04, E2E-08) : traduite (plus de texte français par défaut codé en dur),
 * titre propre et noindex, liens utiles.
 */
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import notFoundSource from '../../pages/NotFound/NotFound.tsx?raw';

vi.mock('react-i18next', async () => (await import('../i18nBilingual')).bilingualModule());

import { testI18n } from '../i18nBilingual';
import NotFound from '../../pages/NotFound/NotFound';
import en from '../../i18n/en.json';

afterEach(async () => { await act(() => testI18n.changeLanguage('fr')); });

describe('page 404', () => {
  it('en anglais : textes anglais, lien vers l’accueil et la recherche, noindex', async () => {
    await act(() => testI18n.changeLanguage('en'));
    render(<MemoryRouter initialEntries={['/page-inexistante']}><NotFound /></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1, name: en.notFound.title })).toBeInTheDocument();
    expect(screen.getByText(en.notFound.description)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: en.notFound.backHome })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: en.notFound.search })).toHaveAttribute('href', '/search');
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, follow');
    expect(document.title).toMatch(/^Page not found \| /);
  });

  it('aucun texte français de repli codé en dur', () => {
    expect(notFoundSource).not.toMatch(/Page introuvable|Retour à l|n'existe pas/);
  });
});
