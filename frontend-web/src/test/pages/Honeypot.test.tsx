/**
 * Champ piège anti-robot (consigne C1, SEC) : champ « website » invisible pour les humains
 * (hors écran, hors tabulation, ignoré des lecteurs d'écran, sans saisie automatique), toujours
 * envoyé ; vide pour un humain, rempli par un robot (refus silencieux côté serveur).
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Register from '../../pages/Auth/Register';
import Contact from '../../pages/Contact/Contact';
import { tr, trRx } from '../tr';

const { postMock, getMock } = vi.hoisted(() => ({ postMock: vi.fn(), getMock: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { post: postMock, get: getMock } }));

function renderPage(ui: JSX.Element, path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>);
}

function expectHiddenTrap(container: HTMLElement) {
  const trap = container.querySelector<HTMLInputElement>('input[name="website"]');
  expect(trap).not.toBeNull();
  expect(trap).toHaveAttribute('tabindex', '-1');
  expect(trap).toHaveAttribute('autocomplete', 'off');
  expect(trap!.closest('[aria-hidden="true"]')).not.toBeNull();
  expect(trap).toHaveValue('');
}

beforeEach(() => {
  postMock.mockReset();
  getMock.mockImplementation((url: string) => Promise.resolve({ data: url === '/site/settings' ? { values: {} } : { items: [] } }));
  postMock.mockResolvedValue({ data: { message: 'ok', requestId: 'r1' } });
});

describe('champ piège', () => {
  it('inscription : champ caché, envoyé vide', async () => {
    const { container } = renderPage(<Register />, '/register');
    expectHiddenTrap(container);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(trRx('auth.first_name')), 'Awa');
    await user.type(screen.getByLabelText(trRx('auth.last_name')), 'Ndiaye');
    await user.selectOptions(screen.getByLabelText(trRx('auth.phone_country')), 'SN');
    await user.type(screen.getByPlaceholderText(trRx('auth.phone_local_placeholder')), '0771234567');
    await user.click(screen.getByLabelText(trRx('auth.email')));
    await user.paste('qa.test.blalinker@example.com'); // collage : rapide même sous charge
    await user.type(screen.getByLabelText(trRx('auth.password')), 'Secret123');
    await user.click(screen.getByRole('button', { name: trRx('auth.register_submit') }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/auth/register', expect.objectContaining({ website: '' })));
  });

  it('contact : champ caché, envoyé vide', async () => {
    const { container } = renderPage(<Contact />, '/contact');
    expectHiddenTrap(container);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(trRx('auth.first_name')), 'Awa');
    await user.type(screen.getByLabelText(trRx('auth.last_name')), 'Ndiaye');
    await user.click(screen.getByLabelText(trRx('auth.email')));
    await user.paste('qa.test.blalinker@example.com'); // collage : rapide même sous charge
    await user.selectOptions(container.querySelector<HTMLSelectElement>('#contact-country-code')!, 'SN');
    await user.type(container.querySelector<HTMLInputElement>('#contact-phone-local')!, '771234567');
    // « [[ » : crochet littéral pour user-event.
    await user.click(screen.getByLabelText(trRx('contact.message')));
    await user.paste('[TEST QA] Bonjour, ceci est un message de test assez long.');
    await user.click(screen.getByRole('button', { name: tr('contact.submit') }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/contact', expect.objectContaining({ website: '' })));
  });
});
