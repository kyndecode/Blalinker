/**
 * Mots de passe des comptes de test : aléatoires, jamais affichés, écrits UNIQUEMENT dans
 * `.claude/banc-local/localenv/qa-comptes.json` (dossier ignoré par Git), et réutilisés d'une
 * exécution à l'autre (même état après deux exécutions).
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AccountInfo } from './plan';
import { REUSED_QA_ACCOUNT, isMarkedEmail } from './marker';

export function defaultAccountsFile(repoRoot: string): string {
  return path.resolve(repoRoot, '.claude', 'banc-local', 'localenv', 'qa-comptes.json');
}

/** Le fichier doit rester dans `.claude/banc-local/` (exclu du dépôt public). */
export function assertSafeAccountsPath(file: string): void {
  const normalized = path.resolve(file);
  const marker = `${path.sep}.claude${path.sep}banc-local${path.sep}`;
  if (!normalized.includes(marker) || path.basename(normalized) !== 'qa-comptes.json') {
    throw new Error('Emplacement du fichier des mots de passe refusé : il doit rester dans .claude/banc-local/ (hors Git).');
  }
}

/** Mot de passe aléatoire conforme à la politique du site (majuscule, minuscule, chiffre, 8+). */
export function generatePassword(): string {
  return `Qa-${randomBytes(12).toString('base64url')}-7k`;
}

interface StoredAccount { email: string; role: string; statut: string; variante: string; connexionPossible: boolean; motDePasse: string }
interface StoredFile { comptes?: StoredAccount[] }

/** Lit les mots de passe existants (adresse -> mot de passe). Fichier absent = aucun. */
export function readPasswords(file: string): Map<string, string> {
  if (!fs.existsSync(file)) return new Map();
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as StoredFile;
  const out = new Map<string, string>();
  for (const a of data.comptes ?? []) {
    if (isMarkedEmail(a.email) && typeof a.motDePasse === 'string' && a.motDePasse.length >= 8) out.set(a.email.toLowerCase(), a.motDePasse);
  }
  return out;
}

/** Complète les mots de passe manquants (sans jamais les afficher). */
export function resolvePasswords(accounts: readonly AccountInfo[], existing: ReadonlyMap<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const a of accounts) out.set(a.email, existing.get(a.email) ?? generatePassword());
  return out;
}

export function writeAccountsFile(file: string, accounts: readonly AccountInfo[], passwords: ReadonlyMap<string, string>, target: string, reusedPresent: boolean): void {
  assertSafeAccountsPath(file);
  const content = {
    avertissement: 'Fichier LOCAL hors Git : mots de passe des comptes de test du banc d\'essai local uniquement. Ne jamais le copier, le committer ni l\'utiliser ailleurs.',
    misAJourLe: new Date().toISOString(),
    derniereBase: target,
    compteExistantReutilise: reusedPresent
      ? `${REUSED_QA_ACCOUNT} : compte existant réutilisé, mot de passe inchangé (non géré ici).`
      : `${REUSED_QA_ACCOUNT} : absent de cette base, ses réservations de test n'ont pas été créées.`,
    comptes: accounts.map((a) => {
      const motDePasse = passwords.get(a.email);
      if (!motDePasse) throw new Error(`Mot de passe manquant pour un compte de test (${a.email}).`);
      return { email: a.email, role: a.role, statut: a.status, variante: a.variant, connexionPossible: a.canLogin, motDePasse };
    }),
  };
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(content, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}
