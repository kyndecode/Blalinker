/**
 * Simulation BILINGUE de react-i18next pour les tests qui changent de langue (titre de page,
 * 404, messages en anglais). La simulation globale de setup.ts reste en français seul.
 *
 * Usage dans un fichier de test :
 *   vi.mock('react-i18next', async () => (await import('../i18nBilingual')).bilingualModule());
 *   import { testI18n } from '../i18nBilingual';
 *   await act(() => testI18n.changeLanguage('en'));
 */
import i18next from 'i18next';
import { createElement, Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import fr from '../i18n/fr.json';
import en from '../i18n/en.json';
import { BRAND_NAME } from '../config/site';

export const testI18n = i18next.createInstance();
void testI18n.init({
  lng: 'fr',
  fallbackLng: 'fr',
  supportedLngs: ['fr', 'en'],
  resources: { fr: { translation: fr }, en: { translation: en } },
  interpolation: { escapeValue: false, defaultVariables: { brand: BRAND_NAME } },
  returnNull: false,
  initAsync: false,
});

function useTranslation() {
  const [lang, setLang] = useState(testI18n.language);
  useEffect(() => {
    const onChange = (next: string) => setLang(next);
    testI18n.on('languageChanged', onChange);
    return () => testI18n.off('languageChanged', onChange);
  }, []);
  const t = useMemo(() => testI18n.getFixedT(lang), [lang]);
  return { t, i18n: testI18n };
}

export function bilingualModule() {
  return {
    useTranslation,
    Trans: ({ children }: { children?: ReactNode }) => createElement(Fragment, null, children),
    initReactI18next: { type: '3rdParty', init: () => undefined },
  };
}
