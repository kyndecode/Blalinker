import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useThemeStore } from '../store/themeStore';
import { resolveLoginLang } from '../i18n/login';
import { themeToggleLabel } from '../i18n/theme';

/**
 * Bascule clair / sombre, mémorisée (localStorage). Icône de l'état proposé, comme sur le site
 * public : soleil en mode sombre, lune en mode clair. Cible tactile de 44 x 44 px.
 * - « header » : sur la barre bleu nuit de l'administration (identique dans les deux modes) ;
 * - « page » : posé sur le fond de page (écran de connexion).
 */
const VARIANTS = {
  header: 'text-white/80 hover:bg-white/10 hover:text-white',
  page: 'border border-gray-200 bg-white text-gray-700 shadow-sm hover:bg-gray-50 dark:border-white/20 dark:bg-transparent dark:text-white/80 dark:shadow-none dark:hover:bg-white/10 dark:hover:text-white',
} as const;

export default function ThemeToggle({ variant = 'header', className = '' }: { variant?: keyof typeof VARIANTS; className?: string }) {
  const theme = useThemeStore((s) => s.theme);
  const toggle = useThemeStore((s) => s.toggle);
  const [lang] = useState(resolveLoginLang);
  const label = themeToggleLabel(theme, lang);
  const Icon = theme === 'dark' ? Sun : Moon;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      data-testid="theme-toggle"
      className={`inline-flex h-[44px] w-[44px] flex-shrink-0 items-center justify-center rounded-lg transition-colors ${VARIANTS[variant]} ${className}`}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}
