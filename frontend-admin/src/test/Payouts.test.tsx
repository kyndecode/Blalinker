/** Retraits (phase 3, A-D9) : statuts et moyens de paiement traduits, jamais la valeur brute du serveur. */
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import Payouts from '../pages/Payouts';
import { ToastProvider } from '../components/ui/Toast';
import { paymentMethodLabel } from '../utils/labels';

const row = (id: string, status: string, method: string | null) => ({
  id, amount: 19000, currency: 'XOF', method, destination: '+225 07 00 00 00', status, reference: null,
  createdAt: '2026-12-20T10:00:00.000Z', provider: { email: `${id}@example.test`, profile: { firstName: 'Awa', lastName: id } },
});

describe('Retraits : libellés en français (A-D9)', () => {
  it('statuts et moyens traduits dans le tableau', async () => {
    apiMock.get.mockResolvedValue({ data: {
      data: [row('p1', 'paid', 'bank_transfer'), row('p2', 'approved', 'orange_money'), row('p3', 'rejected', 'mtn_momo'), row('p4', 'pending', 'wave')],
      meta: { total: 4, totalPages: 1 },
    } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><ToastProvider><Payouts /></ToastProvider></MemoryRouter></QueryClientProvider>);
    const table = within(await screen.findByRole('table'));
    expect(await table.findByText('Payé')).toBeInTheDocument();
    expect(table.getByText('Approuvé')).toBeInTheDocument();
    expect(table.getByText('Rejeté')).toBeInTheDocument();
    expect(table.getByText('En attente')).toBeInTheDocument();
    expect(table.getByText('Virement bancaire')).toBeInTheDocument();
    expect(table.getByText('Orange Money')).toBeInTheDocument();
    expect(table.getByText('MTN MoMo')).toBeInTheDocument();
    expect(table.getByText('Wave')).toBeInTheDocument();
    const text = screen.getByRole('table').textContent ?? '';
    expect(text).not.toMatch(/\b(paid|approved|rejected|pending)\b/);
    expect(text).not.toMatch(/Bank|bank|Transfer|_/);
  });

  it('moyen inconnu : lisible (sans tiret bas), absent : tiret', () => {
    expect(paymentMethodLabel('moov_money')).toBe('Moov money');
    expect(paymentMethodLabel(null)).toBe('-');
    expect(paymentMethodLabel('cash')).toBe('Espèces');
  });
});
