/**
 * Sous-catégories dans la langue affichée : leur nom vient de la base (en français) ; sur le site
 * anglais, raccourcis de l'accueil, aperçu des cartes et puces de la recherche affichaient
 * « Plomberie », « Électricité ». Traduction par slug (`categories_sub.<slug>`), repli sur le
 * nom en base pour une sous-catégorie ajoutée plus tard dans l'administration.
 */
import { act, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async () => (await import('./i18nBilingual')).bilingualModule());
const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));
vi.mock('../services/api', () => ({ default: { get: getMock } }));

import { testI18n } from './i18nBilingual';
import fr from '../i18n/fr.json';
import en from '../i18n/en.json';
import Home from '../pages/Home/Home';
import { categoryLabel } from '../utils/categories';

/** Slugs des sous-catégories du jeu de données (`backend/prisma/seed.ts`). */
const SEED_SUBCATEGORIES = [
  'maconnerie', 'electricite', 'plomberie', 'peinture', 'menuiserie', 'climatisation', 'carrelage',
  'chauffeur-prive', 'taxi', 'livraison', 'demenagement', 'location-vehicule',
  'coiffeur', 'coiffeur-domicile', 'esthetique', 'massage', 'maquillage',
  'cours-domicile', 'soutien-scolaire', 'formation-pro', 'coaching', 'langues',
  'menage-domicile', 'nettoyage', 'nettoyage-bureaux', 'pressing', 'jardinage', 'espaces-verts',
  'dev-web', 'reparation-pc', 'installation-reseau', 'community-manager', 'informatique',
  'mecanicien', 'reparation-electromenager', 'reparation-telephone', 'maintenance-info', 'securite',
  'recherche-emploi', 'publication-offres', 'freelance', 'assistance-rh',
];

afterEach(async () => { await act(() => testI18n.changeLanguage('fr')); });

describe('sous-catégories traduites', () => {
  it('chaque sous-catégorie du jeu de données a un nom FR et EN', () => {
    const frSub = (fr as unknown as { categories_sub?: Record<string, string> }).categories_sub ?? {};
    const enSub = (en as unknown as { categories_sub?: Record<string, string> }).categories_sub ?? {};
    const missing = SEED_SUBCATEGORIES.filter((slug) => !frSub[slug] || !enSub[slug]);
    expect(missing).toEqual([]);
  });

  it('categoryLabel : catégorie, sous-catégorie, puis nom en base', async () => {
    await act(() => testI18n.changeLanguage('en'));
    const t = testI18n.t.bind(testI18n);
    expect(categoryLabel(t, 'batiment', 'Batiment & Travaux')).toBe(en.home.categories.batiment.label);
    expect(categoryLabel(t, 'plomberie', 'Plomberie')).toBe('Plumbing');
    expect(categoryLabel(t, 'nouvelle-sous-cat', 'Nouvelle')).toBe('Nouvelle');
  });

  it('accueil en anglais : raccourcis et aperçu des cartes en anglais, liens par slug', async () => {
    getMock.mockImplementation((url: string) => Promise.resolve({ data: url === '/categories'
      ? [{ id: 'c1', name: 'Batiment & Travaux', slug: 'batiment', iconUrl: 'building', children: [
        { id: 'c2', name: 'Plomberie', slug: 'plomberie' }, { id: 'c3', name: 'Électricité', slug: 'electricite' }] }]
      : url === '/site/settings' ? { values: {} } : { items: [] } }));
    await act(() => testI18n.changeLanguage('en'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><Home /></MemoryRouter></QueryClientProvider>);
    const chips = await screen.findByRole('navigation', { name: en.home.quick_aria });
    expect(within(chips).getByRole('link', { name: 'Plumbing' })).toHaveAttribute('href', '/search?category=plomberie');
    expect(within(chips).getByRole('link', { name: 'Electrical work' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Plomberie|Électricité/);
  });
});
