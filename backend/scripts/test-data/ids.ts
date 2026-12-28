/**
 * Identifiants déterministes (UUID version 5, RFC 4122) : une même clé lisible donne toujours
 * le même identifiant, ce qui rend le jeu de données idempotent (upsert par identifiant).
 */
import { createHash } from 'node:crypto';

/** Espace de noms propre au jeu de données de test (constante arbitraire, ne jamais la changer). */
export const QA_NAMESPACE = '3f6d2c1a-7b4e-4f0a-9c5d-8e1b2a6f4c37';

function uuidToBytes(uuid: string): Buffer {
  const hex = uuid.replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error(`UUID invalide : ${uuid}`);
  return Buffer.from(hex, 'hex');
}

export function uuidV5(name: string, namespace: string): string {
  const hash = createHash('sha1').update(uuidToBytes(namespace)).update(Buffer.from(name, 'utf8')).digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variante RFC 4122
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Identifiant d'une ligne du jeu de test, ex. `qaId('booking/disputed-open')`. */
export function qaId(key: string): string {
  return uuidV5(`blalinker-qa/${key}`, QA_NAMESPACE);
}
