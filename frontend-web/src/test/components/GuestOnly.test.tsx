/**
 * Utilisateur déjà connecté sur /login ou /register (E2E-20) : renvoyé vers son tableau de bord
 * au lieu d'un formulaire inutile (risque de second compte). Un visiteur voit le formulaire ; une
 * connexion réussie sur la page n'est pas interceptée (la page choisit elle-même la suite).
 */
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import GuestOnly from '../../components/auth/GuestOnly';
import { useAuthStore } from '../../store/authStore';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<GuestOnly><p>Formulaire</p></GuestOnly>} />
        <Route path="/dashboard" element={<p>Tableau de bord</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => { useAuthStore.getState().logout(); });

describe('pages réservées aux visiteurs', () => {
  it('visiteur : formulaire affiché', () => {
    renderAt('/login');
    expect(screen.getByText('Formulaire')).toBeInTheDocument();
  });

  it('déjà connecté : redirigé vers le tableau de bord', () => {
    useAuthStore.setState({ user: { id: 'u1', role: 'client' }, isAuthenticated: true });
    renderAt('/login');
    expect(screen.getByText('Tableau de bord')).toBeInTheDocument();
  });

  it('connexion réussie sur la page : pas de redirection imposée', () => {
    renderAt('/login');
    act(() => useAuthStore.setState({ user: { id: 'u1', role: 'client' }, isAuthenticated: true }));
    expect(screen.getByText('Formulaire')).toBeInTheDocument();
  });
});
