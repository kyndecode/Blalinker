/**
 * Pages de connexion, d'inscription et de mot de passe (UX-15) : plus de hauteur d'écran entière
 * sous l'en-tête (environ 140 px de vide au-dessus de la carte à 390 px) ; la carte commence en
 * haut sur mobile et reste centrée sur grand écran.
 */
import { describe, expect, it } from 'vitest';
import login from '../pages/Auth/Login.tsx?raw';
import register from '../pages/Auth/Register.tsx?raw';
import forgot from '../pages/Auth/ForgotPassword.tsx?raw';

describe('mise en page des pages d’authentification', () => {
  it.each([['Login', login], ['Register', register], ['ForgotPassword', forgot]])('%s : pas de min-h-screen sur mobile', (_name, source) => {
    const page = source.match(/const PAGE = '([^']+)'/)?.[1] ?? '';
    expect(page).not.toBe('');
    expect(page.split(/\s+/)).not.toContain('min-h-screen');
    expect(page).toMatch(/\bitems-start\b/);
    expect(page).toMatch(/\bsm:items-center\b/);
  });
});
