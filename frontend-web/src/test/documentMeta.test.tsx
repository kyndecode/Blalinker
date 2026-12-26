/**
 * Titre, description, Open Graph, canonique et langue synchronisés avec la page ET la langue
 * (SEO-01, SEO-02, UX-02). Le HTML statique (robots sans JavaScript) reste en français.
 */
import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import indexHtml from '../../index.html?raw';

vi.mock('react-i18next', async () => (await import('./i18nBilingual')).bilingualModule());

import { testI18n } from './i18nBilingual';
import MetaManager from '../components/layout/MetaManager';
import fr from '../i18n/fr.json';
import en from '../i18n/en.json';

const meta = (sel: string) => document.head.querySelector(sel)?.getAttribute('content');
const canonical = () => document.head.querySelector('link[rel="canonical"]')?.getAttribute('href');

function at(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><MetaManager /></MemoryRouter>);
}

afterEach(async () => { await act(() => testI18n.changeLanguage('fr')); });

describe('balises de tête par page et par langue', () => {
  it('/about : titre, description, og:locale et canonique suivent la langue', async () => {
    at('/about');
    expect(document.title).toMatch(/^À propos \| /);
    expect(meta('meta[name="description"]')).toBe(fr.meta.description.about);
    expect(meta('meta[property="og:locale"]')).toBe('fr_FR');
    expect(canonical()).toBe('https://www.blalinker.com/about');
    expect(document.documentElement.lang).toBe('fr');

    await act(() => testI18n.changeLanguage('en'));
    expect(document.title).toMatch(/^About us \| /);
    expect(meta('meta[name="description"]')).toBe(en.meta.description.about);
    expect(meta('meta[property="og:title"]')).toBe(document.title);
    expect(meta('meta[property="og:locale"]')).toBe('en_GB');
    expect(meta('meta[property="og:locale:alternate"]')).toBe('fr_FR');
    expect(meta('meta[name="twitter:title"]')).toBe(document.title);
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).not.toMatch(/domicile/);
  });

  it('canonique propre à chaque page (plus l’accueil partout), sans paramètre', () => {
    at('/help');
    expect(canonical()).toBe('https://www.blalinker.com/help');
    expect(meta('meta[property="og:url"]')).toBe('https://www.blalinker.com/help');
  });

  it('pages privées et d’authentification : noindex ; pages publiques : index', () => {
    const { unmount } = at('/login');
    expect(meta('meta[name="robots"]')).toBe('noindex, follow');
    unmount();
    at('/contact');
    expect(meta('meta[name="robots"]')).toBe('index, follow');
  });

  it('adresse inconnue : titre « Page introuvable » et noindex', async () => {
    at('/nimporte-quoi');
    expect(document.title).toMatch(/^Page introuvable \| /);
    expect(meta('meta[name="robots"]')).toBe('noindex, follow');
    await act(() => testI18n.changeLanguage('en'));
    expect(document.title).toMatch(/^Page not found \| /);
  });

  it('accueil : titre de marque traduit', async () => {
    at('/');
    const frTitle = document.title;
    await act(() => testI18n.changeLanguage('en'));
    expect(document.title).not.toBe(frTitle);
    expect(canonical()).toBe('https://www.blalinker.com/');
  });
});

describe('HTML statique (robots sans JavaScript)', () => {
  it('aucune canonique ni og:url figée sur l’accueil ; alternative anglaise déclarée', () => {
    expect(indexHtml).not.toMatch(/rel="canonical"/);
    expect(indexHtml).not.toMatch(/og:url/);
    expect(indexHtml).toMatch(/<meta property="og:locale:alternate" content="en_GB" \/>/);
    expect(indexHtml).toMatch(/<html lang="fr">/);
  });
});
