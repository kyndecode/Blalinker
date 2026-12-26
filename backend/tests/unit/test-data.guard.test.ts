/**
 * Garde-fous des scripts de données de test (aucune base n'est contactée dans ce fichier).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GuardError, assertSafeEnvironment, parseArgs, parseLocalDatabaseUrl, resolveMode, runGuards } from '../../scripts/test-data/guard';
import {
  assertSafeAccountsPath, defaultAccountsFile, generatePassword, readPasswords, resolvePasswords, writeAccountsFile,
} from '../../scripts/test-data/accounts-file';
import { main as seedMain } from '../../scripts/seed-public-test-data';
import { main as cleanMain } from '../../scripts/clean-test-data';

const LOCAL = 'postgresql://qa:qa@127.0.0.1:54329/bla_seed_test';
const SAFE_ENV: NodeJS.ProcessEnv = { NODE_ENV: 'development', DATABASE_URL: LOCAL };

describe('parseArgs', () => {
  it('simulation par défaut, options strictes', () => {
    expect(parseArgs([])).toEqual({ apply: false, confirm: null, help: false, flags: new Set() });
    expect(parseArgs(['--apply', '--confirm=127.0.0.1/bla_local']).confirm).toBe('127.0.0.1/bla_local');
    expect(parseArgs(['--allow-populated'], ['--allow-populated']).flags.has('--allow-populated')).toBe(true);
  });

  it.each([
    [['--aply']], [['--confirm']], [['--confirm=']], [['--confirm=a/b', '--confirm=a/b']], [['--allow-populated']], [['apply']],
  ])('refuse %j', (argv) => {
    expect(() => parseArgs(argv)).toThrow(GuardError);
  });
});

describe('assertSafeEnvironment', () => {
  it('accepte un environnement de développement local', () => {
    expect(() => assertSafeEnvironment(SAFE_ENV)).not.toThrow();
    expect(() => assertSafeEnvironment({ ...SAFE_ENV, ADMIN_EMAIL: 'admin@diagnostic.invalid' })).not.toThrow();
  });

  it.each(['production', 'PRODUCTION', ' production '])('refuse NODE_ENV=%j', (value) => {
    expect(() => assertSafeEnvironment({ ...SAFE_ENV, NODE_ENV: value })).toThrow(/NODE_ENV=production/);
  });

  it.each(['RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'render_git_commit', 'VERCEL', 'VERCEL_ENV', 'VERCEL_URL'])(
    'refuse la présence de la variable %s (sans afficher sa valeur)', (name) => {
      let message = '';
      try {
        assertSafeEnvironment({ ...SAFE_ENV, [name]: 'valeur-secrete' });
      } catch (err) {
        message = (err as Error).message;
      }
      expect(message).toContain(name);
      expect(message).not.toContain('valeur-secrete');
    });

  it('refuse une adresse d\'amorçage marquée (ADMIN_EMAIL)', () => {
    expect(() => assertSafeEnvironment({ ...SAFE_ENV, ADMIN_EMAIL: 'qa.test.admin.01@example.com' })).toThrow(/ADMIN_EMAIL/);
  });
});

describe('parseLocalDatabaseUrl', () => {
  it('accepte localhost et 127.0.0.1, et calcule la confirmation attendue', () => {
    expect(parseLocalDatabaseUrl(LOCAL)).toEqual({ host: '127.0.0.1', port: '54329', database: 'bla_seed_test', label: '127.0.0.1/bla_seed_test' });
    expect(parseLocalDatabaseUrl('postgres://u:p@localhost/bla_local').label).toBe('localhost/bla_local');
    expect(parseLocalDatabaseUrl('postgresql://u:p@LOCALHOST:5432/bla_local?schema=public').label).toBe('localhost/bla_local');
  });

  it.each([
    ['vide', ''],
    ['absente', undefined],
    ['pooler Supabase', 'postgresql://postgres.abcdef:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres'],
    ['hôte direct Supabase', 'postgresql://postgres:pw@db.abcdef.supabase.co:5432/postgres'],
    ['« pooler » dans l\'hôte', 'postgresql://u:p@pooler.internal:5432/db'],
    ['« supabase » ailleurs dans l\'adresse', 'postgresql://supabase:p@127.0.0.1:5432/db'],
    ['Render', 'postgresql://u:p@dpg-x.frankfurt-postgres.render.com/db'],
    ['adresse privée', 'postgresql://u:p@10.0.0.5:5432/db'],
    ['IPv6 locale (hors liste)', 'postgresql://u:p@[::1]:5432/db'],
    ['nom trompeur', 'postgresql://u:p@localhost.example.org:5432/db'],
    ['hôte détourné par paramètre', 'postgresql://u:p@127.0.0.1:5432/db?host=aws-0.example.org'],
    ['hostaddr', 'postgresql://u:p@127.0.0.1:5432/db?hostaddr=10.0.0.5'],
    ['autre protocole', 'mysql://u:p@127.0.0.1:3306/db'],
    ['sans base', 'postgresql://u:p@127.0.0.1:5432/'],
    ['adresse illisible', 'pas une adresse'],
  ])('refuse : %s', (_label, url) => {
    expect(() => parseLocalDatabaseUrl(url)).toThrow(GuardError);
  });
});

describe('resolveMode', () => {
  const target = parseLocalDatabaseUrl(LOCAL);

  it('simulation sans --apply, même avec une confirmation', () => {
    expect(resolveMode(parseArgs([]), target)).toBe('simulation');
    expect(resolveMode(parseArgs(['--confirm=127.0.0.1/bla_seed_test']), target)).toBe('simulation');
  });

  it('écriture seulement avec la confirmation EXACTE <hôte>/<base>', () => {
    expect(resolveMode(parseArgs(['--apply', '--confirm=127.0.0.1/bla_seed_test']), target)).toBe('apply');
  });

  it.each([
    [['--apply']],
    [['--apply', '--confirm=127.0.0.1/bla_local']],
    [['--apply', '--confirm=localhost/bla_seed_test']],
    [['--apply', '--confirm=127.0.0.1:54329/bla_seed_test']],
    [['--apply', '--confirm=127.0.0.1/BLA_SEED_TEST']],
    [['--apply', '--confirm=127.0.0.1/bla_seed_test ']],
  ])('refuse %j', (argv) => {
    expect(() => resolveMode(parseArgs(argv), target)).toThrow(GuardError);
  });
});

describe('runGuards (enchaînement)', () => {
  it('passe en simulation dans un environnement local sain', () => {
    expect(runGuards([], SAFE_ENV).mode).toBe('simulation');
  });

  it('refuse avant la cible si l\'environnement est celui d\'un hébergeur', () => {
    expect(() => runGuards(['--apply', '--confirm=127.0.0.1/bla_seed_test'], { ...SAFE_ENV, RENDER: 'true' })).toThrow(/hébergeur/);
  });
});

describe('scripts : refus avant toute connexion', () => {
  let errorSpy: jest.SpyInstance;
  let logSpy: jest.SpyInstance;
  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    errorSpy.mockRestore();
    logSpy.mockRestore();
  });

  const refusals: Array<[string, string[], NodeJS.ProcessEnv]> = [
    ['production', ['--apply', '--confirm=127.0.0.1/bla_seed_test'], { ...SAFE_ENV, NODE_ENV: 'production' }],
    ['Render', ['--apply', '--confirm=127.0.0.1/bla_seed_test'], { ...SAFE_ENV, RENDER_SERVICE_ID: 'srv' }],
    ['Vercel', [], { ...SAFE_ENV, VERCEL_ENV: 'preview' }],
    ['Supabase', [], { NODE_ENV: 'development', DATABASE_URL: 'postgresql://postgres.ref:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres' }],
    ['confirmation absente', ['--apply'], SAFE_ENV],
    ['confirmation d\'une autre base', ['--apply', '--confirm=127.0.0.1/bla_local'], SAFE_ENV],
    ['argument inconnu', ['--force'], SAFE_ENV],
  ];

  it.each(refusals)('seed : refus (%s), code 2', async (_label, argv, env) => {
    await expect(seedMain(argv, env)).resolves.toBe(2);
    expect(errorSpy.mock.calls.flat().join(' ')).toMatch(/^REFUS/);
  });

  it.each(refusals)('nettoyage : refus (%s), code 2', async (_label, argv, env) => {
    await expect(cleanMain(argv, env)).resolves.toBe(2);
  });

  it('aide : code 0 sans aucun contrôle de base', async () => {
    await expect(seedMain(['--help'], {})).resolves.toBe(0);
    await expect(cleanMain(['--help'], {})).resolves.toBe(0);
  });
});

describe('fichier local des mots de passe', () => {
  const repoRoot = path.resolve(__dirname, '..', '..', '..');

  it('reste dans .claude/banc-local (exclu du dépôt)', () => {
    const file = defaultAccountsFile(repoRoot);
    expect(file).toBe(path.join(repoRoot, '.claude', 'banc-local', 'localenv', 'qa-comptes.json'));
    expect(() => assertSafeAccountsPath(file)).not.toThrow();
    expect(() => assertSafeAccountsPath(path.join(repoRoot, 'backend', 'qa-comptes.json'))).toThrow();
    expect(() => assertSafeAccountsPath(path.join(repoRoot, '.claude', 'banc-local', 'autre.json'))).toThrow();
  });

  it('mots de passe aléatoires conformes à la politique du site', () => {
    const a = generatePassword();
    const b = generatePassword();
    expect(a).not.toBe(b);
    for (const p of [a, b]) {
      expect(p.length).toBeGreaterThanOrEqual(8);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[0-9]/);
    }
  });

  it('réutilise les mots de passe existants (idempotence) et ignore les adresses non marquées', () => {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qa-')), '.claude', 'banc-local', 'localenv');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'qa-comptes.json');
    const accounts = [
      { email: 'qa.test.client.01@example.com', role: 'client' as const, status: 'active' as const, variant: 'Actif', canLogin: true },
      { email: 'qa.test.client.02@example.com', role: 'client' as const, status: 'active' as const, variant: 'Actif', canLogin: true },
    ];
    const first = resolvePasswords(accounts, new Map());
    writeAccountsFile(file, accounts, first, '127.0.0.1/bla_seed_test', false);
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    raw.comptes.push({ email: 'vrai.compte@blalinker.com', motDePasse: 'NePasLire-123' });
    fs.writeFileSync(file, JSON.stringify(raw));

    const stored = readPasswords(file);
    expect(stored.has('vrai.compte@blalinker.com')).toBe(false);
    const second = resolvePasswords(accounts, stored);
    expect([...second.entries()]).toEqual([...first.entries()]);
    fs.rmSync(path.dirname(path.dirname(path.dirname(dir))), { recursive: true, force: true });
  });
});
