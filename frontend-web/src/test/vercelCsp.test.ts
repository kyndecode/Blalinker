/**
 * CSP du site (vercel.json) : l'API n'est joignable qu'à son adresse officielle. Plus de
 * joker *.onrender.com, qui autorisait n'importe quel service hébergé chez Render.
 */
import { describe, expect, it } from 'vitest';
import vercelRaw from '../../vercel.json?raw';

const csp = (JSON.parse(vercelRaw) as { headers: Array<{ headers: Array<{ key: string; value: string }> }> }).headers
  .flatMap((h) => h.headers)
  .find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
const connectSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('connect-src')) ?? '';

describe('CSP du site', () => {
  it('connect-src : API officielle seulement, aucun joker onrender.com', () => {
    expect(connectSrc).toMatch(/https:\/\/api\.blalinker\.com/);
    expect(connectSrc).toMatch(/wss:\/\/api\.blalinker\.com/);
    expect(csp).not.toMatch(/onrender\.com/);
  });
});
