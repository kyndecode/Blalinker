/**
 * Politique de sécurité du contenu (CSP) de l'administration servie par Vercel : les données ne
 * peuvent partir que vers l'API de Blalinker, jamais vers n'importe quelle application Render.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const config = JSON.parse(readFileSync(resolve(__dirname, '../../vercel.json'), 'utf8')) as {
  headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
};
const csp = config.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
const directive = (name: string) => (csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '').split(/\s+/).slice(1);

describe('CSP de l’administration', () => {
  it('connect-src : l’API de Blalinker seulement, aucun joker *.onrender.com', () => {
    expect(directive('connect-src')).toEqual(["'self'", 'https://api.blalinker.com', 'wss://api.blalinker.com']);
    expect(csp).not.toMatch(/onrender\.com/);
  });

  it('directives de protection conservées', () => {
    expect(directive('default-src')).toEqual(["'self'"]);
    expect(directive('script-src')).toEqual(["'self'"]);
    expect(directive('frame-ancestors')).toEqual(["'none'"]);
    expect(directive('object-src')).toEqual(["'none'"]);
  });
});
