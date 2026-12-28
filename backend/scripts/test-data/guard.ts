/**
 * Garde-fous des scripts de données de test. Tout échec = arrêt AVANT la moindre connexion
 * en écriture. Ordre : arguments, environnement, adresse de la base, confirmation.
 *
 * Règles :
 * - simulation par défaut ; écriture seulement avec `--apply --confirm=<hôte>/<base>`, la
 *   confirmation devant être EXACTEMENT égale à la base visée ;
 * - refus si `NODE_ENV=production` ou si une variable `RENDER*` / `VERCEL*` est présente ;
 * - refus si l'hôte n'est pas `localhost` ou `127.0.0.1`, ou si l'adresse contient
 *   `supabase` ou `pooler` (ni aucun hébergeur connu) ;
 * - refus si `ADMIN_EMAIL` est une adresse de test (le compte d'amorçage serait un compte marqué).
 */
import { isMarkedEmail } from './marker';

export class GuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GuardError';
  }
}

export type Mode = 'simulation' | 'apply';

export interface ParsedArgs {
  apply: boolean;
  confirm: string | null;
  help: boolean;
  flags: Set<string>;
}

/** Analyse stricte : tout argument inconnu est refusé (une faute de frappe ne doit rien déclencher). */
export function parseArgs(argv: readonly string[], allowedFlags: readonly string[] = []): ParsedArgs {
  const parsed: ParsedArgs = { apply: false, confirm: null, help: false, flags: new Set() };
  for (const arg of argv) {
    if (arg === '--apply') parsed.apply = true;
    else if (arg === '--help' || arg === '-h') parsed.help = true;
    else if (arg.startsWith('--confirm=')) {
      if (parsed.confirm !== null) throw new GuardError('Option --confirm donnée deux fois.');
      parsed.confirm = arg.slice('--confirm='.length);
      if (!parsed.confirm) throw new GuardError('Option --confirm vide : attendu --confirm=<hôte>/<base>.');
    } else if (arg === '--confirm') {
      throw new GuardError('Syntaxe attendue : --confirm=<hôte>/<base> (avec le signe =).');
    } else if (allowedFlags.includes(arg)) parsed.flags.add(arg);
    else throw new GuardError(`Argument inconnu : ${arg}`);
  }
  return parsed;
}

/** Hébergeurs et motifs interdits dans l'adresse de la base (insensible à la casse). */
const FORBIDDEN_URL_PATTERNS = [/supabase/i, /pooler/i, /render\.com/i, /onrender/i, /vercel/i, /neon\.tech/i, /amazonaws/i];
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1']);

export function assertSafeEnvironment(env: NodeJS.ProcessEnv): void {
  if ((env.NODE_ENV ?? '').trim().toLowerCase() === 'production') {
    throw new GuardError('NODE_ENV=production : refusé (données de test réservées au banc local).');
  }
  const hostingVars = Object.keys(env).filter((k) => /^(RENDER|VERCEL)/i.test(k)).sort();
  if (hostingVars.length > 0) {
    throw new GuardError(`Variable d'hébergeur présente (${hostingVars.join(', ')}) : refusé, ce n'est pas le banc local.`);
  }
  if (isMarkedEmail(env.ADMIN_EMAIL)) {
    throw new GuardError('ADMIN_EMAIL est une adresse de test : refusé (le compte d\'amorçage serait supprimé par le nettoyage).');
  }
}

export interface DatabaseTarget {
  host: string;
  port: string;
  database: string;
  /** `<hôte>/<base>` : valeur exacte attendue par `--confirm=`. */
  label: string;
}

export function parseLocalDatabaseUrl(url: string | undefined): DatabaseTarget {
  if (!url || !url.trim()) throw new GuardError('DATABASE_URL absente : indiquez la base LOCALE visée.');
  for (const pattern of FORBIDDEN_URL_PATTERNS) {
    if (pattern.test(url)) throw new GuardError('Base distante détectée (hébergeur interdit) : refusé.');
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new GuardError('DATABASE_URL illisible : refusé.');
  }
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new GuardError('DATABASE_URL doit être une adresse postgresql:// : refusé.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    throw new GuardError(`Hôte « ${host || '(vide)'} » refusé : seuls localhost et 127.0.0.1 sont acceptés.`);
  }
  // libpq accepte un hôte dans les paramètres (?host=...), qui remplacerait celui de l'adresse.
  for (const key of parsed.searchParams.keys()) {
    if (/^(host|hostaddr|service)$/i.test(key)) {
      throw new GuardError(`Paramètre « ${key} » interdit dans DATABASE_URL : il pourrait viser une autre base.`);
    }
  }
  let database: string;
  try {
    database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  } catch {
    throw new GuardError('Nom de base illisible dans DATABASE_URL : refusé.');
  }
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(database)) {
    throw new GuardError('Nom de base absent ou invalide dans DATABASE_URL (lettres, chiffres, _ et - uniquement).');
  }
  return { host, port: parsed.port || '5432', database, label: `${host}/${database}` };
}

/** Simulation sauf `--apply` accompagné d'une confirmation EXACTEMENT égale à `<hôte>/<base>`. */
export function resolveMode(args: ParsedArgs, target: DatabaseTarget): Mode {
  if (!args.apply) return 'simulation';
  if (args.confirm === null) {
    throw new GuardError(`--apply exige --confirm=${target.label} (simulation par défaut).`);
  }
  if (args.confirm !== target.label) {
    throw new GuardError(`Confirmation « ${args.confirm} » différente de la base visée « ${target.label} » : refusé.`);
  }
  return 'apply';
}

export interface GuardResult {
  mode: Mode;
  target: DatabaseTarget;
  args: ParsedArgs;
  databaseUrl: string;
}

/** Enchaîne tous les contrôles ; lève `GuardError` au premier refus. */
export function runGuards(argv: readonly string[], env: NodeJS.ProcessEnv, allowedFlags: readonly string[] = []): GuardResult {
  const args = parseArgs(argv, allowedFlags);
  assertSafeEnvironment(env);
  const databaseUrl = env.DATABASE_URL ?? '';
  const target = parseLocalDatabaseUrl(databaseUrl);
  const mode = resolveMode(args, target);
  return { mode, target, args, databaseUrl };
}
