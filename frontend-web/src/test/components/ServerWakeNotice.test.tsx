/**
 * Réveil du serveur gratuit (UX-08, PERF-04, E2E-16) : avis superposé (hors du flux, aucun
 * décalage de mise en page), traduit, qui ne clignote plus entre deux essais et disparaît à la
 * première réponse du serveur ; après un échec, bouton « Réessayer ».
 */
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ServerWakeNotice from '../../components/common/ServerWakeNotice';
import { useServerStatus } from '../../services/api';
import appSource from '../../App.tsx?raw';
import { tr } from '../tr';

afterEach(() => { act(() => useServerStatus.getState().markAwake()); });

describe('avis de réveil du serveur', () => {
  it('rien tant qu’aucune requête n’est lente', () => {
    const { container } = render(<ServerWakeNotice />);
    expect(container).toBeEmptyDOMElement();
  });

  it('requête lente : « connexion », superposé en bas (fixed), annoncé', () => {
    act(() => useServerStatus.setState({ awake: false }));
    act(() => useServerStatus.getState().add());
    render(<ServerWakeNotice />);
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent(tr('app.wake_connecting'));
    expect(notice.className).toMatch(/\bfixed\b/);
  });

  it('plus de 20 s : explication du réveil ; pas de disparition entre deux essais', () => {
    act(() => useServerStatus.setState({ awake: false }));
    act(() => useServerStatus.getState().add());
    act(() => useServerStatus.setState({ wakingSince: Date.now() - 25_000 }));
    render(<ServerWakeNotice />);
    expect(screen.getByRole('status')).toHaveTextContent(tr('app.server_waking'));
    act(() => useServerStatus.getState().remove()); // essai abandonné, nouvel essai en cours
    expect(screen.getByRole('status')).toHaveTextContent(tr('app.server_waking'));
    act(() => useServerStatus.getState().markAwake()); // première réponse
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('échec final : message et bouton « Réessayer »', () => {
    act(() => useServerStatus.setState({ awake: false }));
    act(() => useServerStatus.getState().add());
    act(() => useServerStatus.getState().fail());
    render(<ServerWakeNotice />);
    expect(screen.getByRole('status')).toHaveTextContent(tr('app.wake_failed'));
    expect(screen.getByRole('button', { name: tr('app.wake_retry') })).toBeInTheDocument();
  });

  it('plus de bandeau français codé en dur dans le flux de la page', () => {
    expect(appSource).not.toMatch(/Le serveur démarre/);
    expect(appSource).toMatch(/<ServerWakeNotice \/>/);
  });
});
