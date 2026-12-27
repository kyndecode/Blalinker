import { z } from 'zod';

export const searchSchema = z.object({
  lat:            z.coerce.number().min(-90).max(90),
  lng:            z.coerce.number().min(-180).max(180),
  radius:         z.coerce.number().min(1).max(100).default(10),
  category_id:    z.string().uuid().optional(),
  min_rating:     z.coerce.number().min(0).max(5).default(0),
  max_price:      z.coerce.number().positive().optional(),
  available_only: z.coerce.boolean().default(true),
  page:           z.coerce.number().min(1).default(1),
  limit:          z.coerce.number().min(1).max(50).default(20),
});

/** Montant positif, avec des messages en français (zod répond sinon en anglais technique, P-D3). */
const rate = (label: string) => z.coerce
  .number({ error: `${label} : saisissez un nombre.` })
  .positive(`${label} doit être supérieur à 0.`)
  .max(100_000_000, `${label} est trop élevé.`);

export const upsertProviderProfileSchema = z.object({
  businessName: z.string({ error: 'Nom commercial invalide.' }).trim()
    .min(2, 'Le nom commercial doit contenir au moins 2 caractères.').max(200, 'Le nom commercial est trop long (200 caractères maximum).').optional(),
  yearsExperience: z.coerce.number({ error: 'Années d’expérience : saisissez un nombre.' })
    .int('Années d’expérience : saisissez un nombre entier.')
    .min(0, 'Les années d’expérience ne peuvent pas être négatives.')
    .max(70, 'Années d’expérience : 70 au maximum.').optional(),
  hourlyRate: rate('Le tarif horaire').optional(),
  dailyRate: rate('Le tarif journalier').optional(),
  currency: z.string({ error: 'Devise invalide.' }).trim().toUpperCase().min(3, 'Devise invalide.').max(10, 'Devise invalide.').optional(),
  radiusKm: z.coerce.number({ error: 'Rayon d’intervention : saisissez un nombre.' })
    .int('Rayon d’intervention : saisissez un nombre entier de kilomètres.')
    .min(1, 'Le rayon d’intervention doit être d’au moins 1 km.')
    .max(200, 'Le rayon d’intervention ne peut pas dépasser 200 km.').optional(),
  isAvailable: z.coerce.boolean().optional(),
  bioPro: z.string({ error: 'Présentation invalide.' }).trim().max(3000, 'La présentation est trop longue (3000 caractères maximum).').optional(),
  city: z.string({ error: 'Ville invalide.' }).trim().max(100, 'Le nom de la ville est trop long (100 caractères maximum).').optional(),
  country: z.string({ error: 'Pays invalide.' }).trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Pays invalide : code à 2 lettres attendu.').optional(),
  address: z.string({ error: 'Adresse invalide.' }).trim().max(500, 'L’adresse est trop longue (500 caractères maximum).').optional(),
  latitude: z.coerce.number({ error: 'Position invalide.' }).min(-90, 'Position invalide.').max(90, 'Position invalide.').optional(),
  longitude: z.coerce.number({ error: 'Position invalide.' }).min(-180, 'Position invalide.').max(180, 'Position invalide.').optional(),
}).refine(
  (input) => (input.latitude === undefined && input.longitude === undefined)
    || (input.latitude !== undefined && input.longitude !== undefined),
  { message: 'latitude et longitude doivent être fournies ensemble' }
);

export const createProviderServiceSchema = z.object({
  categoryId: z.string().uuid('Catégorie invalide'),
  title: z.string().trim().min(3, 'Titre trop court').max(200, 'Titre trop long'),
  description: z.string().trim().max(3000, 'Description trop longue').optional(),
  priceType: z.enum(['hourly', 'fixed', 'daily']).optional(),
  price: z.coerce.number().positive('Prix invalide').max(100_000_000).optional(),
  isActive: z.coerce.boolean().optional(),
}).superRefine((input, ctx) => {
  if (input.priceType && input.price === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['price'],
      message: 'Le prix est requis quand priceType est défini',
    });
  }
});

export const updateProviderServiceSchema = z.object({
  categoryId: z.string().uuid('Catégorie invalide').optional(),
  title: z.string().trim().min(3, 'Titre trop court').max(200, 'Titre trop long').optional(),
  description: z.string().trim().max(3000, 'Description trop longue').optional(),
  priceType: z.enum(['hourly', 'fixed', 'daily']).optional(),
  price: z.coerce.number().positive('Prix invalide').max(100_000_000).optional(),
  isActive: z.coerce.boolean().optional(),
}).refine((input) => Object.keys(input).length > 0, {
  message: 'Aucune donnée à mettre à jour',
});

export type SearchInput = z.infer<typeof searchSchema>;
export type UpsertProviderProfileInput = z.infer<typeof upsertProviderProfileSchema>;
export type CreateProviderServiceInput = z.infer<typeof createProviderServiceSchema>;
export type UpdateProviderServiceInput = z.infer<typeof updateProviderServiceSchema>;
