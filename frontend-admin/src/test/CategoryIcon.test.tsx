/**
 * Icônes de catégories : la clé enregistrée (« building », « transport »…), l'émoji du seed ou le
 * slug donnent la même icône vectorielle que sur le site public ; jamais de texte brut affiché.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import {
  Briefcase, Car, GraduationCap, HardHat, Laptop, Scissors, SprayCan, Tag, Wrench, type LucideIcon,
} from 'lucide-react';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import CategoryIcon, { BY_KEY, ICON_OPTIONS, iconChoiceOf, resolveCategoryIcon } from '../components/CategoryIcon';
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

describe('choix du formulaire', () => {
  it('une option par clé du site, rien d’autre', () => {
    expect(ICON_OPTIONS.map((o) => o.key).sort()).toEqual(Object.keys(BY_KEY).sort());
  });
  it('valeur enregistrée -> choix : clé, émoji converti en clé, image, vide, inconnue conservée', () => {
    expect(iconChoiceOf('building')).toBe('building');
    expect(iconChoiceOf(' Digital ')).toBe('digital');
    for (const [emoji, icon] of EMOJIS) {
      expect(BY_KEY[iconChoiceOf(emoji)]).toBe(icon);
    }
    expect(iconChoiceOf('https://res.cloudinary.com/demo/a.png')).toBe('image');
    expect(iconChoiceOf('')).toBe('');
    expect(iconChoiceOf(null)).toBe('');
    expect(iconChoiceOf('icone-inconnue')).toBe('custom');
    expect(iconChoiceOf('\u{1F3E0}')).toBe('custom');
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
    // Sous-catégories repliées par défaut : on les déplie pour vérifier toutes les pastilles.
    fireEvent.click(await screen.findByRole('button', { name: 'Tout déplier' }));
    await screen.findByText('Plomberie');
    const tiles = screen.getAllByTestId('category-icon');
    expect(tiles).toHaveLength(6);
    for (const tile of tiles) {
      expect(tile.className).toContain('shrink-0');
      expect(tile.className).toContain('overflow-hidden');
      expect(tile.textContent).toBe('');
      expect(tile.querySelector('svg')).not.toBeNull();
    }
    // Pastille de chaque ligne, retrouvée par le nom affiché (la première de sa ligne).
    const tileOf = (name: string) => within(screen.getByText(name).closest('li') as HTMLElement).getAllByTestId('category-icon')[0];
    expect(tileOf('Batiment & Travaux').querySelector('.lucide-hard-hat')).not.toBeNull();
    expect(tileOf('Plomberie').querySelector('.lucide-tag')).not.toBeNull();
    expect(tileOf('Transport & Deplacement').querySelector('.lucide-car')).not.toBeNull();
    expect(tileOf('Beaute & Bien-etre').querySelector('.lucide-scissors')).not.toBeNull();
    expect(tileOf('Informatique & Digital').querySelector('.lucide-laptop')).not.toBeNull();
    expect(tileOf('Autre').querySelector('.lucide-tag')).not.toBeNull();
    for (const raw of ['building', 'beauty', 'digital', 'icone-inconnue']) {
      expect(screen.queryByText(raw)).toBeNull();
    }
    // Le bloc texte voisin peut rétrécir sans pousser l'icône.
    const name = screen.getByText('Batiment & Travaux');
    expect(name.className).toContain('truncate');
    expect(tileOf('Batiment & Travaux').nextElementSibling?.className).toContain('min-w-0');
  });
});
