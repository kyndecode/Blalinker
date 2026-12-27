-- Phase 3 (2026-12-27) : ADDITIVE uniquement. Quatre colonnes NULLABLES ajoutées, aucune donnée
-- modifiée, aucune colonne, contrainte ni index supprimé. Idempotente (IF NOT EXISTS).
-- - profiles.id_rejected_at / id_rejection_reason : pièce d'identité refusée, distincte d'une
--   pièce en attente (A-D2) ; remises à vide au dépôt d'une nouvelle pièce.
-- - provider_services.archived_at : service supprimé par le prestataire mais référencé par des
--   réservations ; masqué partout (P-D4).
-- - reports.resolution_note : motif communiqué à l'auteur d'un signalement classé (A-D8).
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "id_rejected_at" TIMESTAMP(3);
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "id_rejection_reason" TEXT;
ALTER TABLE "provider_services" ADD COLUMN IF NOT EXISTS "archived_at" TIMESTAMP(3);
ALTER TABLE "reports" ADD COLUMN IF NOT EXISTS "resolution_note" TEXT;
