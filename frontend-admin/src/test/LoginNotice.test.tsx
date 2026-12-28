/**
 * A-D13 (suite) : l'explication de fin de session s'affiche aussi en mode strict de React
 * (serveur de développement), où l'initialiseur d'état est appelé deux fois.
 */
import { StrictMode } from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import AdminLogin from '../pages/Login';
import { ADMIN_NOTICE_KEY } from '../services/sessionNotice';

describe('explication de fin de session', () => {
  it('affichée en mode strict puis effacée (une seule fois)', () => {
    sessionStorage.setItem(ADMIN_NOTICE_KEY, 'Votre session a été fermée. Veuillez vous reconnecter.');
    render(<StrictMode><MemoryRouter><AdminLogin /></MemoryRouter></StrictMode>);
    expect(screen.getByRole('status')).toHaveTextContent('Votre session a été fermée. Veuillez vous reconnecter.');
    expect(sessionStorage.getItem(ADMIN_NOTICE_KEY)).toBeNull();
  });
});
