/**
 * Signalements et litiges (phase 3).
 * - A-D7 : statut de paiement traduit (« paiement encaissé ») et renvoi vers le menu réel
 *   « Transactions » (il n'existe pas d'entrée « Paiements »).
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import Reports from '../pages/Reports';
import { ToastProvider } from '../components/ui/Toast';
import { NAV_GROUPS } from '../components/AdminLayout';

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><ToastProvider><Reports /></ToastProvider></MemoryRouter>
    </QueryClientProvider>,
  );
}

const report = (id: string, txStatus: string) => ({
  id, reason: 'no_show', description: 'Personne n’est venu', status: 'pending', createdAt: '2026-11-21T10:00:00.000Z',
  reporter: { email: 'client@example.test', profile: { firstName: 'Koffi', lastName: 'Yao' } },
  reported: { email: 'pro@example.test', profile: { firstName: 'Awa', lastName: 'Ndiaye' } },
  booking: { id: `b-${id}`, status: 'disputed', amount: '30000', currency: 'XOF', transaction: { status: txStatus } },
});

const MENU_LABELS = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.label));

describe('Signalements : paiement et renvoi (A-D7)', () => {
  it('statut du paiement en français, jamais la valeur brute', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [report('r1', 'completed'), report('r2', 'processing'), report('r3', 'refunded')], meta: { total: 3, totalPages: 1 } } });
    renderPage();
    const cards = await screen.findAllByRole('article');
    expect(cards[0]).toHaveTextContent('paiement encaissé');
    expect(cards[1]).toHaveTextContent('paiement en cours');
    expect(cards[2]).toHaveTextContent('paiement remboursé');
    const text = cards.map((c) => c.textContent).join(' ');
    expect(text).not.toMatch(/\b(completed|processing|refunded)\b/);
  });

  it('après une annulation payée : renvoi vers un menu qui existe (« Transactions »)', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [report('r1', 'completed')], meta: { total: 1, totalPages: 1 } } });
    apiMock.post.mockResolvedValue({ data: { message: 'Réservation annulée', status: 'cancelled', refundRequired: true } });
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Arbitrer le litige' }));
    const dialog = screen.getByRole('dialog', { name: 'Arbitrer le litige' });
    await user.click(within(dialog).getByLabelText(/Mission non réalisée/));
    await user.type(within(dialog).getByLabelText(/Justification/), 'Absence confirmée');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer la décision' }));
    await waitFor(() => expect(apiMock.post).toHaveBeenCalled());
    const message = await screen.findByText(/effectuez le remboursement/);
    const quoted = [...(message.textContent ?? '').matchAll(/«\s*([^»]+?)\s*»/g)].map((m) => m[1]);
    expect(quoted).toContain('Transactions');
    quoted.forEach((name) => expect(MENU_LABELS).toContain(name));
  });
});
