import { create } from 'zustand';

/** Thème de l'administration : « dark » (défaut historique) ou « light » (teintes du site public). */
export type AdminTheme = 'dark' | 'light';

/** Même clé que public/theme-init.js, qui applique le thème avant le premier affichage. */
export const ADMIN_THEME_KEY = 'bla_admin_theme';

/** Préférence enregistrée ; absente, invalide ou stockage indisponible : sombre. */
export function readStoredTheme(): AdminTheme {
  try {
    return localStorage.getItem(ADMIN_THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

/** Classe « dark » sur <html> (Tailwind darkMode: 'class') et schéma de couleurs des contrôles natifs. */
export function applyTheme(theme: AdminTheme): void {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
}

function saveTheme(theme: AdminTheme): void {
  try {
    localStorage.setItem(ADMIN_THEME_KEY, theme);
  } catch {
    // stockage indisponible (navigation privée stricte) : le choix vaut pour cette page seulement
  }
}

interface ThemeState {
  theme: AdminTheme;
  setTheme: (theme: AdminTheme) => void;
  toggle: () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: readStoredTheme(),
  setTheme: (theme) => {
    applyTheme(theme);
    saveTheme(theme);
    set({ theme });
  },
  toggle: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),
}));

/**
 * Au démarrage : réaligne la page sur la préférence (au cas où le script anti-flash n'aurait pas
 * été exécuté) puis suit les changements faits dans un autre onglet de l'administration.
 */
export function initTheme(): () => void {
  applyTheme(useThemeStore.getState().theme);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== ADMIN_THEME_KEY) return;
    const theme = readStoredTheme();
    applyTheme(theme);
    useThemeStore.setState({ theme });
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
