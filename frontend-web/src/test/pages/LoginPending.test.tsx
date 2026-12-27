/**
 * Phase 3, C-D1 / P-D1 : un compte inscrit dont le code n'a pas été saisi revenait se connecter et
 * restait bloqué sur « Compte non vérifié. Validez le code OTP… » sans lien ni renvoi du code.
 * Attendu : la connexion ouvre la page du code (même adresse ou même numéro), avec une explication
 * et le bouton « Renvoyer le code » ; le mot « OTP » n'apparaît jamais.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { AxiosError } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Login from '../../pages/Auth/Login';
import VerifyOTP from '../../pages/Auth/VerifyOTP';
import fr from '../../i18n/fr.json';
import en from '../../i18n/en.json';
import { classifyApiError } from '../../utils/apiError';
import { tr, trRx } from '../tr';

const { postMock } = vi.hoisted(() => ({ postMock: vi.fn() }));

vi.mock('../../services/api', () => ({ default: { post: postMock } }));
vi.mock('../../store/authStore', () => ({
  useAuthStore: () => ({ setTokens: vi.fn(), setUser: vi.fn() }),
}));

const pendingError = () => Object.assign(new AxiosError('HTTP 403', 'ERR_BAD_REQUEST'), {
  response: { status: 403, data: { error: 'Compte non vérifié. Validez le code OTP reçu pour activer votre compte.', code: 'ACCOUNT_PENDING' } },
});

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes><Route path="/login" element={<Login />} /></Routes>
    </MemoryRouter>,
  );
}

async function signIn(identifier: string) {
  const user = userEvent.setup();
  renderLogin();
  await user.type(screen.getByLabelText(trRx('auth.phone_or_email')), identifier);
  await user.type(screen.getByLabelText(trRx('auth.password')), 'MotDePasse1!');
  await user.click(screen.getByRole('button', { name: trRx('auth.login') }));
}

describe('connexion d’un compte non vérifié (C-D1 / P-D1)', () => {
  beforeEach(() => { postMock.mockReset(); });

  it('adresse e-mail : ouvre la page du code pour cette adresse, sans message d’impasse', async () => {
    postMock.mockRejectedValue(pendingError());
    await signIn('awa@example.com');
    const navigate = vi.mocked(useNavigate)();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/verify?email=awa%40example.com', { state: { pending: true } }));
    expect(screen.queryByText(/OTP/)).not.toBeInTheDocument();
  });

  it('numéro de téléphone : ouvre la page du code pour ce numéro', async () => {
    postMock.mockRejectedValue(pendingError());
    await signIn('+2250700000000');
    const navigate = vi.mocked(useNavigate)();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/verify?phone=%2B2250700000000', { state: { pending: true } }));
  });

  it('page du code ouverte depuis la connexion : explication et bouton « Renvoyer le code »', () => {
    render(
      <MemoryRouter initialEntries={[{ pathname: '/verify', search: '?email=awa%40example.com', state: { pending: true } }]}>
        <Routes><Route path="/verify" element={<VerifyOTP />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('status')).toHaveTextContent(tr('auth.pending_verify_notice'));
    expect(screen.getByRole('button', { name: trRx('auth.resend') })).toBeEnabled();
  });

  it('aucun message du serveur ne montre le mot « OTP » (code incorrect, code expiré)', () => {
    const wrong = Object.assign(new AxiosError('HTTP 422', 'ERR_BAD_REQUEST'), { response: { status: 422, data: { error: 'Code OTP incorrect' } } });
    const expired = Object.assign(new AxiosError('HTTP 422', 'ERR_BAD_REQUEST'), { response: { status: 422, data: { error: 'Code OTP expiré ou introuvable' } } });
    expect(classifyApiError(wrong).message).toBe('Code incorrect');
    expect(classifyApiError(expired).message).toBe('Code expiré ou introuvable');
  });

  it('aucune traduction visible ne contient le mot « OTP »', () => {
    const texts = (node: unknown): string[] => (typeof node === 'string' ? [node]
      : node && typeof node === 'object' ? Object.values(node as Record<string, unknown>).flatMap(texts) : []);
    for (const file of [fr, en]) {
      expect(texts(file).filter((text) => /\bOTP\b/.test(text))).toEqual([]);
    }
  });
});
