import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AdminUser {
  id:    string;
  email?: string;
  role:  'admin' | 'super_admin';
}

interface AdminAuthState {
  user:         AdminUser | null;
  /**
   * Jeton d'accès : en MÉMOIRE seulement (A-D13). Avant : conservé dans le localStorage, il
   * survivait au rechargement après une déconnexion forcée et restait lisible par un script
   * injecté. Au chargement, il est obtenu de nouveau par le cookie HttpOnly (restoreAdminSession).
   */
  accessToken:  string | null;
  /** Hérité des versions précédentes (migration) : le jeton vit désormais dans un cookie HttpOnly. */
  refreshToken: string | null;
  isAuthenticated: boolean;
  setTokens: (access: string, refresh: string | null | undefined, user: AdminUser) => void;
  logout: () => void;
}

export const useAdminAuthStore = create<AdminAuthState>()(
  persist(
    (set) => ({
      user:            null,
      accessToken:     null,
      refreshToken:    null,
      isAuthenticated: false,

      setTokens: (accessToken, refreshToken, user) =>
        set({ accessToken, refreshToken: refreshToken ?? null, user, isAuthenticated: true }),

      logout: () =>
        set({ user: null, accessToken: null, refreshToken: null, isAuthenticated: false }),
    }),
    {
      name: 'bla-admin-auth',
      // Version 1 : le jeton d'accès n'est plus stocké ; celui d'une version précédente est ignoré.
      version: 1,
      migrate: (persisted) => {
        const { accessToken: _dropped, ...rest } = (persisted ?? {}) as Partial<AdminAuthState>;
        void _dropped;
        return { ...rest, accessToken: null } as AdminAuthState;
      },
      partialize: (s) => ({
        user:         s.user,
        isAuthenticated: s.isAuthenticated,
      }),
    }
  )
);
