import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  // Thème par classe sur <html> (comme le site public) : « dark » par défaut, posée avant le
  // premier affichage par public/theme-init.js ; retirée quand le mode clair est choisi.
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: '#16a34a', dark: '#15803d' },
      },
    },
  },
  plugins: [],
} satisfies Config;
