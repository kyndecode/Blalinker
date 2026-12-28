/**
 * Phase 3, C-D12 : le bouton « Message » de la fiche prestataire ouvrait le formulaire de contact
 * pré-rempli avec l'IDENTIFIANT TECHNIQUE du prestataire (« … contacter le prestataire
 * 53078658-f3ad-… ») ; après l'envoi, la référence était l'identifiant complet. Attendu : le nom
 * du prestataire dans le message, une référence courte (celle de l'administration : 8 caractères).
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Contact from '../../pages/Contact/Contact';
import { tr, trRx } from '../tr';

const { postMock, getMock } = vi.hoisted(() => ({ postMock: vi.fn(), getMock: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { post: postMock, get: getMock } }));

const PROVIDER_ID = '53078658-f3ad-5a3f-9d8a-a2fd4ea6bfe5';
const REQUEST_ID = 'a046bed8-2da7-4959-820f-b7dc1311a88f';

function renderContact(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Contact /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  postMock.mockReset();
  getMock.mockReset();
  getMock.mockImplementation((url: string) => Promise.resolve({ data:
    url === `/providers/${PROVIDER_ID}` ? { id: PROVIDER_ID, profile: { firstName: 'Awa', lastName: 'Koné' }, providerProfile: { businessName: null } }
      : url === '/site/settings' ? { values: {} } : { items: [] } }));
});

describe('contact d’un prestataire depuis sa fiche (C-D12)', () => {
  it('message pré-rempli avec le NOM du prestataire, jamais son identifiant', async () => {
    renderContact(`/contact?subject=support_booking&providerId=${PROVIDER_ID}`);
    const message = screen.getByLabelText(trRx('contact.message')) as HTMLTextAreaElement;
    await waitFor(() => expect(message.value).toContain('Awa Koné'));
    expect(message.value).not.toContain(PROVIDER_ID);
  });

  it('nom commercial préféré quand il existe', async () => {
    getMock.mockImplementation((url: string) => Promise.resolve({ data:
      url === `/providers/${PROVIDER_ID}` ? { profile: { firstName: 'Awa', lastName: 'Koné' }, providerProfile: { businessName: 'Awa Plomberie' } } : { items: [] } }));
    renderContact(`/contact?subject=support_booking&providerId=${PROVIDER_ID}`);
    const message = screen.getByLabelText(trRx('contact.message')) as HTMLTextAreaElement;
    await waitFor(() => expect(message.value).toContain('Awa Plomberie'));
  });

  it('prestataire introuvable : message neutre, sans identifiant', async () => {
    getMock.mockImplementation((url: string) => (url.startsWith('/providers/')
      ? Promise.reject({ response: { status: 404, data: { error: 'Prestataire introuvable' } } })
      : Promise.resolve({ data: { items: [] } })));
    renderContact(`/contact?subject=support_booking&providerId=${PROVIDER_ID}`);
    const message = screen.getByLabelText(trRx('contact.message')) as HTMLTextAreaElement;
    await waitFor(() => expect(message.value).toBe(tr('contact.prefill_provider_unknown')));
  });

  it('référence courte après l’envoi (8 caractères, comme dans l’administration)', async () => {
    postMock.mockResolvedValue({ data: { message: 'ok', requestId: REQUEST_ID } });
    const { container } = renderContact('/contact');
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(trRx('auth.first_name')), 'Awa');
    await user.type(screen.getByLabelText(trRx('auth.last_name')), 'Ndiaye');
    await user.click(screen.getByLabelText(trRx('auth.email')));
    await user.paste('qa.test.blalinker@example.com');
    await user.selectOptions(container.querySelector<HTMLSelectElement>('#contact-country-code')!, 'SN');
    await user.type(container.querySelector<HTMLInputElement>('#contact-phone-local')!, '771234567');
    await user.click(screen.getByLabelText(trRx('contact.message')));
    await user.paste('[TEST QA] Bonjour, ceci est un message de test assez long.');
    await user.click(screen.getByRole('button', { name: tr('contact.submit') }));
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('a046bed8');
    expect(status).not.toHaveTextContent(REQUEST_ID);
  });
});
