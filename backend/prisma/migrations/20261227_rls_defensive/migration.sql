-- Défense en profondeur Supabase : RLS activé SANS politique sur toutes les tables du schéma
-- public, et retrait des droits des rôles de l'API REST Supabase (anon, authenticated).
-- L'API BLALINKER n'est pas concernée : Prisma se connecte avec le rôle PROPRIÉTAIRE des tables,
-- auquel RLS ne s'applique pas tant que FORCE ROW LEVEL SECURITY n'est pas posé (volontairement
-- absent). Idempotent ; sans effet sur les droits d'une base sans rôles Supabase (banc local, CI).
-- Toute table créée par une migration ultérieure doit activer RLS elle-même
-- (contrôlé par tests/unit/migrations-rls.test.ts).
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;
END
$$;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
    END IF;
  END LOOP;
END
$$;
