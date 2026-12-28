/**
 * Libellés du bouton de thème (lus par les lecteurs d'écran et affichés en info-bulle).
 * Langue : celle de l'écran de connexion (préférence `bla_admin_lang`, sinon langue du document).
 */
import type { AdminTheme } from '../store/themeStore';
import type { LoginLang } from './login';

export const THEME_TEXTS = {
  fr: { toLight: 'Passer en mode clair', toDark: 'Passer en mode sombre' },
  en: { toLight: 'Switch to light mode', toDark: 'Switch to dark mode' },
} as const satisfies Record<LoginLang, Record<string, string>>;

/** Libellé de l'action proposée : en mode sombre, passer en clair, et inversement. */
export function themeToggleLabel(theme: AdminTheme, lang: LoginLang): string {
  return theme === 'dark' ? THEME_TEXTS[lang].toLight : THEME_TEXTS[lang].toDark;
}
