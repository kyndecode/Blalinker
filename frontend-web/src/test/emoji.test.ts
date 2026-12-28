/**
 * Aucun émoji système dans l'interface : leur rendu dépend du système (lettres ou carrés sous
 * certains Windows). Icônes vectorielles (lucide-react) à la place ; les drapeaux sont des SVG
 * (CountryFlag). Seuls l'étoile de notation (★) et © restent autorisés (caractères de texte).
 */
import { describe, expect, it } from 'vitest';

const PICTO = /\p{Extended_Pictographic}|\uFE0F/u;
const ALLOWED = new Set(['★', '©']);

describe('aucun émoji système sur le site', () => {
  it('src/ (hors tests)', () => {
    const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx,json}', '!/src/test/**'], {
      query: '?raw', import: 'default', eager: true,
    });
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    const offenders = Object.entries(sources)
      .flatMap(([file, text]) => text.split('\n').map((line, i) => ({ file, line: i + 1, text: line })))
      .filter((l) => [...l.text].some((ch) => PICTO.test(ch) && !ALLOWED.has(ch)))
      .map((l) => `${l.file}:${l.line}`);
    expect(offenders).toEqual([]);
  });
});
