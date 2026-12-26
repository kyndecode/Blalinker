/**
 * Marque unique (MARQUE-01, UX-10) : un seul nom visible, « Blalinker » (identique au domaine
 * et à l'adresse e-mail), défini à UN endroit (config/site.ts) et inséré dans les traductions
 * par la variable {{brand}}. Choix réversible : changer BRAND_NAME suffit.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import i18next from 'i18next';
import { BRAND_NAME } from '../config/site';
import Logo from '../components/common/Logo';
import fr from '../i18n/fr.json';
import en from '../i18n/en.json';
import indexHtml from '../../index.html?raw';
import manifest from '../../public/site.webmanifest?raw';

const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/test/**', '!/src/config/site.ts'], {
  query: '?raw', import: 'default', eager: true,
});

describe('marque unique', () => {
  it('nom défini une fois : Blalinker', () => {
    expect(BRAND_NAME).toBe('Blalinker');
  });

  it('traductions : plus de « BLA » écrit en dur, la marque passe par {{brand}}', () => {
    for (const json of [fr, en]) {
      expect(JSON.stringify(json)).not.toMatch(/\bBLA\b/);
    }
    expect(fr.home.cta_btn).toContain('{{brand}}');
    expect(en.about.title).toContain('{{brand}}');
  });

  it('valeur par défaut de {{brand}} branchée sur BRAND_NAME (site réel)', async () => {
    const instance = i18next.createInstance();
    const config = (await import('../i18n/index.ts?raw')).default;
    expect(config).toMatch(/defaultVariables:\s*\{\s*brand:\s*BRAND_NAME\s*\}/);
    await instance.init({ lng: 'en', resources: { en: { translation: en } }, interpolation: { escapeValue: false, defaultVariables: { brand: BRAND_NAME } } });
    expect(instance.t('home.cta_btn')).toBe('Join Blalinker');
  });

  it('code du site : aucun « BLA Services » ni « équipe BLA » en dur', () => {
    const offenders = Object.entries(sources)
      .filter(([, text]) => /BLA Services|BLA services|équipe BLA|>BLA</.test(text))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });

  it('logo : mot-symbole « Blalinker » lisible (plus d’exposant « services »)', () => {
    render(<Logo />);
    expect(screen.getByTestId('logo-wordmark')).toHaveTextContent(new RegExp(`^${BRAND_NAME}$`));
    expect(screen.getByTestId('logo-wordmark').innerHTML).not.toMatch(/super/);
    expect(screen.queryByText('services')).not.toBeInTheDocument();
  });

  it('HTML statique et manifeste : Blalinker ; ancien nom seulement en alternateName', () => {
    const withoutAlternate = indexHtml.replace(/"alternateName":\s*"BLA Services"/g, '');
    expect(withoutAlternate).not.toMatch(/BLA Services/);
    expect(indexHtml).toMatch(/<title>Blalinker : services à domicile partout en Afrique<\/title>/);
    expect(indexHtml).toMatch(/<meta property="og:site_name" content="Blalinker"/);
    expect(JSON.parse(manifest).name).toBe('Blalinker');
  });
});
