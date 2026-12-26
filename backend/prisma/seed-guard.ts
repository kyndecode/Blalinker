/**
 * Garde-fou des scripts de données de démonstration (dépôt PUBLIC).
 * - Refus si NODE_ENV=production ou si une variable d'hébergeur (Render, Vercel) est présente.
 * - Refus si l'hôte de DATABASE_URL n'est pas local (localhost, 127.0.0.1, ::1).
 * - Aucun mot de passe dans le dépôt : DEMO_PASSWORD (variable locale) ou mot de passe aléatoire,
 *   jamais affiché.
 */
import { randomBytes } from 'node:crypto';

type Env = Record<string, string | undefined>;

const HOSTING_VARIABLES = ['RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'VERCEL', 'VERCEL_ENV', 'VERCEL_URL'];
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function assertLocalSeedTarget(env: Env = process.env): void {
  if (env.NODE_ENV === 'production') {
    throw new Error('Données de démonstration refusées : NODE_ENV=production.');
  }
  const hosting = HOSTING_VARIABLES.filter((key) => env[key] !== undefined && env[key] !== '');
  if (hosting.length > 0) {
    throw new Error(`Données de démonstration refusées : environnement d'hébergeur détecté (${hosting.join(', ')}).`);
  }
  const raw = env.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL absente : base locale requise.');
  let hostname = '';
  try {
    hostname = new URL(raw).hostname.toLowerCase();
  } catch {
    throw new Error('DATABASE_URL illisible : base locale requise.');
  }
  if (!LOCAL_HOSTS.has(hostname)) {
    throw new Error('Données de démonstration refusées : seules les bases locales (localhost) sont acceptées.');
  }
}

const STRONG = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{12,128}$/;

/** Mot de passe des comptes de démonstration : DEMO_PASSWORD s'il est robuste, sinon aléatoire. */
export function demoPassword(env: Env = process.env): { value: string; fromEnv: boolean } {
  const given = env.DEMO_PASSWORD;
  if (given) {
    if (!STRONG.test(given)) {
      throw new Error('DEMO_PASSWORD trop faible : 12 caractères minimum, avec une majuscule, une minuscule et un chiffre.');
    }
    return { value: given, fromEnv: true };
  }
  return { value: `${randomBytes(18).toString('base64url')}Aa1`, fromEnv: false };
}
