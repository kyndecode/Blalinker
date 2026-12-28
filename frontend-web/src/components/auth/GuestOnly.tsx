import { useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';

/**
 * Pages réservées aux visiteurs (connexion, inscription) (E2E-20) : un utilisateur DÉJÀ connecté
 * à l'arrivée est renvoyé vers son tableau de bord (plus de formulaire inutile ni de second
 * compte). L'état est lu à l'arrivée seulement : après une connexion réussie sur la page, c'est
 * la page qui choisit la suite (adresse demandée avant la connexion, vérification du code).
 */
export default function GuestOnly({ children }: { children: ReactNode }) {
  const [alreadySignedIn] = useState(() => useAuthStore.getState().isAuthenticated);
  if (alreadySignedIn) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}
