/**
 * Recherche sur carte (?mode=map), phase 3 :
 * - C-D4 : choisir une catégorie dans le filtre faisait QUITTER la carte (retour à la liste) ;
 *   le fil d'Ariane « Toutes les catégories » aussi. Attendu : rester sur la carte, filtrée.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: getMock } }));
// La carte (Leaflet) ne fonctionne pas sous jsdom.
vi.mock('react-leaflet', () => ({ MapContainer: () => null, TileLayer: () => null, Marker: () => null, Popup: () => null, Circle: () => null, useMap: () => ({}) }));

import SearchPage from '../../pages/Search/SearchPage';
import { tr } from '../tr';

const CATEGORIES = [
  { id: 'c-bat', name: 'Bâtiment & Travaux', slug: 'batiment', iconUrl: 'building', children: [{ id: 's-plomb', name: 'Plomberie', slug: 'plomberie' }] },
  { id: 'c-beaute', name: 'Beauté & Bien-être', slug: 'beaute', iconUrl: 'beauty', children: [{ id: 's-coif', name: 'Coiffeur', slug: 'coiffeur' }] },
];
const EMPTY = { data: [], meta: { total: 0, page: 1, totalPages: 0 } };

function renderAt(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}><Routes><Route path="/search" element={<SearchPage />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  getMock.mockReset();
  getMock.mockImplementation((url: string) => Promise.resolve({ data: url === '/categories' ? CATEGORIES : url === '/providers/search' ? EMPTY : [] }));
});

describe('carte : filtre de catégorie (C-D4)', () => {
  it('choisir une catégorie garde la carte (mode=map)', async () => {
    renderAt('/search?mode=map');
    const select = await screen.findByRole('combobox', { name: tr('search.category') }, { timeout: 5000 });
    await userEvent.setup().selectOptions(select, 'beaute');
    await waitFor(() => expect(vi.mocked(useNavigate)()).toHaveBeenCalledWith('/search?mode=map&category=beaute'));
  });

  it('« Toutes les catégories » du fil d’Ariane reste sur la carte', async () => {
    renderAt('/search?mode=map&category=beaute');
    const crumb = await screen.findByRole('button', { name: tr('search.all_categories') }, { timeout: 5000 });
    await userEvent.setup().click(crumb);
    expect(vi.mocked(useNavigate)()).toHaveBeenCalledWith('/search?mode=map');
  });
});
