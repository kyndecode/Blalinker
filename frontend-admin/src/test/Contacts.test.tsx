/**
 * Page Contacts (phase 3, défauts A-D3, A-D4, A-D5).
 * - A-D3 : chaque demande est atteignable et ouvrable au clavier.
 */
import { render, screen } from '@testing-library/react';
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
