/**
 * Textes français envoyés aux utilisateurs (objets et corps des courriels, notifications,
 * messages d'erreur) : aucune forme sans accent connue. Les journaux techniques et les noms
 * de colonnes d'export (identifiants) ne sont pas concernés.
 */
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.join(__dirname, '../../src');
const UNACCENTED = /\b(deja|ete|Reservation|reservation|equipe|Mise a jour|mis a jour|Acceptee|Refusee|Terminee|Validee|Annulee|souhaitee|estime|des que|repondra|recu|passe a|enregistree|active avec succes|a utiliser|Reference)\b/;

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.ts') ? [path.join(dir, e.name)] : []);
}

describe('textes français du serveur', () => {
  it('aucune forme sans accent dans les textes destinés aux utilisateurs', () => {
    const offenders: string[] = [];
    for (const file of files(SRC)) {
      fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || /logger\.|headers:/.test(line)) return;
        // Seul le contenu des chaînes est examiné.
        const strings = line.match(/'[^']*'|`[^`]*`|"[^"]*"/g) ?? [];
        if (strings.some((s) => UNACCENTED.test(s))) offenders.push(`${path.relative(SRC, file)}:${i + 1}: ${trimmed}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
