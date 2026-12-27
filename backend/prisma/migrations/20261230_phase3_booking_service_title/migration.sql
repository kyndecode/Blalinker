-- Phase 3 (P-D4, relecture) : titre du service copié dans la réservation au moment de la demande.
-- Migration ADDITIVE : une colonne nullable, aucune donnée existante modifiée ni remplie.
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "service_title" TEXT;
