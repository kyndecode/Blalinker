/**
 * Icônes de catégories : la clé enregistrée (« building », « transport »…), l'émoji du seed ou le
 * slug donnent la même icône vectorielle que sur le site public ; jamais de texte brut affiché.
 */
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import {
  Briefcase, Car, GraduationCap, HardHat, Laptop, Scissors, SprayCan, Tag, Wrench, type LucideIcon,
} from 'lucide-react';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import CategoryIcon, { resolveCategoryIcon } from '../components/CategoryIcon';
import Categories from '../pages/Categories';
import { ToastProvider } from '../components/ui/Toast';

const KEYS: Array<[string, LucideIcon]> = [
  ['building', HardHat], ['transport', Car], ['beauty', Scissors], ['digital', Laptop],
  ['education', GraduationCap], ['cleaning', SprayCan], ['repair', Wrench], ['jobs', Briefcase],
];
// Les 8 émojis de backend/prisma/seed.ts (avec ou sans sélecteur de variante U+FE0F).
const EMOJIS: Array<[string, LucideIcon]> = [
  ['\u{1F3D7}\uFE0F', HardHat], ['\u{1F697}', Car], ['\u{1F487}', Scissors], ['\u{1F393}', GraduationCap],
  ['\u{1F9F9}', SprayCan], ['\u{1F4BB}', Laptop], ['\u{1F527}', Wrench], ['\u{1F4BC}', Briefcase],
];
// Les 8 slugs de premier niveau du seed.
const SLUGS: Array<[string, LucideIcon]> = [
  ['batiment', HardHat], ['transport', Car], ['beaute', Scissors], ['education', GraduationCap],
  ['nettoyage-menage', SprayCan], ['numerique', Laptop], ['reparation', Wrench], ['emploi', Briefcase],
];

describe('résolution de l’icône (même logique que le site public)', () => {
  it.each(KEYS)('clé « %s »', (key, icon) => {
    expect(resolveCategoryIcon(key)).toBe(icon);
    expect(resolveCategoryIcon(` ${key.toUpperCase()} `)).toBe(icon);
  });
  it.each(EMOJIS)('émoji du seed %s', (emoji, icon) => {
    expect(resolveCategoryIcon(emoji)).toBe(icon);
  });
  it.each(SLUGS)('slug « %s » sans icône enregistrée', (slug, icon) => {
    expect(resolveCategoryIcon(null, slug)).toBe(icon);
    expect(resolveCategoryIcon('', slug)).toBe(icon);
  });
  it('clé connue prioritaire sur le slug ; inconnue ou absente : icône Tag', () => {
    expect(resolveCategoryIcon('digital', 'batiment')).toBe(Laptop);
    expect(resolveCategoryIcon('icone-inconnue')).toBe(Tag);
    expect(resolveCategoryIcon(null)).toBe(Tag);
    expect(resolveCategoryIcon('\u{1F3E0}', 'maison')).toBe(Tag);
  });
});

describe('rendu de CategoryIcon', () => {
  it('dessin vectoriel décoratif, aucun texte brut', () => {
    for (const value of ['building', 'transport', 'beauty', 'digital', 'icone-inconnue-tres-longue', '\u{1F487}']) {
      const { container, unmount } = render(<CategoryIcon value={value} />);
      expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
      expect(container.textContent).toBe('');
      unmount();
    }
  });
  it('adresse https : image', () => {
    const { container } = render(<CategoryIcon value="https://res.cloudinary.com/demo/icone.png" />);
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://res.cloudinary.com/demo/icone.png');
    expect(container.querySelector('svg')).toBeNull();
  });
});

describe('page Catégories', () => {
  it('icônes vectorielles dans une pastille fixe, jamais la clé en texte', async () => {
    const cat = (id: string, name: string, slug: string, iconUrl: string | null, parentId: string | null = null) =>
      ({ id, name, slug, description: null, iconUrl, isActive: true, sortOrder: 1, parentId, _count: { services: 0 } });
    apiMock.get.mockResolvedValue({ data: [
      cat('p1', 'Batiment & Travaux', 'batiment', 'building'),
      cat('p2', 'Transport & Deplacement', 'transport', 'transport'),
      cat('p3', 'Beaute & Bien-etre', 'beaute', 'beauty'),
      cat('p4', 'Informatique & Digital', 'numerique', 'digital'),
      cat('p5', 'Autre', 'autre', 'icone-inconnue'),
      cat('c1', 'Plomberie', 'plomberie', null, 'p1'),
    ] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter><ToastProvider><Categories /></ToastProvider></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Plomberie');
    const tiles = screen.getAllByTestId('category-icon');
    expect(tiles).toHaveLength(6);
    for (const tile of tiles) {
      expect(tile.className).toContain('shrink-0');
      expect(tile.className).toContain('overflow-hidden');
      expect(tile.textContent).toBe('');
      expect(tile.querySelector('svg')).not.toBeNull();
    }
    // Ordre affiché : Bâtiment, sa sous-catégorie Plomberie, Transport, Beauté, Informatique, Autre.
    expect(tiles[0].querySelector('.lucide-hard-hat')).not.toBeNull();
    expect(tiles[1].querySelector('.lucide-tag')).not.toBeNull();
    expect(tiles[2].querySelector('.lucide-car')).not.toBeNull();
    expect(tiles[3].querySelector('.lucide-scissors')).not.toBeNull();
    expect(tiles[4].querySelector('.lucide-laptop')).not.toBeNull();
    expect(tiles[5].querySelector('.lucide-tag')).not.toBeNull();
    for (const raw of ['building', 'beauty', 'digital', 'icone-inconnue']) {
      expect(screen.queryByText(raw)).toBeNull();
    }
    // Le bloc texte voisin peut rétrécir sans pousser l'icône.
    const name = screen.getByText('Batiment & Travaux');
    expect(name.className).toContain('truncate');
    expect(within(name.closest('li') as HTMLElement).getByTestId('category-icon').nextElementSibling?.className).toContain('min-w-0');
  });
});
