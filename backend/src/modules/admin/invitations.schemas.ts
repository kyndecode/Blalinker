import { z } from 'zod';
import { ALL_PERMISSIONS, ROLE_PRESETS } from '../../config/permissions';

const permissionKey = z.string().refine((p) => (ALL_PERMISSIONS as readonly string[]).includes(p), 'Permission inconnue');

/**
 * Invitation d'un membre : jamais de rôle super-administrateur ni de mot de passe choisi par un
 * tiers (champs inconnus refusés). Le membre choisit lui-même son mot de passe à l'acceptation.
 */
export const createInvitationSchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide').max(255).transform((v) => v.toLowerCase()),
  preset: z.string().refine((p) => Object.prototype.hasOwnProperty.call(ROLE_PRESETS, p), 'Rôle prédéfini inconnu').optional(),
  permissions: z.array(permissionKey).max(ALL_PERMISSIONS.length).optional(),
  adminTitle: z.string().trim().min(1).max(100).optional(),
}).strict();

export const invitationTokenSchema = z.object({
  token: z.string().min(20).max(200),
}).strict();

export const acceptInvitationSchema = z.object({
  token: z.string().min(20).max(200),
  firstName: z.string().trim().min(1, 'Prénom requis').max(100),
  lastName: z.string().trim().min(1, 'Nom requis').max(100),
  password: z
    .string()
    .min(12, 'Minimum 12 caractères')
    .max(128, 'Maximum 128 caractères')
    .regex(/[A-Z]/, 'Doit contenir au moins une lettre majuscule')
    .regex(/[a-z]/, 'Doit contenir au moins une lettre minuscule')
    .regex(/[0-9]/, 'Doit contenir au moins un chiffre'),
}).strict();

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
