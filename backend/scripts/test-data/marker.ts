/**
 * Marqueurs des données de test publiques (banc d'essai LOCAL uniquement).
 *
 * - Adresses : `qa.test.<rôle>.<nn>@example.com`. Le domaine `example.com` est réservé
 *   (RFC 2606) : aucune boîte réelle derrière, et le serveur refuse d'y envoyer des e-mails.
 * - Texte libre (noms affichés, titres, descriptions, messages, avis, litiges, contacts) :
 *   commence par `[TEST QA]`.
 * - Identifiants techniques (slugs, identifiants de fichiers) : préfixes `qa-test-` et `qa-test/`.
 */

export const QA_TAG = '[TEST QA]';
export const QA_EMAIL_PREFIX = 'qa.test.';
export const QA_EMAIL_DOMAIN = 'example.com';
/** Motif SQL (LIKE) des adresses marquées, appliqué à `lower(email)`. */
export const QA_EMAIL_LIKE = `${QA_EMAIL_PREFIX}%@${QA_EMAIL_DOMAIN}`;
export const QA_SLUG_PREFIX = 'qa-test-';
export const QA_PUBLIC_ID_PREFIX = 'qa-test/';

/** Compte client créé à la main sur le banc local (parcours E2E) : réutilisé, jamais créé ni modifié. */
export const REUSED_QA_ACCOUNT = 'qa.test.blalinker@example.com';

/** Rôles utilisés dans les adresses de test (valeurs réelles de l'énumération `UserRole`, plus `visitor`). */
export type QaEmailRole = 'client' | 'provider' | 'admin' | 'visitor';

/** Adresse marquée déterministe, ex. `qaEmail('client', 1)` -> `qa.test.client.01@example.com`. */
export function qaEmail(role: QaEmailRole, n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 99) throw new Error(`Numéro de compte de test invalide : ${n}`);
  return `${QA_EMAIL_PREFIX}${role}.${String(n).padStart(2, '0')}@${QA_EMAIL_DOMAIN}`;
}

/** Même sémantique que `lower(email) LIKE 'qa.test.%@example.com'` en SQL. */
export function isMarkedEmail(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const v = value.toLowerCase();
  const suffix = `@${QA_EMAIL_DOMAIN}`;
  return v.startsWith(QA_EMAIL_PREFIX) && v.endsWith(suffix) && v.length >= QA_EMAIL_PREFIX.length + suffix.length;
}

/** Texte libre marqué : commence exactement par `[TEST QA]` (même sémantique que `left(col, 9) = '[TEST QA]'`). */
export function isMarkedText(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(QA_TAG);
}

/** Préfixe le texte libre avec le marqueur. */
export function tag(text: string): string {
  return `${QA_TAG} ${text}`;
}
