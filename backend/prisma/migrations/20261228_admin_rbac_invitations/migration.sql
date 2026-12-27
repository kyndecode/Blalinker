-- RBAC multi-admin : propriétaire protégé, invitations à usage unique, IP hachée dans le journal.
-- Additive : aucune colonne supprimée ni renommée, aucune donnée modifiée. Le propriétaire se
-- désigne lui-même par une requête manuelle (aucune adresse dans le dépôt).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_owner" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "admin_invitations" (
  "id"               UUID         NOT NULL DEFAULT gen_random_uuid(),
  "email"            VARCHAR(255) NOT NULL,
  "token_hash"       CHAR(64)     NOT NULL,
  "preset"           VARCHAR(40),
  "permissions"      JSONB        NOT NULL DEFAULT '[]',
  "admin_title"      VARCHAR(100),
  "invited_by_id"    UUID         NOT NULL,
  "expires_at"       TIMESTAMP(3) NOT NULL,
  "email_sent_at"    TIMESTAMP(3),
  "accepted_at"      TIMESTAMP(3),
  "accepted_user_id" UUID,
  "revoked_at"       TIMESTAMP(3),
  "revoked_by_id"    UUID,
  "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "admin_invitations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "admin_invitations_invited_by_id_fkey" FOREIGN KEY ("invited_by_id")
    REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "admin_invitations_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id")
    REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "admin_invitations_accepted_user_id_fkey" FOREIGN KEY ("accepted_user_id")
    REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "admin_invitations_expiry_max_48h" CHECK ("expires_at" <= "created_at" + INTERVAL '48 hours')
);
CREATE UNIQUE INDEX IF NOT EXISTS "admin_invitations_token_hash_key" ON "admin_invitations"("token_hash");
CREATE UNIQUE INDEX IF NOT EXISTS "admin_invitations_accepted_user_id_key" ON "admin_invitations"("accepted_user_id");
CREATE INDEX IF NOT EXISTS "admin_invitations_email_idx" ON "admin_invitations"("email");
CREATE INDEX IF NOT EXISTS "admin_invitations_expires_at_idx" ON "admin_invitations"("expires_at");
ALTER TABLE "admin_invitations" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "ip_hash" CHAR(64);

-- Garde-fou en base : le compte propriétaire n'est jamais rétrogradé, suspendu, banni ni
-- supprimé, quel que soit le chemin de code ; un seul propriétaire. Transfert : remettre
-- is_owner à false (requête manuelle), puis désigner le nouveau propriétaire.
CREATE OR REPLACE FUNCTION "protect_owner_account"() RETURNS trigger
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."is_owner" THEN RAISE EXCEPTION 'OWNER_PROTECTED'; END IF;
    RETURN OLD;
  END IF;
  IF NEW."is_owner" AND EXISTS (SELECT 1 FROM "users" WHERE "is_owner" AND "id" <> NEW."id") THEN
    RAISE EXCEPTION 'OWNER_ALREADY_SET';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."is_owner" AND NEW."is_owner" AND (
       NEW."role" IS DISTINCT FROM OLD."role"
    OR NEW."status" IN ('suspended', 'banned')
    OR NEW."deleted_at" IS NOT NULL) THEN
    RAISE EXCEPTION 'OWNER_PROTECTED';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS "users_protect_owner" ON "users";
CREATE TRIGGER "users_protect_owner" BEFORE INSERT OR UPDATE OR DELETE ON "users"
  FOR EACH ROW EXECUTE FUNCTION "protect_owner_account"();
