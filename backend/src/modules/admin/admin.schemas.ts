import { z } from 'zod';

export const userStatusValues = ['active', 'suspended', 'banned', 'pending'] as const;

export const updateUserStatusSchema = z.object({
  status: z.enum(userStatusValues, { error: 'Statut invalide' }),
  reason: z.string().trim().max(500).optional(),
});
export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;

export const verifyIdentitySchema = z.object({
  approved: z.boolean({ error: (issue) => (issue.input === undefined ? 'Décision requise' : 'Décision invalide') }),
  comment: z.string().trim().max(500).optional(),
}).refine((v) => v.approved || (v.comment && v.comment.length >= 5), {
  message: 'Indiquez le motif du refus (5 caractères minimum).',
  path: ['comment'],
});
export type VerifyIdentityInput = z.infer<typeof verifyIdentitySchema>;

export const reportStatusValues = ['pending', 'reviewed', 'resolved', 'dismissed'] as const;

export const resolveReportSchema = z.object({
  status: z.enum(reportStatusValues, { error: 'Statut invalide' }).default('resolved'),
  // Motif communiqué à l'auteur ; obligatoire pour « classer sans suite » (A-D8).
  reason: z.string({ error: 'Motif invalide' }).trim().max(500, 'Motif trop long (500 caractères maximum)').optional(),
}).refine((v) => v.status !== 'dismissed' || (v.reason !== undefined && v.reason.length >= 5), {
  message: 'Indiquez le motif communiqué à l’auteur du signalement (5 caractères minimum).',
  path: ['reason'],
});
export type ResolveReportInput = z.infer<typeof resolveReportSchema>;

/** Icône : URL https (image) ou court symbole (emoji), comme les catégories existantes. */
const iconSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) => /^https:\/\/[^\s]+$/i.test(v) || (v.length > 0 && v.length <= 16 && !/[<>"'`]/.test(v)),
    'Icône invalide : URL https ou symbole court',
  );

const categoryFields = {
  name: z.string().trim().min(2, 'Nom trop court').max(100),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Identifiant URL : lettres minuscules, chiffres et tirets'),
  description: z.string().trim().max(2000).nullable().optional(),
  iconUrl: iconSchema.nullable().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  parentId: z.string().uuid('Catégorie parente invalide').nullable().optional(),
};

export const createCategorySchema = z.object(categoryFields).strict();
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = z
  .object(categoryFields)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Aucune modification fournie');
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

export const rejectReviewSchema = z.object({
  reason: z.string().trim().min(5, 'Motif trop court (5 caractères minimum)').max(500, 'Motif trop long'),
}).strict();
export type RejectReviewInput = z.infer<typeof rejectReviewSchema>;

export const resolveDisputeSchema = z.object({
  outcome: z.enum(['validate', 'cancel'], { error: 'Décision invalide' }),
  note: z.string().trim().min(5, 'Expliquez la décision (5 caractères minimum)').max(500, 'Note trop longue'),
}).strict();
export type ResolveDisputeInput = z.infer<typeof resolveDisputeSchema>;
