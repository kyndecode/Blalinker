/**
 * C-D13 : correspondance des mots anglais avec les catégories françaises.
 */
import { englishCategorySlugs } from '../../src/modules/search/englishTerms';

describe('recherche en anglais : englishCategorySlugs', () => {
  it('exemples proposés par le site', () => {
    expect(englishCategorySlugs('plumber')).toContain('plomberie');
    expect(englishCategorySlugs('Plumber')).toContain('plomberie');
    expect(englishCategorySlugs('hairdresser')).toEqual(expect.arrayContaining(['coiffeur']));
    expect(englishCategorySlugs('hair salon')).toContain('coiffeur');
    expect(englishCategorySlugs('moving')).toContain('demenagement');
    expect(englishCategorySlugs('cleaning')).toEqual(expect.arrayContaining(['nettoyage-menage', 'nettoyage']));
    expect(englishCategorySlugs('electrician')).toContain('electricite');
  });

  it('saisie partielle, faute de frappe, phrase', () => {
    expect(englishCategorySlugs('plumb')).toContain('plomberie');
    expect(englishCategorySlugs('hairdreser')).toContain('coiffeur');
    expect(englishCategorySlugs('electricien')).toContain('electricite');
    expect(englishCategorySlugs('plumber in Abidjan')).toContain('plomberie');
    expect(englishCategorySlugs('Make-up')).toContain('maquillage');
  });

  it('pas de faux positif sur les mots courts ni sur les mots sans rapport', () => {
    expect(englishCategorySlugs('fix it')).not.toContain('numerique');
    expect(englishCategorySlugs('cleaning')).not.toContain('pressing');
    expect(englishCategorySlugs('plomberie')).toEqual([]);
    expect(englishCategorySlugs('a')).toEqual([]);
  });
});
