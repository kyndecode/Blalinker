/**
 * C-D6 : sous-catégories peu accessibles. Sur l'accueil, les noms de sous-catégories des cartes
 * n'étaient pas cliquables (toute la carte menait à la catégorie principale) ; en mode liste,
 * aucun filtre de sous-catégorie. Attendu : chaque sous-catégorie de carte est un lien vers sa
 * recherche ; en liste, un second choix « Sous-catégorie » affine la catégorie principale.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: getMock } }));
vi.mock('react-leaflet', () => ({ MapContainer: () => null, TileLayer: () => null, Marker: () => null, Popup: () => null, Circle: () => null, useMap: () => ({}) }));

import Home from '../../pages/Home/Home';
import SearchPage from '../../pages/Search/SearchPage';
import { tr } from '../tr';

const CATS = [
  { id: 'c-bat', name: 'Bâtiment & Travaux', slug: 'batiment', iconUrl: 'building', children: [
    { id: 's-plomb', name: 'Plomberie', slug: 'plomberie' },
    { id: 's-elec', name: 'Électricité', slug: 'electricite' },
  ] },
  { id: 'c-tr', name: 'Transport', slug: 'transport', iconUrl: 'transport', children: [] },
];

function mockApi() {
  getMock.mockImplementation((url: string) => {
    if (url === '/categories') return Promise.resolve({ data: CATS });
    if (url === '/search') return Promise.resolve({ data: { data: [], meta: { total: 0, page: 1, totalPages: 0 }, didYouMean: null } });
    if (url === '/site/settings') return Promise.resolve({ data: { values: {} } });
    return Promise.resolve({ data: { items: [] } });
  });
}

function Where() {
  return <output data-testid="location">{useLocation().search}</output>;
}

function renderAt(url: string, element: JSX.Element) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path="*" element={<>{element}<Where /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const lastSearchCategory = () => {
  const calls = getMock.mock.calls.filter(([u]) => u === '/search');
  return (calls[calls.length - 1]?.[1] as { params?: { category?: string } } | undefined)?.params?.category;
};

describe('C-D6 : accueil, sous-catégories cliquables', () => {
  it('chaque sous-catégorie d’une carte mène à sa propre recherche ; la carte garde son lien', async () => {
    mockApi();
    renderAt('/', <Home />);
    const main = await screen.findByRole('link', { name: tr('home.categories.batiment.label') });
    expect(main).toHaveAttribute('href', '/search?category=batiment');
    const card = main.closest('li')!;
    for (const [slug, key] of [['plomberie', 'categories_sub.plomberie'], ['electricite', 'categories_sub.electricite']]) {
      const sub = within(card).getByRole('link', { name: tr(key) });
      expect(sub).toHaveAttribute('href', `/search?category=${slug}`);
      expect(sub.parentElement?.closest('a')).toBeNull(); // pas de lien imbriqué dans un autre lien
    }
  });
});

describe('C-D6 : mode liste, filtre de sous-catégorie', () => {
  it('catégorie principale choisie : « Sous-catégorie » propose ses sous-catégories et affine la recherche', async () => {
    mockApi();
    const user = userEvent.setup();
    renderAt('/search?category=batiment', <SearchPage />);
    const sub = await screen.findByRole('combobox', { name: tr('text_search.subcategory_label') });
    expect(within(sub).getByRole('option', { name: tr('text_search.subcategory_all') })).toBeInTheDocument();
    await user.selectOptions(sub, 'plomberie');
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('category=plomberie'));
    await waitFor(() => expect(lastSearchCategory()).toBe('plomberie'));
    await user.selectOptions(sub, '');
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('category=batiment'));
  });

  it('lien direct vers une sous-catégorie : catégorie principale et sous-catégorie sélectionnées', async () => {
    mockApi();
    renderAt('/search?category=plomberie', <SearchPage />);
    const sub = await screen.findByRole('combobox', { name: tr('text_search.subcategory_label') }) as HTMLSelectElement;
    expect(sub.value).toBe('plomberie');
    expect((screen.getByRole('combobox', { name: tr('text_search.category_label') }) as HTMLSelectElement).value).toBe('batiment');
  });

  it('catégorie sans sous-catégorie, ou aucune catégorie : pas de second choix', async () => {
    mockApi();
    renderAt('/search?category=transport', <SearchPage />);
    await screen.findByRole('option', { name: tr('home.categories.transport.label') });
    expect(screen.queryByRole('combobox', { name: tr('text_search.subcategory_label') })).not.toBeInTheDocument();
  });
});
