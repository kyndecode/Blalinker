import { assertLocalSeedTarget, demoPassword } from '../../prisma/seed-guard';

const LOCAL = 'postgresql://bla_local:pw@127.0.0.1:54329/bla_local';

describe('garde-fou des scripts de données de démonstration', () => {
  it('refuse toute base distante (Supabase, Render, hôte quelconque)', () => {
    for (const url of [
      'postgresql://postgres.ref:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres',
      'postgresql://postgres:pw@db.abcdef.supabase.co:5432/postgres',
      'postgresql://u:p@dpg-xyz.frankfurt-postgres.render.com/bla',
      'postgresql://u:p@db.example.com:5432/x',
      // Hôte local cité seulement dans le mot de passe ou le nom de la base : toujours refusé.
      'postgresql://u:localhost@db.example.com:5432/localhost',
    ]) {
      expect(() => assertLocalSeedTarget({ DATABASE_URL: url })).toThrow(/locale/);
    }
  });

  it('refuse la production et les hébergeurs, même avec une base locale', () => {
    expect(() => assertLocalSeedTarget({ DATABASE_URL: LOCAL, NODE_ENV: 'production' })).toThrow(/production/);
    for (const key of ['RENDER', 'RENDER_SERVICE_ID', 'VERCEL', 'VERCEL_ENV']) {
      expect(() => assertLocalSeedTarget({ DATABASE_URL: LOCAL, [key]: '1' })).toThrow(/hébergeur/);
    }
  });

  it('refuse une adresse de base absente ou illisible', () => {
    expect(() => assertLocalSeedTarget({})).toThrow();
    expect(() => assertLocalSeedTarget({ DATABASE_URL: 'pas une url' })).toThrow();
  });

  it('accepte une base locale (localhost, 127.0.0.1, ::1)', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      expect(() => assertLocalSeedTarget({ DATABASE_URL: `postgresql://u:p@${host}:5432/bla`, NODE_ENV: 'development' })).not.toThrow();
    }
  });

  it('mot de passe : lu dans DEMO_PASSWORD (s\'il est assez robuste) ou aléatoire, jamais une constante', () => {
    expect(demoPassword({ DEMO_PASSWORD: 'Local-Demo-2026x' })).toEqual({ value: 'Local-Demo-2026x', fromEnv: true });
    expect(() => demoPassword({ DEMO_PASSWORD: 'faible' })).toThrow(/DEMO_PASSWORD/);
    const a = demoPassword({});
    const b = demoPassword({});
    expect(a.fromEnv).toBe(false);
    expect(a.value).not.toBe(b.value);
    expect(a.value.length).toBeGreaterThanOrEqual(20);
  });
});

describe('script seed.demo.ts', () => {
  const fs = jest.requireActual('node:fs') as typeof import('node:fs');
  const path = jest.requireActual('node:path') as typeof import('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../../prisma/seed.demo.ts'), 'utf8');

  it('appelle le garde-fou avant toute écriture', () => {
    expect(source).toMatch(/assertLocalSeedTarget\(/);
    expect(source.indexOf('assertLocalSeedTarget(')).toBeLessThan(source.indexOf('upsertUser({'));
  });

  it('aucun mot de passe en clair, aucune coupure de la MFA, aucun compte d\'administration', () => {
    expect(source).not.toMatch(/password:\s*'[^']+'/);
    expect(source).not.toMatch(/Demo123!/);
    expect(source).not.toMatch(/mfaEnabled:\s*false/);
    expect(source).not.toMatch(/role:\s*'admin'|role:\s*'super_admin'/);
    // Aucune valeur de mot de passe affichée (le nom de la variable DEMO_PASSWORD peut l'être).
    expect(source).not.toMatch(/console\.log\([^;]*(secret\.value|\.password\b|\$\{[^}]*password)/i);
  });
});
