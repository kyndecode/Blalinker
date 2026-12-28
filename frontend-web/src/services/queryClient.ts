import { QueryClient } from '@tanstack/react-query';

/**
 * Cache des requêtes, partagé par l'application. Exporté pour pouvoir être vidé à la
 * déconnexion : aucune donnée privée (profil, réservations, notifications) ne doit rester
 * affichable après la fin de la session.
 *
 * Aucun nouvel essai automatique ici (PERF-05, E2E-16) : le client API rejoue déjà une fois
 * les pannes réseau et les 5xx (serveur en réveil). Les deux couches se multipliaient (jusqu'à
 * 30 requêtes par page en panne) et une erreur 404/403 était rejouée 3 fois (page vide
 * pendant 10 s). Une erreur 4xx n'est jamais rejouée.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime:  5 * 60 * 1000,  // 5 minutes
      gcTime:     30 * 60 * 1000, // 30 minutes
      retry:      () => false,
    },
  },
});
