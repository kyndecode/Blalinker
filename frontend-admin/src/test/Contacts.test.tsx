/**
 * Page Contacts (phase 3, défauts A-D3, A-D4, A-D5).
 * - A-D3 : chaque demande est atteignable et ouvrable au clavier.
 * - A-D4 : « Mettre à jour et notifier » affiche un succès ou une erreur.
 * - A-D5 : textes accentués (écran et statuts, même si le serveur renvoie « Repondu »).
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import Contacts from '../pages/Contacts';
import { ToastProvider } from '../components/ui/Toast';

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><ToastProvider><Contacts /></ToastProvider></MemoryRouter>
    </QueryClientProvider>,
  );
}

const BASE = {
  userId: null, phone: '0700000000', countryCode: '+225', subject: 'pricing',
  adminResponse: null, handledBy: null, handledAt: null, closedAt: null,
  createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-20T10:00:00.000Z',
};
const ROWS = [
  { ...BASE, id: 'c1aaaaaa-1', firstName: 'Awa', lastName: 'Koné', email: 'awa@example.test', subjectLabel: 'Tarifs', message: 'Combien coûte un devis ?', status: 'new', statusLabel: 'Nouveau' },
  { ...BASE, id: 'c2bbbbbb-2', firstName: 'Koffi', lastName: 'Yao', email: 'koffi@example.test', subjectLabel: 'Compte', message: 'Je ne reçois pas le code.', status: 'answered', statusLabel: 'Repondu' },
];

function mockList() {
  apiMock.get.mockResolvedValue({ data: { data: ROWS, meta: { total: 2, page: 1, limit: 20, totalPages: 1 } } });
}

describe('Contacts : accès au clavier (A-D3)', () => {
  it('chaque demande est un bouton atteignable par Tab et ouvrable par Entrée', async () => {
    mockList();
    renderPage();
    const open = await screen.findByRole('button', { name: /Awa Koné/ });
    expect(screen.getByRole('button', { name: /Koffi Yao/ })).toBeInTheDocument();
    const user = userEvent.setup();
    open.focus();
    expect(open).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'Tarifs' })).toBeInTheDocument();
    expect(open).toHaveAttribute('aria-current', 'true');
  });

  it('la touche Tab atteint la première demande depuis la recherche', async () => {
    mockList();
    renderPage();
    await screen.findByRole('button', { name: /Awa Koné/ });
    const user = userEvent.setup();
    await user.click(screen.getByRole('textbox', { name: /Rechercher/ }));
    // recherche -> filtre statut -> cadre défilant du tableau -> première demande
    await user.tab();
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: /Awa Koné/ })).toHaveFocus();
  });

  it('après ouverture, le focus va sur le détail de la demande', async () => {
    mockList();
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Koffi Yao/ }));
    expect(screen.getByRole('heading', { name: 'Compte' })).toHaveFocus();
  });
});

describe('Contacts : retour de « Mettre à jour et notifier » (A-D4)', () => {
  it('succès confirmé par le serveur : message visible, statut envoyé avec la réponse', async () => {
    mockList();
    let resolvePatch: (v: unknown) => void = () => undefined;
    apiMock.patch.mockReturnValue(new Promise((r) => { resolvePatch = r; }));
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Awa Koné/ }));
    await user.selectOptions(screen.getByLabelText('Changer le statut'), 'answered');
    await user.type(screen.getByRole('textbox', { name: /optionnelle/ }), 'Bonjour, voici nos tarifs.');
    await user.click(screen.getByRole('button', { name: 'Mettre à jour et notifier' }));
    expect(apiMock.patch).toHaveBeenCalledWith('/admin/contacts/c1aaaaaa-1/status', {
      status: 'answered', adminResponse: 'Bonjour, voici nos tarifs.',
    });
    // Aucun succès avant la réponse du serveur, pas de double envoi.
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mise à jour/ })).toBeDisabled();
    resolvePatch({ data: { message: 'Statut de la demande mis à jour', data: { ...ROWS[0], status: 'answered' } } });
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(/Demande mise à jour/);
    expect(status).toHaveTextContent(/Réponse enregistrée/);
    expect(apiMock.patch).toHaveBeenCalledTimes(1);
  });

  it('échec du serveur : message d’erreur affiché sous le bouton, aucun succès', async () => {
    mockList();
    apiMock.patch.mockRejectedValue({ response: { status: 404, data: { error: 'Demande introuvable' } } });
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Koffi Yao/ }));
    await user.click(screen.getByRole('button', { name: 'Mettre à jour et notifier' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Demande introuvable');
    expect(within(alert).queryByText(/mise à jour/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // Le message disparaît quand on change de demande.
    await user.click(screen.getByRole('button', { name: /Awa Koné/ }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});

describe('Contacts : accents (A-D5)', () => {
  const UNACCENTED = /\b(Repondu|Termine|Cloture|Selectionnez|detail|Telephone|Creee|Reponse|reponse|envoye|archivee|cloture|notifie|telephone)\b/;

  function visibleText(): string {
    const placeholders = Array.from(document.querySelectorAll('[placeholder]')).map((el) => el.getAttribute('placeholder'));
    return `${document.body.textContent ?? ''} ${placeholders.join(' ')}`;
  }

  it('statuts affichés avec accents, quel que soit le libellé du serveur', async () => {
    mockList();
    renderPage();
    const row = (await screen.findByRole('button', { name: /Koffi Yao/ })).closest('tr') as HTMLElement;
    expect(within(row).getByText('Répondu')).toBeInTheDocument();
    const filter = screen.getByRole('combobox', { name: 'Filtrer par statut' });
    expect(within(filter).getByRole('option', { name: 'Répondu' })).toBeInTheDocument();
    expect(within(filter).getByRole('option', { name: 'Terminé' })).toBeInTheDocument();
    expect(within(filter).getByRole('option', { name: 'Clôturé' })).toBeInTheDocument();
  });

  it('aucun mot sans accent dans la liste, le détail vide et le détail ouvert', async () => {
    mockList();
    renderPage();
    await screen.findByRole('button', { name: /Awa Koné/ });
    expect(screen.getByText('Sélectionnez une demande')).toBeInTheDocument();
    expect(visibleText()).not.toMatch(UNACCENTED);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Awa Koné/ }));
    await user.selectOptions(screen.getByLabelText('Changer le statut'), 'closed');
    expect(screen.getByText(/Téléphone/)).toBeInTheDocument();
    expect(screen.getByText('Créée le')).toBeInTheDocument();
    expect(visibleText()).not.toMatch(UNACCENTED);
  });
});
