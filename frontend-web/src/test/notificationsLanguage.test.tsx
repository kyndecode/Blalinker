/**
 * Phase 3, C-D10 / P-D16 : notifications enregistrées en français par le serveur et affichées
 * telles quelles sur le site anglais. Contrat D1 (62aab64) : chaque notification reçoit
 * `i18n: { key, params } | null` ; le site affiche le texte de SA langue (clés
 * notifications.types.<key>), et le texte enregistré quand `i18n` est null (anciennes notifications).
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async () => (await import('./i18nBilingual')).bilingualModule());
const { apiMock } = vi.hoisted(() => ({ apiMock: { get: vi.fn(), patch: vi.fn() } }));
vi.mock('../services/api', () => ({ default: apiMock }));

import { testI18n } from './i18nBilingual';
import en from '../i18n/en.json';
import fr from '../i18n/fr.json';
import NotificationsPage from '../pages/Notifications/NotificationsPage';
import NotificationBell from '../components/notifications/NotificationBell';
import { notificationText } from '../utils/notificationText';

const now = new Date().toISOString();
const n = (id: string, type: string, title: string, body: string, i18n: unknown, extra: Record<string, unknown> = {}) => ({
  id, type, title, body, data: { link: '/bookings/b1', ...extra }, isRead: false, createdAt: now, i18n,
});

const LIST = {
  data: [
    n('n1', 'booking.accepted', 'Réservation acceptée', 'Le prestataire a accepté votre demande.', { key: 'booking.accepted', params: {} }),
    n('n2', 'booking.rejected', 'Réservation refusée', 'Le prestataire n’est pas disponible pour cette demande. Motif : Date trop proche', { key: 'booking.rejected', params: { reason: 'Date trop proche' } }),
    n('n3', 'booking.created', 'Nouvelle demande de réservation', 'Un client vous a envoyé une demande : acceptez-la ou refusez-la.', null),
  ],
  meta: { page: 1, totalPages: 1, total: 3 },
  unreadCount: 3,
};

function renderWith(ui: JSX.Element) {
  apiMock.get.mockResolvedValue({ data: LIST });
  apiMock.patch.mockResolvedValue({ data: {} });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

beforeEach(async () => {
  apiMock.get.mockReset();
  await act(() => testI18n.changeLanguage('en'));
});
afterEach(async () => { await act(() => testI18n.changeLanguage('fr')); });

describe('notifications dans la langue du site (C-D10 / P-D16)', () => {
  it('page Notifications en anglais : textes anglais, motif inséré, ancienne notification en repli', async () => {
    renderWith(<NotificationsPage />);
    expect(await screen.findByText(en.notifications.types.booking.accepted.title)).toBeInTheDocument();
    expect(screen.getByText(en.notifications.types.booking.accepted.body)).toBeInTheDocument();
    expect(screen.getByText(en.notifications.types.booking.rejected.body_reason.replace('{{reason}}', 'Date trop proche'))).toBeInTheDocument();
    expect(screen.queryByText('Réservation acceptée')).not.toBeInTheDocument();
    // Ancienne notification (i18n null) : texte enregistré.
    expect(screen.getByText('Nouvelle demande de réservation')).toBeInTheDocument();
  });

  it('cloche en anglais : titres anglais', async () => {
    renderWith(<NotificationBell />);
    await userEvent.setup().click(await screen.findByRole('button', { name: /Notifications/ }));
    expect(await screen.findByText(en.notifications.types.booking.accepted.title)).toBeInTheDocument();
    expect(screen.queryByText('Réservation acceptée')).not.toBeInTheDocument();
  });

  it('chaque clé du contrat a un titre et un texte en français et en anglais', () => {
    const t = testI18n.getFixedT('en');
    const tFr = testI18n.getFixedT('fr');
    const cases: Array<[string, Record<string, string>]> = [
      ['booking.created', {}], ['booking.accepted', {}], ['booking.rejected', {}], ['booking.rejected', { reason: 'x' }],
      ['booking.started', {}], ['booking.completed', {}], ['booking.validated', {}], ['booking.cancelled', {}],
      ['booking.cancelled', { reason: 'x' }], ['booking.disputed', {}], ['booking.dispute_resolved', { outcome: 'validate' }],
      ['booking.dispute_resolved', { outcome: 'cancel' }], ['review.published', {}], ['review.received', {}],
      ['review.rejected', { reason: 'x' }], ['report.created', { kind: 'dispute' }], ['report.created', { kind: 'report' }],
      ['report.updated', { status: 'resolved' }], ['report.updated', { status: 'dismissed', reason: 'x' }], ['kyc.approved', {}],
      ['kyc.rejected', { reason: 'x' }], ['contact_status', { status: 'answered', subject: 'support_booking' }], ['contact_status', { status: 'closed' }],
    ];
    const stored = { title: 'TEXTE ENREGISTRÉ', body: 'TEXTE ENREGISTRÉ' };
    for (const [key, params] of cases) {
      for (const tr of [t, tFr]) {
        const text = notificationText(tr, { ...stored, i18n: { key, params } });
        expect({ key, params, text }).not.toEqual(expect.objectContaining({ text: expect.objectContaining({ title: stored.title }) }));
        expect(text.body).not.toBe(stored.body);
        expect(text.body).not.toMatch(/\{\{/);
      }
    }
    expect(notificationText(tFr, { ...stored, i18n: { key: 'contact_status', params: { status: 'answered', subject: 'support_booking' } } }).body)
      .toContain(fr.contact.subject_options.support_booking);
  });
});
