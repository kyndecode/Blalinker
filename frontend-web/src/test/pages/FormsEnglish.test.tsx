/**
 * Formulaires publics en anglais (I18N-03, E2E-07, E2E-15, UX-06) : les messages de validation
 * suivent la langue affichée (plus de « Le prénom est requis » sur le site anglais), et chaque
 * message dit ce qui ne va pas (longueur du numéro, e-mail manquant).
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import registerSource from '../../pages/Auth/Register.tsx?raw';
import contactSource from '../../pages/Contact/Contact.tsx?raw';

vi.mock('react-i18next', async () => (await import('../i18nBilingual')).bilingualModule());
const { postMock, getMock } = vi.hoisted(() => ({ postMock: vi.fn(), getMock: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { post: postMock, get: getMock } }));

import { testI18n } from '../i18nBilingual';
import Register from '../../pages/Auth/Register';
import Contact from '../../pages/Contact/Contact';
import en from '../../i18n/en.json';

function renderPage(ui: JSX.Element, path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>);
}

beforeEach(async () => {
  getMock.mockImplementation((url: string) => Promise.resolve({ data: url === '/site/settings' ? { values: {} } : { items: [] } }));
  await act(() => testI18n.changeLanguage('en'));
});
afterEach(async () => { await act(() => testI18n.changeLanguage('fr')); });

describe('inscription en anglais', () => {
  it('envoi vide : messages anglais sous les champs, aucune requête', async () => {
    const user = userEvent.setup();
    renderPage(<Register />, '/register');
    await user.click(screen.getByRole('button', { name: en.auth.register_submit }));
    expect(await screen.findByText(en.auth.first_name_required)).toBeInTheDocument();
    expect(screen.getByText(en.auth.last_name_required)).toBeInTheDocument();
    expect(screen.getByText(en.auth.phone_required)).toBeInTheDocument();
    expect(screen.getByText(en.auth.email_required)).toBeInTheDocument();
    expect(screen.getByText(en.errors.password_required)).toBeInTheDocument();
    expect(screen.queryByText(/requis|invalide|caractères/i)).not.toBeInTheDocument();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('numéro trop court : longueur attendue (et non « numéro requis »)', async () => {
    const user = userEvent.setup();
    renderPage(<Register />, '/register');
    await user.selectOptions(screen.getByLabelText(new RegExp(`^${en.auth.phone_country}`)), 'SN');
    await user.type(screen.getByPlaceholderText(en.auth.phone_local_placeholder), '0512');
    await user.click(screen.getByRole('button', { name: en.auth.register_submit }));
    expect(await screen.findByText(/digits expected for this country/)).toBeInTheDocument();
    expect(screen.queryByText(en.auth.phone_required)).not.toBeInTheDocument();
  });

  it('aucun message de validation français codé en dur', () => {
    expect(registerSource).not.toMatch(/'Le prénom est requis'|'Email invalide'|Numero invalide|'Au moins une majuscule'/);
  });
});

describe('contact en anglais', () => {
  it('envoi vide : messages anglais', async () => {
    const user = userEvent.setup();
    renderPage(<Contact />, '/contact');
    await user.click(screen.getByRole('button', { name: en.contact.submit }));
    expect(await screen.findByText(en.auth.first_name_required)).toBeInTheDocument();
    expect(screen.getByText(en.auth.email_required)).toBeInTheDocument();
    expect(screen.getByText(en.contact.message_too_short)).toBeInTheDocument();
    expect(screen.queryByText(/requis|invalide|trop court/i)).not.toBeInTheDocument();
  });

  it('aucun message français codé en dur', () => {
    expect(contactSource).not.toMatch(/'Prénom requis'|'Email invalide'|'Message trop court'|Bonjour, je souhaite/);
  });
});
