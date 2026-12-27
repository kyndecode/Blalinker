/**
 * SEC-16 : la migration défensive existe, ne touche les rôles de l'API REST Supabase que s'ils
 * existent (banc local et CI sans ces rôles), ne pose jamais FORCE ROW LEVEL SECURITY, et toute
 * table créée par une migration POSTÉRIEURE active RLS elle-même.
 */
import fs from 'fs';
import path from 'path';

const dir = path.join(__dirname, '../../prisma/migrations');
const folders = fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isDirectory()).sort();
const RLS = folders.find((f) => f.endsWith('_rls_defensive'));
/** Instructions SQL sans les commentaires `--`. */
const statements = (folder: string) => fs.readFileSync(path.join(dir, folder, 'migration.sql'), 'utf8')
  .split(/\r?\n/).map((line) => line.replace(/--.*$/, '')).join('\n');

describe('migrations : RLS défensif', () => {
  it('migration rls_defensive présente, gardée par IF EXISTS sur anon / authenticated', () => {
    expect(RLS).toBeDefined();
    const sql = statements(RLS!);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = r\)/);
    expect(sql).toMatch(/'anon',\s*'authenticated'/);
    expect(sql).not.toMatch(/FORCE ROW LEVEL SECURITY/i);
    expect(sql).not.toMatch(/service_role|postgres\b/i);
  });

  it('toute fonction créée après rls_defensive fixe son search_path (Security Advisor Supabase)', () => {
    const later = folders.filter((f) => RLS && f > RLS);
    for (const folder of later) {
      const sql = statements(folder);
      const functions = sql.split(/CREATE (?:OR REPLACE )?FUNCTION/i).slice(1);
      for (const body of functions) {
        const header = body.slice(0, body.indexOf('$$'));
        expect({ folder, header, searchPath: /SET search_path\s*=\s*public/i.test(header) })
          .toEqual({ folder, header, searchPath: true });
      }
    }
  });

  it('toute table créée après rls_defensive active RLS dans sa migration', () => {
    const later = folders.filter((f) => RLS && f > RLS);
    for (const folder of later) {
      const sql = statements(folder);
      const created = [...sql.matchAll(/CREATE TABLE(?: IF NOT EXISTS)? "?(\w+)"?/gi)].map((m) => m[1]);
      for (const table of created) {
        expect({ folder, table, rls: new RegExp(`ALTER TABLE "?${table}"? ENABLE ROW LEVEL SECURITY`, 'i').test(sql) })
          .toEqual({ folder, table, rls: true });
      }
    }
  });
});
