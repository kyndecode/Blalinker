/**
 * Demande de réservation (contre-audit du 28/11/2026) : la date saisie (heure locale) doit partir
 * au format ISO complet exigé par l'API. Avant : valeur brute « 2026-12-01T10:00 » refusée
 * (« Date invalide »), aucune réservation ne pouvait aboutir depuis le site.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../services/api', () => ({ default: apiMock, api: apiMock }));

import BookingNew from '../../pages/Booking/BookingNew';
import { tr } from '../tr';

function renderPage(path = '/bookings/new?provider=p1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/bookings/new" element={<BookingNew />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiMock.get.mockReset();
  apiMock.post.mockReset();
  apiMock.get.mockResolvedValue({ data: { id: 'p1', firstName: 'Awa', lastName: 'Koné', services: [{ id: 's1', title: 'Plomberie', price: 15000 }] } });
});

describe('nouvelle réservation', () => {
  it('date envoyée au format ISO (heure locale convertie), réservation enregistrée', async () => {
    apiMock.post.mockResolvedValue({ data: { id: 'b9' } });
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('option', { name: /Plomberie/ });
    const date = screen.getByLabelText(/Date et heure/);
    await user.clear(date);
    await user.type(date, '2030-06-15T10:30');
    // Collage plutôt que frappe touche par touche : même résultat, sans dépasser le délai
    // quand toute la suite tourne en parallèle.
    await user.click(screen.getByLabelText(/Adresse d'intervention/));
    await user.paste('Cocody, rue des Jardins');
    await user.click(screen.getByLabelText(/Description/));
    await user.paste('Fuite sous l’évier de la cuisine.');
    await user.click(screen.getByRole('button', { name: /Confirmer la réservation/ }));
    await waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(1), { timeout: 5000 });
    const [, body] = apiMock.post.mock.calls[0];
    expect(body.scheduledAt).toBe(new Date('2030-06-15T10:30').toISOString());
    expect(body.scheduledAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('refus du serveur sur la date : message sous le champ date, pas de faux succès', async () => {
    apiMock.post.mockRejectedValue({ response: { status: 422, data: { error: 'Données invalides', errors: { scheduledAt: ['La date doit être dans le futur.'] } } } });
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('option', { name: /Plomberie/ });
    await user.type(screen.getByLabelText(/Date et heure/), '2030-06-15T10:30');
    // Collage plutôt que frappe touche par touche : même résultat, sans dépasser le délai
    // quand toute la suite tourne en parallèle.
    await user.click(screen.getByLabelText(/Adresse d'intervention/));
    await user.paste('Cocody, rue des Jardins');
    await user.click(screen.getByLabelText(/Description/));
    await user.paste('Fuite sous l’évier de la cuisine.');
    await user.click(screen.getByRole('button', { name: /Confirmer la réservation/ }));
    expect(await screen.findByText('La date doit être dans le futur.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByLabelText(/Date et heure/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(/a été envoyée/)).not.toBeInTheDocument();
  });
});

describe('nouvelle réservation : cas limites (E2E-12, E2E-18)', () => {
  it('heure minimale proposée en heure LOCALE (maintenant + 1 h), pas en UTC', async () => {
    renderPage();
    await screen.findByRole('option', { name: /Plomberie/ });
    const min = screen.getByLabelText(/Date et heure/).getAttribute('min') ?? '';
    // Chaîne datetime-local lue comme une heure locale : à moins de 2 minutes de maintenant + 1 h.
    const gap = Math.abs(new Date(min).getTime() - (Date.now() + 60 * 60 * 1000));
    expect(min).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(gap).toBeLessThan(2 * 60 * 1000);
  });

  it('sans prestataire : invitation à en choisir un, aucun formulaire', async () => {
    renderPage('/bookings/new');
    expect(await screen.findByText(tr('booking_new.no_provider_title'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: tr('booking_new.find_provider') })).toHaveAttribute('href', '/search');
    expect(screen.queryByLabelText(/Date et heure/)).not.toBeInTheDocument();
    expect(apiMock.get).not.toHaveBeenCalled();
  });

  it('prestataire introuvable (404) : même invitation, aucun formulaire', async () => {
    apiMock.get.mockRejectedValue({ response: { status: 404, data: { error: 'Prestataire introuvable', code: 'NOT_FOUND' } } });
    renderPage('/bookings/new?provider=inconnu');
    expect(await screen.findByText(tr('booking_new.no_provider_title'))).toBeInTheDocument();
    expect(screen.queryByLabelText(/Date et heure/)).not.toBeInTheDocument();
  });

  it('adresse d’intervention obligatoire : astérisque comme les autres champs et aria-required (C-D7)', async () => {
    renderPage();
    await screen.findByRole('option', { name: /Plomberie/ });
    const address = screen.getByLabelText(new RegExp(tr('booking.address')));
    expect(address).toHaveAttribute('aria-required', 'true');
    const label = document.querySelector('label[for="booking-address"]') as HTMLElement;
    expect(label.textContent).toMatch(/\*$/);
    // Pas d'attribut « required » natif : la bulle du navigateur ne remplace pas le message du site.
    expect(address).not.toHaveAttribute('required');
  });
});
