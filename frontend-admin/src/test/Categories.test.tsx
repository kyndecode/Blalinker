/**
 * Page Catégories réorganisée : catégories principales en cartes, sous-catégories regroupées et
 * repliables, badges lisibles, ligne d'information sans « (s) », actions hiérarchisées, choix
 * visuel de l'icône (valeurs = clés du site public).
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import Categories, { rootServicesLabel, servicesLabel, subcategoriesLabel } from '../pages/Categories';
import { ToastProvider } from '../components/ui/Toast';

const cat = (id: string, name: string, slug: string, iconUrl: string | null, sortOrder: number, parentId: string | null = null, services = 0, isActive = true) =>
  ({ id, name, slug, description: null, iconUrl, isActive, sortOrder, parentId, _count: { services } });
const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const P3 = '33333333-3333-4333-8333-333333333333';
const DATA = [
  cat(P2, 'Transport & Deplacement', 'transport', 'transport', 2),
  cat(P1, 'Batiment & Travaux', 'batiment', 'building', 1, null, 1),
  cat(P3, 'Éducation & Formation', 'education', '\u{1F393}', 3, null, 0, false),
  cat('c2', 'Électricité', 'electricite', null, 2, P1, 3),
  cat('c1', 'Plomberie', 'plomberie', null, 1, P1, 5),
  cat('c3', 'Taxi', 'taxi', null, 1, P2, 0, false),
];

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><ToastProvider><Categories /></ToastProvider></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.get.mockResolvedValue({ data: DATA });
});

describe('libellés', () => {
  it('singulier et pluriel, jamais « (s) »', () => {
    expect(servicesLabel(0)).toBe('Aucune prestation');
    expect(servicesLabel(1)).toBe('1 prestation');
    expect(servicesLabel(5)).toBe('5 prestations');
    expect(subcategoriesLabel(1)).toBe('1 sous-catégorie');
    expect(subcategoriesLabel(2)).toBe('2 sous-catégories');
  });

  // A-D10 (phase 3) : « 1 prestation » affiché alors que les sous-catégories en comptaient 12.
  it('catégorie principale : total avec la part des sous-catégories', () => {
    expect(rootServicesLabel(1, 12)).toBe('13 prestations (1 directe, 12 dans les sous-catégories)');
    expect(rootServicesLabel(2, 1)).toBe('3 prestations (2 directes, 1 dans les sous-catégories)');
    expect(rootServicesLabel(0, 12)).toBe('12 prestations dans les sous-catégories');
    expect(rootServicesLabel(0, 1)).toBe('1 prestation dans les sous-catégories');
    expect(rootServicesLabel(4, 0)).toBe('4 prestations');
    expect(rootServicesLabel(0, 0)).toBe('Aucune prestation');
  });
});

describe('organisation de la page', () => {
  it('catégories principales par position, badges lisibles, information sans « (s) »', async () => {
    renderPage();
    const headings = await screen.findAllByRole('heading', { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual(['Batiment & Travaux', 'Transport & Deplacement', 'Éducation & Formation']);
    expect(screen.getByText('3 catégories principales, 3 sous-catégories.')).toBeInTheDocument();

    const batiment = headings[0].closest('article') as HTMLElement;
    expect(within(batiment).getByText('Active')).toBeInTheDocument();
    expect(within(batiment).getByText('Visible sur l’accueil')).toBeInTheDocument();
    // 1 prestation directe + Plomberie (5) + Électricité (3).
    expect(within(batiment).getByText('Adresse /batiment · 9 prestations (1 directe, 8 dans les sous-catégories) · Position 1')).toBeInTheDocument();
    const education = headings[2].closest('article') as HTMLElement;
    expect(within(education).getByText('Inactive')).toBeInTheDocument();
    expect(within(education).queryByText('Visible sur l’accueil')).toBeNull();
    expect(within(education).getByText('Aucune sous-catégorie')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('(s)');
  });

  it('sous-catégories regroupées sous leur catégorie, repliées puis dépliées, triées par position', async () => {
    const user = userEvent.setup();
    renderPage();
    const toggle = await screen.findByRole('button', { name: '2 sous-catégories' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Plomberie')).toBeNull();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = document.getElementById(toggle.getAttribute('aria-controls') as string) as HTMLElement;
    expect(within(panel).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Plomberie', 'Électricité']);
    expect(within(panel).getByText('Adresse /electricite · 3 prestations · Position 2')).toBeInTheDocument();
    expect(screen.queryByText('Taxi')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Tout déplier' }));
    expect(screen.getByText('Taxi')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tout replier' }));
    expect(screen.queryByText('Plomberie')).toBeNull();
  });

  it('actions : Modifier principal, Activer/Désactiver secondaire, Supprimer à part ; cibles de 44 px', async () => {
    renderPage();
    const edit = await screen.findByRole('button', { name: 'Modifier Batiment & Travaux' });
    const toggle = screen.getByRole('button', { name: 'Désactiver Batiment & Travaux' });
    const remove = screen.getByRole('button', { name: 'Supprimer Batiment & Travaux' });
    expect(edit.className).toContain('bg-green-700');
    expect(toggle.className).not.toContain('bg-green-700');
    expect(remove.className).toContain('text-red-700');
    expect(remove.previousElementSibling).toHaveAttribute('aria-hidden', 'true'); // séparateur
    for (const b of [edit, toggle, remove]) expect(b.className).toContain('min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Activer Éducation & Formation' })).toBeInTheDocument();
  });

  it('désactiver : message de succès seulement après la réponse du serveur, pas de double envoi', async () => {
    const user = userEvent.setup();
    let resolve: (v: unknown) => void = () => {};
    apiMock.put.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderPage();
    const toggle = await screen.findByRole('button', { name: 'Désactiver Batiment & Travaux' });
    await user.click(toggle);
    expect(toggle).toBeDisabled();
    await user.click(toggle);
    expect(apiMock.put).toHaveBeenCalledTimes(1);
    expect(apiMock.put).toHaveBeenCalledWith(`/admin/categories/${P1}`, { isActive: false });
    expect(screen.queryByText('Catégorie mise à jour')).toBeNull();
    resolve({ data: {} });
    expect(await screen.findByText('Catégorie mise à jour')).toBeInTheDocument();
  });
});

describe('formulaire : choix visuel de l’icône', () => {
  it('clé enregistrée présélectionnée ; nouveau choix envoyé comme clé du site', async () => {
    const user = userEvent.setup();
    apiMock.put.mockResolvedValue({ data: {} });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Modifier Batiment & Travaux' }));
    const dialog = screen.getByRole('dialog');
    const group = within(dialog).getByRole('group', { name: 'Icône' });
    expect(within(group).getByRole('radio', { name: 'Bâtiment' })).toBeChecked();
    expect(within(group).getAllByRole('radio')).toHaveLength(10);
    await user.click(within(group).getByRole('radio', { name: 'Numérique' }));
    expect(within(group).getByRole('radio', { name: 'Numérique' })).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalledTimes(1));
    expect(apiMock.put.mock.calls[0][1]).toMatchObject({ iconUrl: 'digital', parentId: null, sortOrder: 1 });
  });

  it('émoji du seed : icône correspondante présélectionnée et enregistrée comme clé', async () => {
    const user = userEvent.setup();
    apiMock.put.mockResolvedValue({ data: {} });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Modifier Éducation & Formation' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: 'Éducation' })).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalledTimes(1));
    expect(apiMock.put.mock.calls[0][1]).toMatchObject({ iconUrl: 'education' });
  });

  it('« Par défaut » efface l’icône (null) ; image : adresse https exigée, motif sous le champ et focus', async () => {
    const user = userEvent.setup();
    apiMock.put.mockResolvedValue({ data: {} });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Modifier Transport & Deplacement' }));
    let dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Image (adresse https)' }));
    const url = within(dialog).getByLabelText(/Adresse de l’image/);
    await user.type(url, 'http://exemple.invalid/a.png');
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    expect(await within(dialog).findByText('Saisissez une adresse qui commence par https://')).toBeInTheDocument();
    expect(url).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(url).toHaveFocus());
    expect(apiMock.put).not.toHaveBeenCalled();

    await user.clear(url);
    await user.type(url, 'https://res.cloudinary.com/demo/icone.png');
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalledTimes(1));
    expect(apiMock.put.mock.calls[0][1]).toMatchObject({ iconUrl: 'https://res.cloudinary.com/demo/icone.png' });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Modifier Batiment & Travaux' }));
    dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Par défaut' }));
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalledTimes(2));
    expect(apiMock.put.mock.calls[1][1]).toMatchObject({ iconUrl: null });
  });

  it('valeur inconnue conservée telle quelle si aucune icône n’est choisie', async () => {
    const user = userEvent.setup();
    apiMock.get.mockResolvedValue({ data: [cat(P1, 'Autre', 'autre', 'cle-maison', 1)] });
    apiMock.put.mockResolvedValue({ data: {} });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Modifier Autre' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Valeur actuelle non reconnue : « cle-maison »/)).toBeInTheDocument();
    for (const radio of within(dialog).getAllByRole('radio')) expect(radio).not.toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalledTimes(1));
    expect(apiMock.put.mock.calls[0][1]).toMatchObject({ iconUrl: 'cle-maison' });
  });

  it('ajouter une sous-catégorie : catégorie principale et position suivante préremplies', async () => {
    const user = userEvent.setup();
    apiMock.post.mockResolvedValue({ data: {} });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Ajouter une sous-catégorie à Batiment & Travaux' }));
    const dialog = screen.getByRole('dialog', { name: 'Nouvelle sous-catégorie' });
    expect(within(dialog).getByLabelText('Catégorie principale')).toHaveValue(P1);
    expect(within(dialog).getByLabelText('Position')).toHaveValue(3);
    await user.type(within(dialog).getByLabelText(/^Nom/), 'Peinture');
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(1));
    expect(apiMock.post.mock.calls[0][1]).toMatchObject({ name: 'Peinture', slug: 'peinture', parentId: P1, sortOrder: 3, iconUrl: null, description: null });
  });
});
