import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import VerifyOTP from '../../pages/Auth/VerifyOTP';
import { tr, trRx } from '../tr';
import en from '../../i18n/en.json';

const { postMock, setTokensMock, setUserMock } = vi.hoisted(() => ({
  postMock: vi.fn(),
  setTokensMock: vi.fn(),
  setUserMock: vi.fn(),
}));

vi.mock('../../services/api', () => ({
  default: {
    post: postMock,
  },
}));

vi.mock('../../store/authStore', () => ({
  useAuthStore: () => ({
    setTokens: setTokensMock,
    setUser: setUserMock,
  }),
}));

type Entry = string | { pathname: string; search: string; state?: unknown };
function renderVerify(initialEntry: Entry = '/verify?phone=%2B221770000000') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/verify" element={<VerifyOTP />} />
      </Routes>
    </MemoryRouter>
  );
}

const fill = (template: string, values: Record<string, string>) => template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => values[k]);

describe('VerifyOTP page', () => {
  beforeEach(() => {
    postMock.mockReset();
    setTokensMock.mockReset();
    setUserMock.mockReset();
  });

  it('renvoie un OTP via /auth/resend-otp et annonce le canal renvoyé par l’API', async () => {
    const user = userEvent.setup();
    postMock.mockResolvedValue({ data: { message: 'ok', delivery: { channels: ['email'], email: 'a***@example.com' } } });
    renderVerify();

    await user.click(screen.getByRole('button', { name: trRx('auth.resend') }));

    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/auth/resend-otp', {
        phone: '+221770000000',
        email: undefined,
      });
    });
    expect(await screen.findByText(fill(tr('auth.otp_sent_email'), { email: 'a***@example.com' }))).toBeInTheDocument();
  });

  it('E2 : renvoi pendant le délai du serveur : code précédent toujours valable, bouton désactivé avec décompte', async () => {
    const user = userEvent.setup();
    postMock.mockResolvedValue({ data: {
      message: 'Votre code précédent est toujours valable : nouveau renvoi possible dans 35 s.',
      code: 'OTP_STILL_VALID', resent: false, retryAfter: 35, delivery: { channels: ['email'], email: 'a***@example.com' },
    } });
    renderVerify();
    await user.click(screen.getByRole('button', { name: trRx('auth.resend') }));

    expect(await screen.findByText(fill(tr('auth.otp_still_valid'), { seconds: '35' }))).toBeInTheDocument();
    expect(screen.queryByText(tr('auth.otp_resent'))).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: fill(tr('auth.otp_resend_in'), { seconds: '35' }) });
    expect(button).toBeDisabled();
  });

  it('E2 : vrai renvoi : « Nouveau code envoyé » et décompte égal au délai du serveur', async () => {
    const user = userEvent.setup();
    postMock.mockResolvedValue({ data: { message: 'Nouveau code envoyé.', resent: true, retryAfter: 45, delivery: { channels: ['email'], email: 'a***@example.com' } } });
    renderVerify();
    await user.click(screen.getByRole('button', { name: trRx('auth.resend') }));

    expect(await screen.findByText(tr('auth.otp_resent'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: fill(tr('auth.otp_resend_in'), { seconds: '45' }) })).toBeDisabled();
  });

  it('E2 : message « code toujours valable » traduit en anglais, avec le délai', () => {
    expect(en.auth.otp_still_valid).toContain('{{seconds}}');
    expect(en.auth.otp_still_valid).toMatch(/previous code is still valid/i);
    expect(tr('auth.otp_still_valid')).toContain('{{seconds}}');
  });

  it('canal réel transmis par l’inscription : e-mail annoncé, jamais un SMS non envoyé', () => {
    renderVerify({ pathname: '/verify', search: '?phone=%2B221770000000&email=awa%40example.com', state: { delivery: { channels: ['email'], email: 'a***@example.com' } } });
    expect(screen.getByText(fill(tr('auth.otp_sent_email'), { email: 'a***@example.com' }))).toBeInTheDocument();
    expect(screen.queryByText(/SMS|\+221770000000/)).not.toBeInTheDocument();
  });

  it('canal inconnu (page rechargée) : texte neutre, aucun numéro mis en avant', () => {
    renderVerify();
    expect(screen.getByText(tr('auth.otp_sent_unknown'))).toBeInTheDocument();
  });

  it('un seul champ (remplissage automatique du code) ; 6 chiffres = envoi et connexion', async () => {
    const user = userEvent.setup();
    postMock.mockResolvedValue({
      data: {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        user: { id: 'user-1', role: 'client' },
      },
    });
    renderVerify();

    const input = screen.getByLabelText(trRx('auth.otp_input_label'));
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    await user.type(input, '123456');

    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/auth/verify-otp', {
        phone: '+221770000000',
        email: undefined,
        code: '123456',
      });
      expect(setTokensMock).toHaveBeenCalledWith('access-token', 'refresh-token');
      expect(setUserMock).toHaveBeenCalledWith({ id: 'user-1', role: 'client' });
    });
  });

  it('code incomplet : bouton actif, motif affiché sous le champ et focus, aucune requête', async () => {
    const user = userEvent.setup();
    renderVerify();
    const input = screen.getByLabelText(trRx('auth.otp_input_label'));
    await user.type(input, '12');
    const verify = screen.getByRole('button', { name: trRx('auth.verify') });
    expect(verify).toBeEnabled();
    await user.click(verify);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(expect.stringContaining(tr('auth.otp_incomplete')));
    expect(input).toHaveFocus();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('indication « Code à 6 chiffres » en taille et espacement normaux (C-D3 : elle était coupée)', () => {
    renderVerify();
    const input = screen.getByPlaceholderText(tr('auth.otp_placeholder'));
    // Le code saisi garde ses grands chiffres espacés ; l'indication, elle, doit tenir dans le champ
    // (mesure Playwright : 403 px de texte pour 260 px de place à 1440 px avant correction).
    expect(input.className).toMatch(/(^|\s)placeholder:tracking-normal(\s|$)/);
    expect(input.className).toMatch(/(^|\s)placeholder:text-base(\s|$)/);
    expect(input.className).toMatch(/(^|\s)placeholder:font-normal(\s|$)/);
  });
});
