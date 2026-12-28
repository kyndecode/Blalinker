import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import Home from '../../pages/Home/Home';
import { tr } from '../tr';

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: getMock } }));

const NETWORK_ERROR = () => Promise.reject(Object.assign(new Error('Network Error'), { isAxiosError: true }));

/** `null` = API en erreur (réseau, 5xx). Les autres points d'accès renvoient des données vides par défaut. */
function mockApi(stats: unknown[] | null, testimonials: unknown[] | null, extra: Record<string, unknown> = {}) {
  getMock.mockImplementation((url: string) => {
    if (url in extra) return Promise.resolve({ data: extra[url] });
    if (url === '/site/stats') return stats === null ? NETWORK_ERROR() : Promise.resolve({ data: { items: stats } });
    if (url === '/site/testimonials') return testimonials === null ? NETWORK_ERROR() : Promise.resolve({ data: { items: testimonials } });
    if (url === '/categories') return Promise.resolve({ data: [] });
    if (url === '/site/settings') return Promise.resolve({ data: { values: {} } });
    return Promise.resolve({ data: { items: [] } });
  });
}

const calledWith = (url: string) => getMock.mock.calls.some(([u]) => u === url);

function renderHome() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// Chaque test définit sa propre réponse simulée ; l'historique des appels est
// effacé après chaque test (vi.clearAllMocks dans test/setup.ts).

describe('Accueil — aucun chiffre ni témoignage inventé', () => {
  it('n’affiche plus les anciens chiffres codés en dur', async () => {
    mockApi([], []);
    renderHome();
    await waitFor(() => expect(calledWith('/site/testimonials')).toBe(true));
    for (const fake of ['2 000+', '15 000+', '98%', 'Aminata D.', 'Moussa K.', 'Fatoumata B.']) {
      expect(screen.queryByText(fake)).not.toBeInTheDocument();
    }
  });

  it('données insuffisantes (listes vides) : sections chiffres et témoignages masquées', async () => {
    mockApi([], []);
    renderHome();
    await waitFor(() => expect(calledWith('/site/stats') && calledWith('/site/testimonials')).toBe(true));
    expect(screen.queryByTestId('home-stats')).not.toBeInTheDocument();
    expect(screen.queryByTestId('home-testimonials')).not.toBeInTheDocument();
  });

  it('API indisponible : sections masquées, page toujours affichée', async () => {
    mockApi(null, null);
    renderHome();
    await waitFor(() => expect(calledWith('/site/stats') && calledWith('/site/testimonials')).toBe(true));
    expect(screen.queryByTestId('home-stats')).not.toBeInTheDocument();
    expect(screen.queryByTestId('home-testimonials')).not.toBeInTheDocument();
    expect(screen.getByText(tr('home.categories_title'))).toBeInTheDocument();
  });

  it('affiche uniquement les indicateurs réels renvoyés par le serveur', async () => {
    mockApi([
      { key: 'verified_providers', value: 24 },
      { key: 'average_rating', value: 4.6, count: 31 },
    ], []);
    renderHome();
    const section = await screen.findByTestId('home-stats');
    expect(section).toHaveTextContent('24');
    expect(section).toHaveTextContent('4,6/5');
    expect(section).toHaveTextContent(tr('home.stats_verified_providers'));
    expect(section).not.toHaveTextContent(tr('home.stats_completed_missions')); // non renvoyé = non affiché
  });

  it('affiche les avis réels approuvés (nom abrégé, ville, note)', async () => {
    mockApi([], [{
      id: 'r1', rating: 4, comment: 'Intervention rapide et propre.', authorName: 'Koffi Y.', city: 'Abidjan', createdAt: '2026-11-01',
    }]);
    renderHome();
    const section = await screen.findByTestId('home-testimonials');
    expect(section).toHaveTextContent('Intervention rapide et propre.');
    expect(section).toHaveTextContent('Koffi Y.');
    expect(screen.getByRole('img', { name: '4/5' })).toBeInTheDocument();
  });
});

describe('Accueil — contenus administrables', () => {
  it('disponible partout en Afrique : aucun pays cité, aucun appel à la liste des pays', async () => {
    mockApi([], [], { '/site/countries': { items: [{ code: 'XA', name: 'Pays A', dialCode: '+999', currency: 'XOF', defaultLocale: 'fr' }] } });
    renderHome();
    await waitFor(() => expect(calledWith('/site/testimonials')).toBe(true));
    expect(screen.getByTestId('home-countries')).toHaveTextContent(tr('home.available_in'));
    expect(screen.queryByText(/Pays A|Togo|Burkina|Mali|Côte d/)).not.toBeInTheDocument();
    expect(calledWith('/site/countries')).toBe(false);
  });

  it('catégories et titre publiés depuis l’administration remplacent les valeurs intégrées', async () => {
    mockApi([], [], {
      '/categories': [{ id: 'c1', name: 'Électricité', slug: 'electricite', iconUrl: '⚡', children: [{ id: 'c2', name: 'Dépannage', slug: 'depannage' }] }],
      '/site/settings': { values: { 'home.heroTitle': { fr: 'Des pros vérifiés près de chez vous' } } },
    });
    renderHome();
    expect(await screen.findByRole('link', { name: /Électricité/ })).toHaveAttribute('href', '/search?category=electricite');
    // Sous-catégorie : sur la carte et en raccourci du bandeau.
    expect((await screen.findAllByText('Dépannage')).length).toBeGreaterThan(0);
    expect(screen.queryByText(tr('home.categories.batiment.label'))).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Des pros vérifiés près de chez vous' })).toBeInTheDocument();
  });
});

describe('Accueil : catégories (icônes vectorielles, libellés traduits, aucune liste inventée)', () => {
  it('clé d’icône de l’API : icône vectorielle, jamais le mot « building » ; nom traduit par slug', async () => {
    mockApi([], [], { '/categories': [{ id: 'c1', name: 'Batiment & Travaux', slug: 'batiment', iconUrl: 'building', children: [] }] });
    renderHome();
    const label = await screen.findByText(tr('home.categories.batiment.label'));
    const card = label.closest('a, button') as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.querySelector('svg')).not.toBeNull();
    expect(screen.queryByText('building')).not.toBeInTheDocument();
    expect(screen.queryByText('Batiment & Travaux')).not.toBeInTheDocument();
  });

  it('API en erreur : aucune catégorie inventée, message et bouton « Réessayer » qui relance', async () => {
    let fail = true;
    mockApi([], []);
    const base = getMock.getMockImplementation()!;
    getMock.mockImplementation((url: string) => {
      if (url === '/categories') {
        return fail ? NETWORK_ERROR() : Promise.resolve({ data: [{ id: 'c1', name: 'Transport', slug: 'transport', iconUrl: 'transport' }] });
      }
      return base(url);
    });
    renderHome();
    const retry = await screen.findByRole('button', { name: tr('home.categories_retry') });
    expect(screen.getByText(tr('home.categories_error'))).toBeInTheDocument();
    for (const key of ['education', 'emploi', 'reparation', 'nettoyage']) {
      expect(screen.queryByText(tr(`home.categories.${key}.label`))).not.toBeInTheDocument();
    }
    fail = false;
    retry.click();
    expect(await screen.findByText(tr('home.categories.transport.label'))).toBeInTheDocument();
  });

  it('pendant le chargement : squelette annoncé, aucune catégorie intégrée', async () => {
    mockApi([], []);
    const base = getMock.getMockImplementation()!;
    getMock.mockImplementation((url: string) => (url === '/categories' ? new Promise(() => undefined) : base(url)));
    renderHome();
    expect(await screen.findByTestId('home-categories-loading')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText(tr('home.categories.education.label'))).not.toBeInTheDocument();
  });
});

describe('Accueil : raccourcis alignés sur les vraies catégories, liens (E2E-04, E2E-19, UX-05)', () => {
  it('raccourcis = sous-catégories publiées, en liens vers leur catégorie ; cartes en liens', async () => {
    mockApi([], [], { '/categories': [{ id: 'c1', name: 'Batiment & Travaux', slug: 'batiment', iconUrl: 'building', children: [
      { id: 'c2', name: 'Plomberie', slug: 'plomberie' }, { id: 'c3', name: 'Électricité', slug: 'electricite' },
    ] }] });
    renderHome();
    const chips = await screen.findByRole('navigation', { name: tr('home.quick_aria') });
    expect(within(chips).getByRole('link', { name: 'Plomberie' })).toHaveAttribute('href', '/search?category=plomberie');
    expect(within(chips).getByRole('link', { name: 'Électricité' })).toHaveAttribute('href', '/search?category=electricite');
    expect(screen.queryByText(tr('home.quick.ac'))).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: new RegExp(tr('home.categories.batiment.label')) })).toHaveAttribute('href', '/search?category=batiment');
  });

  it('aucune sous-catégorie publiée : aucun raccourci (plus de « Climatisation » qui mène à 0 résultat)', async () => {
    mockApi([], [], { '/categories': [{ id: 'c1', name: 'Transport', slug: 'transport', iconUrl: 'transport', children: [] }] });
    renderHome();
    await screen.findByText(tr('home.categories.transport.label'));
    expect(screen.queryByRole('navigation', { name: tr('home.quick_aria') })).not.toBeInTheDocument();
    for (const k of ['plumber', 'electrician', 'carpenter', 'ac']) expect(screen.queryByText(tr(`home.quick.${k}`))).not.toBeInTheDocument();
  });
});

describe('Accueil : trois garanties sous la recherche (28/12/2026)', () => {
  // Chaque garantie est vraie côté serveur : identité vérifiée (DATA-04, recherche, profil et
  // réservation), réservation en ligne (POST /bookings), avis seulement après une prestation
  // terminée (reviews.controller, 409 BOOKING_NOT_FINISHED). Jamais le sigle « KYC ».
  it('identité vérifiée, réservation en ligne, avis après prestation ; texte blanc plein, aucun « KYC »', async () => {
    mockApi([], []);
    renderHome();
    const trust = screen.getByRole('list', { name: tr('home.trust_aria') });
    const items = within(trust).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items.map((li) => li.textContent)).toEqual([tr('home.trust_identity'), tr('home.trust_booking'), tr('home.trust_reviews')]);
    expect(trust.className).toMatch(/(^|\s)text-white(\s|$)/);
    expect(document.body.textContent).not.toMatch(/KYC/);
  });
});

describe('Accueil : contraste du haut de page (UX-09)', () => {
  // Fond en dégradé : axe ne conclut pas. Calcul manuel sur green-700 (vert le plus clair) :
  // blanc 70 % sur bg-white/10 = 2,87:1 ; blanc plein sur bg-white/10 = 4,17:1 (insuffisant en
  // 12 px) ; blanc plein directement sur le vert = 5,01:1. Couleurs du site conservées : aucune
  // nouvelle teinte, seul le voile blanc qui éclaircissait le fond est retiré.
  it('pastille et raccourcis : texte blanc plein sur le vert du site, sans voile blanc', async () => {
    mockApi([], [], { '/categories': [{ id: 'c1', name: 'Batiment & Travaux', slug: 'batiment', iconUrl: 'building', children: [
      { id: 'c2', name: 'Plomberie', slug: 'plomberie' },
    ] }] });
    renderHome();
    const chips = await screen.findByRole('navigation', { name: tr('home.quick_aria') });
    const pill = screen.getByTestId('home-countries');
    for (const el of [pill, within(chips).getByRole('link', { name: 'Plomberie' })]) {
      expect(el.className).toMatch(/(^|\s)text-white(\s|$)/);
      expect(el.className).not.toMatch(/text-white\/(60|70|80)|(^|\s)bg-white\/10|bg-black/);
    }
  });
});
