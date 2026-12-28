/**
 * Toute clé de traduction écrite en dur dans le code (t('a.b'), labelKey: 'a.b'…) existe en
 * français ET en anglais (I18N-04 : des clés absentes affichaient un repli français sur le site
 * anglais). Les pluriels (_one / _other) comptent comme présents.
 */
import { describe, expect, it } from 'vitest';
import fr from '../i18n/fr.json';
import en from '../i18n/en.json';

function has(data: unknown, key: string): boolean {
  const get = (k: string) => k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown> | undefined)?.[p], data);
  return typeof get(key) === 'string' || typeof get(`${key}_one`) === 'string' || typeof get(`${key}_other`) === 'string';
}

describe('clés de traduction utilisées par le code', () => {
  it('existent en français et en anglais', () => {
    const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/test/**'], { query: '?raw', import: 'default', eager: true });
    const used = new Set<string>();
    const patterns = [/\bt\(\s*'([a-z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+)'/g, /[A-Za-z]Key:\s*'([a-z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+)'/g];
    for (const text of Object.values(sources)) {
      for (const re of patterns) for (const m of text.matchAll(re)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(200);
    const missing = [...used].filter((k) => !has(fr, k) || !has(en, k)).sort();
    expect(missing).toEqual([]);
  });
});
