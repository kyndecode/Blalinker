/**
 * Poids du premier chargement (PERF-07, PERF-08, PERF-09) : la carte et sa feuille de style
 * ne se chargent qu'en mode carte ; la police est demandée une seule fois, sans @import
 * bloquant ; connexion à l'API préparée dès le HTML ; coquille visible avant le JavaScript.
 */
import { describe, expect, it } from 'vitest';

// Lecture directe des fichiers : un import ?raw de CSS est vidé par vitest, et le projet n'a pas
// les types de Node (module chargé sans typage).
const NODE_FS = 'node:fs';
const { existsSync, readFileSync } = (await import(/* @vite-ignore */ NODE_FS)) as {
  existsSync: (path: string) => boolean;
  readFileSync: (path: string, encoding: 'utf8') => string;
};
// Chemin disque depuis l'adresse du test (frontend-web/src/test/x.ts → frontend-web/).
const ROOT = decodeURIComponent(import.meta.url.replace(/^file:\/\/\/?/, '').replace(/src\/test\/[^/]+$/, ''))
  .replace(/^(?=[A-Za-z]:)/, '').replace(/^(?![A-Za-z]:)/, '/');
const read = (path: string) => {
  const file = ROOT + path;
  if (!existsSync(file)) throw new Error(`Fichier introuvable : ${file}`);
  return readFileSync(file, 'utf8');
};
const readIfAny = (path: string) => (existsSync(ROOT + path) ? readFileSync(ROOT + path, 'utf8') : '');
const mainSource = read('src/main.tsx');
const searchPageSource = read('src/pages/Search/SearchPage.tsx');
const globalsCss = read('src/styles/globals.css');
const indexHtml = read('index.html');

describe('budget du premier chargement', () => {
  it('carte (react-leaflet, leaflet.css) chargée seulement en mode carte', () => {
    expect(mainSource).not.toMatch(/leaflet/);
    expect(searchPageSource).not.toMatch(/from 'react-leaflet'|from 'leaflet'|leaflet\.css/);
    expect(searchPageSource).toMatch(/lazy\(\(\) => import\('\.\/MapSearch'\)\)/);
    expect(readIfAny('src/pages/Search/MapSearch.tsx')).toMatch(/import 'leaflet\/dist\/leaflet\.css'/);
  });

  it('police Inter demandée une seule fois (plus de @import dans le CSS)', () => {
    expect(globalsCss).not.toMatch(/fonts\.googleapis/);
    const links = indexHtml.match(/fonts\.googleapis\.com\/css2[^"]*/g) ?? [];
    expect(links).toHaveLength(1);
    expect(links[0]).toMatch(/wght@400;500;600;700;800/);
  });

  it('connexion à l’API préparée et coquille visible avant le JavaScript', () => {
    expect(indexHtml).toMatch(/<link rel="preconnect" href="https:\/\/api\.blalinker\.com"/);
    expect(indexHtml).not.toMatch(/<div id="root"><\/div>/);
    expect(indexHtml).toMatch(/<div id="root">\s*<div class="boot-shell"/);
  });
});
