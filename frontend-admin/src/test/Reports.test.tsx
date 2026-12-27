/**
 * Signalements et litiges (phase 3).
 * - A-D7 : statut de paiement traduit (« paiement encaissé ») et renvoi vers le menu réel
 *   « Transactions » (il n'existe pas d'entrée « Paiements »).
 * - A-D8 : « Classer sans suite » exige un motif (transmis à l'auteur), affiché ensuite.
 * - A-D14 : « payée » et « libérer les fonds » seulement pour un paiement encaissé (contrat D1 :
 *   réponse `paymentStatus`, `fundsReleased`).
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

const plainReport = (over: Record<string, unknown> = {}) => ({
  id: 'r9', reason: 'fake_profile', description: 'Profil suspect', status: 'pending', createdAt: '2026-12-20T10:00:00.000Z',
  reporter: { email: 'client@example.test', profile: { firstName: 'Koffi', lastName: 'Yao' } },
  reported: { email: 'pro@example.test', profile: { firstName: 'Awa', lastName: 'Ndiaye' } },
  booking: null, ...over,
});

describe('Classer sans suite motivé (A-D8)', () => {
  it('motif obligatoire, transmis au serveur avec le statut', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [plainReport()], meta: { total: 1, totalPages: 1 } } });
    apiMock.patch.mockResolvedValue({ data: { message: 'Signalement mis à jour' } });
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Classer sans suite' }));
    const dialog = screen.getByRole('dialog', { name: 'Classer sans suite' });
    const confirm = within(dialog).getByRole('button', { name: 'Classer' });
    expect(confirm).toBeDisabled();
    expect(within(dialog).getByText('5 caractères minimum.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Motif communiqué/), 'Profil vérifié, aucun manquement.');
    await user.click(confirm);
    await waitFor(() => expect(apiMock.patch).toHaveBeenCalledWith('/admin/reports/r9', { status: 'dismissed', reason: 'Profil vérifié, aucun manquement.' }));
  });

  it('refus du serveur affiché dans la fenêtre (saisie conservée)', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [plainReport()], meta: { total: 1, totalPages: 1 } } });
    apiMock.patch.mockRejectedValue({ response: { status: 422, data: { error: 'Données invalides', errors: { reason: ['Motif : 5 caractères minimum.'] } } } });
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Classer sans suite' }));
    const dialog = screen.getByRole('dialog', { name: 'Classer sans suite' });
    await user.type(within(dialog).getByLabelText(/Motif communiqué/), 'Motif valable');
    await user.click(within(dialog).getByRole('button', { name: 'Classer' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Motif : 5 caractères minimum.');
  });

  it('motif affiché sur un signalement classé sans suite', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [plainReport({ status: 'dismissed', resolutionNote: 'Profil vérifié, aucun manquement.' })], meta: { total: 1, totalPages: 1 } } });
    renderPage();
    const card = await screen.findByRole('article');
    expect(card).toHaveTextContent('Motif : Profil vérifié, aucun manquement.');
  });
});

describe('arbitrage selon l’état réel du paiement (A-D14)', () => {
  async function openDispute(txStatus: string) {
    apiMock.get.mockResolvedValue({ data: { data: [report('r1', txStatus)], meta: { total: 1, totalPages: 1 } } });
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Arbitrer le litige' }));
    return { user, dialog: screen.getByRole('dialog', { name: 'Arbitrer le litige' }) };
  }

  it('paiement encaissé : « payée » et libération des fonds annoncées', async () => {
    const { dialog } = await openDispute('completed');
    expect(dialog).toHaveTextContent('Réservation payée');
    expect(within(dialog).getByLabelText(/libérer les fonds au prestataire/)).toBeInTheDocument();
  });

  it('paiement en cours : jamais « payée » ni « libérer les fonds » ; libération à l’encaissement annoncée', async () => {
    const { user, dialog } = await openDispute('processing');
    expect(dialog).not.toHaveTextContent(/Réservation payée/);
    expect(dialog).toHaveTextContent(/paiement en cours/i);
    expect(within(dialog).queryByLabelText(/libérer les fonds/)).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText(/fonds libérés à l’encaissement/)).toBeInTheDocument();

    apiMock.post.mockResolvedValue({ data: { message: 'Mission validée', status: 'validated', paymentStatus: 'processing', fundsReleased: false } });
    // Aucune décision pré-cochée (E5) : le choix est explicite.
    await user.click(within(dialog).getByLabelText(/Mission réalisée/));
    await user.type(within(dialog).getByLabelText(/Justification/), 'Travail constaté sur photos');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer la décision' }));
    const message = await screen.findByText(/Mission validée/);
    expect(message).toHaveTextContent(/libérés à l’encaissement/);
    expect(message).not.toHaveTextContent(/fonds libérés au prestataire/);
  });

  it('validation d’un paiement encaissé : fonds libérés confirmés par le serveur', async () => {
    const { user, dialog } = await openDispute('completed');
    apiMock.post.mockResolvedValue({ data: { message: 'Mission validée', status: 'validated', paymentStatus: 'completed', fundsReleased: true } });
    await user.click(within(dialog).getByLabelText(/Mission réalisée/));
    await user.type(within(dialog).getByLabelText(/Justification/), 'Travail constaté sur photos');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer la décision' }));
    expect(await screen.findByText(/Mission validée/)).toHaveTextContent(/fonds libérés au prestataire/);
  });
});

/** Réponses exactes du serveur livré par D1 (6dd73d7, admin.controller resolve-dispute). */
describe('arbitrage : message fidèle à la réponse réelle du serveur (A-D14)', () => {
  async function decide(txStatus: string, outcome: 'validate' | 'cancel', data: Record<string, unknown>) {
    apiMock.get.mockResolvedValue({ data: { data: [report('r1', txStatus)], meta: { total: 1, totalPages: 1 } } });
    apiMock.post.mockResolvedValue({ data });
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Arbitrer le litige' }));
    const dialog = screen.getByRole('dialog', { name: 'Arbitrer le litige' });
    await user.click(within(dialog).getByLabelText(outcome === 'cancel' ? /Mission non réalisée/ : /Mission réalisée/));
    await user.type(within(dialog).getByLabelText(/Justification/), 'Décision motivée');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer la décision' }));
    const status = await screen.findByText(new RegExp(String(data.message).slice(0, 15)));
    return status.textContent ?? '';
  }
  const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;

  it('validation, paiement en cours : l’encaissement à venir est annoncé une seule fois', async () => {
    const text = await decide('processing', 'validate', {
      message: 'Mission validée. Paiement en cours : les fonds seront libérés à son encaissement',
      status: 'validated', refundRequired: false, paymentStatus: 'processing', fundsReleased: false,
    });
    expect(count(text, /Paiement en cours/gi)).toBe(1);
    expect(text).not.toMatch(/fonds libérés au prestataire/);
  });

  it('validation, paiement encaissé : la libération des fonds est annoncée une seule fois', async () => {
    const text = await decide('completed', 'validate', {
      message: 'Mission validée : fonds libérés au prestataire',
      status: 'validated', refundRequired: false, paymentStatus: 'completed', fundsReleased: true,
    });
    expect(count(text, /fonds libérés/gi)).toBe(1);
  });

  it('annulation, paiement en cours : jamais « payée », suivi du paiement dans « Transactions »', async () => {
    const text = await decide('processing', 'cancel', {
      message: 'Réservation annulée', status: 'cancelled', refundRequired: true, paymentStatus: 'processing', fundsReleased: false,
    });
    expect(text).not.toMatch(/payée/i);
    expect(text).toMatch(/Paiement en cours/);
    expect(text).toContain('« Transactions »');
  });

  it('annulation, paiement encaissé : remboursement demandé depuis « Transactions »', async () => {
    const text = await decide('completed', 'cancel', {
      message: 'Réservation annulée', status: 'cancelled', refundRequired: true, paymentStatus: 'completed', fundsReleased: false,
    });
    expect(text).toMatch(/Réservation payée : effectuez le remboursement depuis « Transactions »/);
  });
});

/** E5 (A-D17) : chaque ouverture de l'arbitrage repart de zéro, aucune décision pré-cochée. */
describe('arbitrage : aucune décision conservée d’un litige à l’autre (E5)', () => {
  const radios = (dialog: HTMLElement) => within(dialog).getAllByRole('radio') as HTMLInputElement[];

  it('après « annuler » sur un litige, le litige suivant s’ouvre sans décision cochée', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [report('r1', 'completed'), report('r2', 'completed')], meta: { total: 2, totalPages: 1 } } });
    apiMock.post.mockReset();
    apiMock.post.mockResolvedValue({ data: { message: 'Réservation annulée', status: 'cancelled', refundRequired: true } });
    renderPage();
    const user = userEvent.setup();
    const [first] = await screen.findAllByRole('button', { name: 'Arbitrer le litige' });
    await user.click(first);
    let dialog = screen.getByRole('dialog', { name: 'Arbitrer le litige' });
    expect(radios(dialog).some((r) => r.checked)).toBe(false);
    await user.click(within(dialog).getByLabelText(/Mission non réalisée/));
    await user.type(within(dialog).getByLabelText(/Justification/), 'Absence confirmée');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer la décision' }));
    await waitFor(() => expect(apiMock.post).toHaveBeenCalledWith('/admin/bookings/b-r1/resolve-dispute', { outcome: 'cancel', note: 'Absence confirmée' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Arbitrer le litige' })).not.toBeInTheDocument());

    const buttons = await screen.findAllByRole('button', { name: 'Arbitrer le litige' });
    await user.click(buttons[1]);
    dialog = screen.getByRole('dialog', { name: 'Arbitrer le litige' });
    expect(radios(dialog).some((r) => r.checked)).toBe(false);
    expect(within(dialog).getByLabelText(/Justification/)).toHaveValue('');
  });

  it('fenêtre fermée sans confirmer puis rouverte : choix et justification effacés', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [report('r1', 'processing')], meta: { total: 1, totalPages: 1 } } });
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Arbitrer le litige' }));
    let dialog = screen.getByRole('dialog', { name: 'Arbitrer le litige' });
    await user.click(within(dialog).getByLabelText(/Mission non réalisée/));
    await user.type(within(dialog).getByLabelText(/Justification/), 'Brouillon');
    await user.click(within(dialog).getByRole('button', { name: 'Annuler' }));
    await user.click(await screen.findByRole('button', { name: 'Arbitrer le litige' }));
    dialog = screen.getByRole('dialog', { name: 'Arbitrer le litige' });
    expect(radios(dialog).some((r) => r.checked)).toBe(false);
    expect(within(dialog).getByLabelText(/Justification/)).toHaveValue('');
  });

  it('décision obligatoire : sans choix, rien n’est envoyé et le choix est demandé', async () => {
    apiMock.get.mockResolvedValue({ data: { data: [report('r1', 'completed')], meta: { total: 1, totalPages: 1 } } });
    apiMock.post.mockReset();
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Arbitrer le litige' }));
    const dialog = screen.getByRole('dialog', { name: 'Arbitrer le litige' });
    await user.type(within(dialog).getByLabelText(/Justification/), 'Décision motivée');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer la décision' }));
    expect(await within(dialog).findByText('Choisissez une décision.')).toBeInTheDocument();
    expect(apiMock.post).not.toHaveBeenCalled();
    expect(radios(dialog)[0]).toHaveFocus();
  });
});
