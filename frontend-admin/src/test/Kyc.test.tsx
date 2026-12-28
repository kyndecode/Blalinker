/**
 * Phase 3, contrat serveur D1 (cc46a53) :
 * - A-D1 : GET /admin/providers au format imbriqué (profile, providerProfile) : lignes lisibles ;
 * - A-D2 : état de la pièce `profile.kycStatus` (none | pending | rejected | verified), filtre
 *   `?kyc=pending` (« À traiter »), pièce refusée affichée comme telle et non validable.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import Providers from '../pages/Providers';
import Users from '../pages/Users';
import { ToastProvider } from '../components/ui/Toast';
import { useAdminAuthStore } from '../store/adminAuthStore';

const base = { phone: null, role: 'provider', adminTitle: null, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', lastLoginAt: null };
const PROVIDERS = [
  { ...base, id: 'p1', email: 'awa@example.test', status: 'active',
    profile: { firstName: 'Awa', lastName: 'Koné', city: 'Abidjan', idVerified: true, kycStatus: 'verified', idRejectedAt: null, idRejectionReason: null },
    providerProfile: { isAvailable: true, ratingAverage: 4.5, ratingCount: 2, completedJobs: 12 } },
  { ...base, id: 'p2', email: 'koffi@example.test', status: 'pending',
    profile: { firstName: 'Koffi', lastName: 'Yao', city: 'Bouaké', idVerified: false, kycStatus: 'pending', idRejectedAt: null, idRejectionReason: null },
    providerProfile: { isAvailable: false, ratingAverage: 0, ratingCount: 0, completedJobs: 0 } },
  { ...base, id: 'p3', email: 'moussa@example.test', status: 'active',
    profile: { firstName: 'Moussa', lastName: 'Diallo', city: null, idVerified: false, kycStatus: 'rejected', idRejectedAt: '2026-12-27T09:05:00.000Z', idRejectionReason: 'Pièce illisible' },
    providerProfile: { isAvailable: true, ratingAverage: 0, ratingCount: 0, completedJobs: 3 } },
  { ...base, id: 'p4', email: 'fatou@example.test', status: 'pending',
    profile: { firstName: 'Fatou', lastName: 'Sow', city: 'Dakar', idVerified: false, kycStatus: 'none', idRejectedAt: null, idRejectionReason: null },
    providerProfile: null },
];

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <Routes>
            <Route path="/providers" element={<Providers />} />
            <Route path="/users" element={<Users />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  Object.values(apiMock).forEach((m) => m.mockReset());
  // Super-administrateur : toutes les actions (les permissions sont testées dans Permissions.test.tsx).
  useAdminAuthStore.getState().setTokens('jeton', null, { id: 's1', role: 'super_admin' });
});

describe('Prestataires lisibles (A-D1)', () => {
  it('nom, contact, ville, note, missions, identité et statut renseignés', async () => {
    apiMock.get.mockResolvedValue({ data: { data: PROVIDERS, meta: { total: 4, totalPages: 1 } } });
    renderAt('/providers');
    const row = (await screen.findByText('Awa Koné')).closest('tr') as HTMLElement;
    expect(within(row).getByText('awa@example.test')).toBeInTheDocument();
    expect(within(row).getByText('Abidjan')).toBeInTheDocument();
    expect(within(row).getByText('4.5 (2)')).toBeInTheDocument();
    expect(within(row).getByText('12')).toBeInTheDocument();
    expect(within(row).getByText('Vérifiée')).toBeInTheDocument();
    expect(within(row).getByText('Actif')).toBeInTheDocument();
  });
});

describe('pièce d’identité (A-D2)', () => {
  it('état de chaque pièce en toutes lettres : vérifiée, à traiter, refusée (motif), aucune', async () => {
    apiMock.get.mockResolvedValue({ data: { data: PROVIDERS, meta: { total: 4, totalPages: 1 } } });
    renderAt('/providers');
    const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement;
    expect(within(await rowOf('Koffi Yao')).getByText('À traiter')).toBeInTheDocument();
    const refused = await rowOf('Moussa Diallo');
    expect(within(refused).getByText('Refusée')).toBeInTheDocument();
    expect(within(refused).getByText(/Pièce illisible/)).toBeInTheDocument();
    expect(within(await rowOf('Fatou Sow')).getByText('Aucune pièce')).toBeInTheDocument();
  });

  it('filtre « À traiter » envoyé au serveur (kyc=pending), aussi depuis l’adresse', async () => {
    apiMock.get.mockResolvedValue({ data: { data: PROVIDERS, meta: { total: 4, totalPages: 1 } } });
    const user = userEvent.setup();
    const { unmount } = renderAt('/providers');
    await screen.findByText('Awa Koné');
    await user.selectOptions(screen.getByLabelText('Pièce d’identité'), 'pending');
    await waitFor(() => expect(apiMock.get).toHaveBeenLastCalledWith('/admin/providers', { params: expect.objectContaining({ kyc: 'pending' }) }));
    unmount();

    apiMock.get.mockClear();
    renderAt('/providers?kyc=pending');
    await screen.findByText('Awa Koné');
    expect(apiMock.get).toHaveBeenCalledWith('/admin/providers', { params: expect.objectContaining({ kyc: 'pending' }) });
    expect(screen.getByLabelText('Pièce d’identité')).toHaveValue('pending');
  });

  it('chaque prestataire mène à sa fiche (vérification de la pièce)', async () => {
    apiMock.get.mockResolvedValue({ data: { data: PROVIDERS, meta: { total: 4, totalPages: 1 } } });
    renderAt('/providers');
    const link = await screen.findByRole('link', { name: 'Ouvrir la fiche de Koffi Yao' });
    expect(link).toHaveAttribute('href', '/users?open=p2');
  });

  const DETAIL = (profile: Record<string, unknown>) => ({
    id: 'p3', email: 'moussa@example.test', phone: null, role: 'provider', status: 'active', createdAt: '2026-12-01T00:00:00.000Z', lastLoginAt: null,
    profile: { firstName: 'Moussa', lastName: 'Diallo', idVerified: false, hasIdDocument: true, ...profile },
    _count: { clientBookings: 0, providerBookings: 3, receivedReviews: 0 },
  });
  function mockUser(profile: Record<string, unknown>) {
    apiMock.get.mockImplementation(async (url: string) => {
      if (url === '/admin/users') return { data: { data: [], meta: { total: 0, totalPages: 1 } } };
      if (url === '/admin/users/p3') return { data: DETAIL(profile) };
      if (url === '/admin/users/p3/activity') return { data: { lastLoginAt: null, failedAttempts: 0, lockedUntil: null, logins: [], sessions: [] } };
      throw new Error(url);
    });
  }

  it('fiche ouverte depuis Prestataires ; pièce refusée : date, motif, plus de « Valider »', async () => {
    mockUser({ kycStatus: 'rejected', idRejectedAt: '2026-12-27T09:05:00.000Z', idRejectionReason: 'Pièce illisible' });
    renderAt('/users?open=p3');
    const dialog = await screen.findByRole('dialog', { name: 'Moussa Diallo' });
    expect(await within(dialog).findByText(/Pièce refusée le 27\/12\/2026/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Pièce illisible/)).toBeInTheDocument();
    expect(within(dialog).getByText(/nouvelle pièce/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Valider l’identité/ })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Refuser la pièce/ })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/en attente de vérification/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Voir la pièce/ })).toBeInTheDocument();
  });

  it('pièce à traiter : Valider et Refuser proposés', async () => {
    mockUser({ kycStatus: 'pending', idRejectedAt: null, idRejectionReason: null });
    renderAt('/users?open=p3');
    const dialog = await screen.findByRole('dialog', { name: 'Moussa Diallo' });
    expect(await within(dialog).findByText(/Pièce déposée, en attente de vérification/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Valider l’identité/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Refuser la pièce/ })).toBeInTheDocument();
  });
});
