/**
 * État de la pièce d'identité (KYC), calculé à partir du profil (A-D2, 2026-12-27).
 *
 * - `none`     : aucune pièce déposée ;
 * - `pending`  : pièce déposée, à traiter par l'équipe ;
 * - `rejected` : pièce refusée (date et motif dans `idRejectedAt` / `idRejectionReason`) ;
 *                le prestataire doit en déposer une nouvelle, qui repasse alors en `pending` ;
 * - `verified` : identité validée.
 */
import type { Prisma } from '@prisma/client';

export const KYC_STATUSES = ['none', 'pending', 'rejected', 'verified'] as const;
export type KycStatus = (typeof KYC_STATUSES)[number];

export function kycStatusOf(
  profile: { idCardUrl?: string | null; idVerified?: boolean | null; idRejectedAt?: Date | null } | null | undefined,
): KycStatus {
  if (!profile) return 'none';
  if (profile.idVerified) return 'verified';
  if (!profile.idCardUrl) return 'none';
  return profile.idRejectedAt ? 'rejected' : 'pending';
}

/** Filtre Prisma sur un utilisateur selon l'état de sa pièce. */
export function userKycWhere(status: KycStatus): Prisma.UserWhereInput {
  switch (status) {
    case 'verified':
      return { profile: { is: { idVerified: true } } };
    case 'pending':
      return { profile: { is: { idVerified: false, idCardUrl: { not: null }, idRejectedAt: null } } };
    case 'rejected':
      return { profile: { is: { idVerified: false, idCardUrl: { not: null }, idRejectedAt: { not: null } } } };
    case 'none':
    default:
      return { OR: [{ profile: { is: null } }, { profile: { is: { idVerified: false, idCardUrl: null } } }] };
  }
}

/**
 * Pièces réellement à traiter par l'équipe KYC : prestataires non supprimés, en attente ou
 * actifs (jamais un compte supprimé, suspendu ou banni, ni un client).
 */
export const KYC_TO_REVIEW_WHERE: Prisma.UserWhereInput = {
  role: 'provider',
  deletedAt: null,
  status: { in: ['pending', 'active'] },
  ...userKycWhere('pending'),
};
