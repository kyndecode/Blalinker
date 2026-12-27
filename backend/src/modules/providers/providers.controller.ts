import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { shortName } from '../site/site.controller';
import { paginate, getSkip, getPaginationParams } from '../../utils/pagination.util';
import {
  coarseCoordinate,
  coarseDistanceKm,
  ownAccountSelect,
  publicProfileSelect,
  publicProviderProfileSelect,
} from '../../utils/serializers';
import type {
  SearchInput,
  UpsertProviderProfileInput,
  CreateProviderServiceInput,
  UpdateProviderServiceInput,
} from './providers.schemas';
import { kycStatusOf } from '../../utils/kyc.util';
import { CATEGORY_UNAVAILABLE, visibleCategorySql, visibleCategoryWhere } from '../../utils/categoryVisibility';

/** Un seul service par sous-catégorie et par prestataire (P-D15 : code d'erreur précis ; E3 : même mot que le site). */
const SERVICE_ALREADY_EXISTS = {
  error: 'Vous proposez déjà un service dans cette sous-catégorie : modifiez-le plutôt que d’en créer un nouveau.',
  code: 'SERVICE_ALREADY_EXISTS',
} as const;
const serviceCategorySelect = { category: { select: { id: true, name: true, slug: true } } } as const;

/** Son propre compte prestataire, avec l'état de sa pièce d'identité (P-D5, A-D2). */
function withKycStatus<T extends { profile: Parameters<typeof kycStatusOf>[0] } | null>(account: T) {
  if (!account || !account.profile) return account;
  return { ...account, profile: { ...account.profile, kycStatus: kycStatusOf(account.profile) } };
}

export const providersController = {
  /** GET /providers/search — Recherche géolocalisée (Haversine — sans PostGIS) */
  async search(req: Request, res: Response) {
    try {
      const q = req.query as unknown as SearchInput;
      const skip = getSkip({ page: q.page, limit: q.limit });

      // Formule Haversine en SQL pur (compatible PostgreSQL standard, sans PostGIS)
      const providers = await prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT
          u.id,
          p.first_name     AS "firstName",
          p.last_name      AS "lastName",
          p.avatar_url     AS "avatarUrl",
          p.city,
          p.country,
          p.latitude::float AS latitude,
          p.longitude::float AS longitude,
          p.id_verified    AS "idVerified",
          pp.rating_average AS "ratingAverage",
          pp.rating_count  AS "ratingCount",
          pp.hourly_rate   AS "hourlyRate",
          pp.is_available  AS "isAvailable",
          pp.completed_jobs AS "completedJobs",
          pp.is_premium    AS "isPremium",
          ROUND(
            (6371.0 * 2.0 * ASIN(SQRT(
              POWER(SIN(RADIANS((p.latitude::float  - ${q.lat}::float) / 2.0)), 2) +
              COS(RADIANS(${q.lat}::float)) * COS(RADIANS(p.latitude::float)) *
              POWER(SIN(RADIANS((p.longitude::float - ${q.lng}::float) / 2.0)), 2)
            )))::numeric, 1
          ) AS "distanceKm",
          json_agg(DISTINCT c.name) AS categories
        FROM users u
        JOIN profiles p          ON p.user_id = u.id
        JOIN provider_profiles pp ON pp.user_id = u.id
        JOIN provider_services ps ON ps.provider_id = u.id
        JOIN categories c         ON c.id = ps.category_id
        WHERE u.role = 'provider'
          -- E1 : services des catégories retirées (ou de leurs sous-catégories) ignorés.
          AND ${visibleCategorySql('c')}
          AND u.status = 'active'
          AND u.deleted_at IS NULL
          AND p.id_verified = true
          AND pp.rating_average >= ${q.min_rating}
          AND (${q.available_only} = false OR pp.is_available = true)
          AND ps.is_active = true
          -- Catégorie : elle-même et, pour une catégorie principale, ses sous-catégories (C-D5).
          AND (${q.category_id ?? null}::uuid IS NULL OR ps.category_id = ${q.category_id ?? null}::uuid
               OR ps.category_id IN (SELECT id FROM categories WHERE parent_id = ${q.category_id ?? null}::uuid))
          AND (${q.max_price ?? null}::numeric IS NULL OR pp.hourly_rate IS NULL OR pp.hourly_rate <= ${q.max_price ?? null}::numeric)
          AND p.latitude  IS NOT NULL
          AND p.longitude IS NOT NULL
          -- Pré-filtre bounding-box (sargable → index profiles(latitude,longitude))
          AND p.latitude  BETWEEN (${q.lat}::float - (${q.radius}::float / 111.045))::numeric
                              AND (${q.lat}::float + (${q.radius}::float / 111.045))::numeric
          AND p.longitude BETWEEN (${q.lng}::float - (${q.radius}::float / (111.045 * GREATEST(COS(RADIANS(${q.lat}::float)), 0.01))))::numeric
                              AND (${q.lng}::float + (${q.radius}::float / (111.045 * GREATEST(COS(RADIANS(${q.lat}::float)), 0.01))))::numeric
          AND (6371.0 * 2.0 * ASIN(SQRT(
            POWER(SIN(RADIANS((p.latitude::float  - ${q.lat}::float) / 2.0)), 2) +
            COS(RADIANS(${q.lat}::float)) * COS(RADIANS(p.latitude::float)) *
            POWER(SIN(RADIANS((p.longitude::float - ${q.lng}::float) / 2.0)), 2)
          ))) <= ${q.radius}
        GROUP BY
          u.id, p.first_name, p.last_name, p.avatar_url, p.city, p.country,
          p.id_verified, pp.rating_average, pp.rating_count, pp.hourly_rate,
          pp.is_available, pp.completed_jobs, pp.is_premium,
          p.longitude, p.latitude
        ORDER BY pp.rating_average DESC, "distanceKm" ASC
        LIMIT ${q.limit} OFFSET ${skip}
      `;

      const countResult = await prisma.$queryRaw<[{ count: bigint }]>`
        SELECT COUNT(DISTINCT u.id) AS count
        FROM users u
        JOIN profiles p          ON p.user_id = u.id
        JOIN provider_profiles pp ON pp.user_id = u.id
        JOIN provider_services ps ON ps.provider_id = u.id
        JOIN categories c         ON c.id = ps.category_id
        WHERE u.role = 'provider'
          AND ${visibleCategorySql('c')}
          AND u.status = 'active'
          AND u.deleted_at IS NULL
          AND p.id_verified = true
          AND pp.rating_average >= ${q.min_rating}
          AND (${q.available_only} = false OR pp.is_available = true)
          AND ps.is_active = true
          -- Catégorie : elle-même et, pour une catégorie principale, ses sous-catégories (C-D5).
          AND (${q.category_id ?? null}::uuid IS NULL OR ps.category_id = ${q.category_id ?? null}::uuid
               OR ps.category_id IN (SELECT id FROM categories WHERE parent_id = ${q.category_id ?? null}::uuid))
          AND (${q.max_price ?? null}::numeric IS NULL OR pp.hourly_rate IS NULL OR pp.hourly_rate <= ${q.max_price ?? null}::numeric)
          AND p.latitude IS NOT NULL
          AND p.longitude IS NOT NULL
          -- Pré-filtre bounding-box (sargable → index profiles(latitude,longitude))
          AND p.latitude  BETWEEN (${q.lat}::float - (${q.radius}::float / 111.045))::numeric
                              AND (${q.lat}::float + (${q.radius}::float / 111.045))::numeric
          AND p.longitude BETWEEN (${q.lng}::float - (${q.radius}::float / (111.045 * GREATEST(COS(RADIANS(${q.lat}::float)), 0.01))))::numeric
                              AND (${q.lng}::float + (${q.radius}::float / (111.045 * GREATEST(COS(RADIANS(${q.lat}::float)), 0.01))))::numeric
          AND (6371.0 * 2.0 * ASIN(SQRT(
            POWER(SIN(RADIANS((p.latitude::float  - ${q.lat}::float) / 2.0)), 2) +
            COS(RADIANS(${q.lat}::float)) * COS(RADIANS(p.latitude::float)) *
            POWER(SIN(RADIANS((p.longitude::float - ${q.lng}::float) / 2.0)), 2)
          ))) <= ${q.radius}
      `;

      const total = Number(countResult[0]?.count ?? 0);
      // Position publique approximative (≈ 1 km) : jamais l'adresse ni les coordonnées exactes.
      const rows = providers.map((row) => ({
        ...row,
        latitude: coarseCoordinate(row.latitude),
        longitude: coarseCoordinate(row.longitude),
        distanceKm: coarseDistanceKm(row.distanceKm),
      }));
      res.json(paginate(rows, total, { page: q.page, limit: q.limit }));
    } catch (err) {
      console.error('Search error:', err);
      res.status(500).json({ error: 'Erreur de recherche' });
    }
  },

  /** GET /providers/:id — Profil public */
  async getProfile(req: Request, res: Response) {
    const { id } = req.params;
    try {
      // Liste blanche : ni e-mail, ni téléphone, ni adresse, ni donnée de compte.
      // DATA-04 : pas de profil public tant que la pièce d'identité n'est pas validée.
      const provider = await prisma.user.findFirst({
        where: { id, role: 'provider', status: 'active', deletedAt: null, profile: { is: { idVerified: true } } },
        select: {
          id: true,
          role: true,
          createdAt: true,
          profile: { select: publicProfileSelect },
          providerProfile: { select: publicProviderProfileSelect },
          services: {
            // E1 : service d'une catégorie retirée masqué (et donc non réservable).
            where: { isActive: true, archivedAt: null, category: visibleCategoryWhere },
            select: {
              id: true, title: true, description: true, priceType: true, price: true, categoryId: true,
              category: { select: { name: true, slug: true } },
            },
          },
          _count: { select: { receivedReviews: { where: { isApproved: true } } } },
        },
      });

      if (!provider) return res.status(404).json({ error: 'Prestataire introuvable' });

      // C-D9 : le site désactive « Réserver » d'après `bookable` (même règle que la création
      // d'une réservation : prestataire disponible et au moins un service actif avec un prix).
      const isAvailable = provider.providerProfile?.isAvailable !== false;
      const bookable = isAvailable && provider.services.some((s) => s.price !== null && Number(s.price) > 0);
      return res.json({
        ...provider,
        rating: Number(provider.providerProfile?.ratingAverage ?? 0),
        reviewCount: provider.providerProfile?.ratingCount ?? 0,
        isVerified: provider.profile?.idVerified ?? false,
        isAvailable,
        bookable,
      });
    } catch (err) {
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** GET /providers/:id/reviews — Avis publics */
  async getReviews(req: Request, res: Response) {
    const { id } = req.params;
    const { page, limit } = getPaginationParams(req.query as Record<string, unknown>);
    // Avis publiés uniquement ; aucun identifiant interne (auteur, réservation, modérateur).
    const where = { reviewedId: id, isApproved: true, isFlagged: false };

    try {
      const [reviews, total] = await Promise.all([
        prisma.review.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: getSkip({ page, limit }),
          take: limit,
          select: {
            id: true,
            rating: true,
            comment: true,
            response: true,
            responseAt: true,
            createdAt: true,
            reviewer: { select: { profile: { select: { firstName: true, lastName: true, avatarUrl: true } } } },
          },
        }),
        prisma.review.count({ where }),
      ]);

      const rows = reviews.map(({ reviewer, ...review }) => ({
        ...review,
        reviewerName: shortName(reviewer.profile?.firstName, reviewer.profile?.lastName),
        reviewerAvatarUrl: reviewer.profile?.avatarUrl ?? null,
      }));
      res.json(paginate(rows, total, { page, limit }));
    } catch (err) {
      res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** GET /providers/me/profile */
  async getMyProfile(req: Request, res: Response) {
    try {
      const provider = await prisma.user.findFirst({
        where: {
          id: req.user!.id,
          role: 'provider',
          deletedAt: null,
        },
        select: { ...ownAccountSelect, profile: true, providerProfile: true },
      });

      if (!provider) {
        return res.status(404).json({ error: 'Profil prestataire introuvable' });
      }

      return res.json(withKycStatus(provider));
    } catch {
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** POST/PUT /providers/me/profile */
  async upsertMyProfile(req: Request, res: Response) {
    const payload = req.body as UpsertProviderProfileInput;
    const providerId = req.user!.id;

    try {
      const updated = await prisma.$transaction(async (tx) => {
        await tx.providerProfile.upsert({
          where: { userId: providerId },
          update: {
            businessName: payload.businessName,
            yearsExperience: payload.yearsExperience,
            hourlyRate: payload.hourlyRate !== undefined ? new Prisma.Decimal(payload.hourlyRate) : undefined,
            dailyRate: payload.dailyRate !== undefined ? new Prisma.Decimal(payload.dailyRate) : undefined,
            currency: payload.currency,
            radiusKm: payload.radiusKm,
            isAvailable: payload.isAvailable,
            bioPro: payload.bioPro,
          },
          create: {
            userId: providerId,
            businessName: payload.businessName,
            yearsExperience: payload.yearsExperience ?? 0,
            hourlyRate: payload.hourlyRate !== undefined ? new Prisma.Decimal(payload.hourlyRate) : undefined,
            dailyRate: payload.dailyRate !== undefined ? new Prisma.Decimal(payload.dailyRate) : undefined,
            currency: payload.currency ?? 'XOF',
            radiusKm: payload.radiusKm ?? 10,
            isAvailable: payload.isAvailable ?? true,
            bioPro: payload.bioPro,
          },
        });

        if (
          payload.city !== undefined
          || payload.country !== undefined
          || payload.address !== undefined
          || payload.latitude !== undefined
          || payload.longitude !== undefined
        ) {
          await tx.profile.upsert({
            where: { userId: providerId },
            update: {
              city: payload.city,
              country: payload.country,
              address: payload.address,
              latitude: payload.latitude !== undefined ? new Prisma.Decimal(payload.latitude) : undefined,
              longitude: payload.longitude !== undefined ? new Prisma.Decimal(payload.longitude) : undefined,
            },
            create: {
              userId: providerId,
              firstName: 'Prestataire',
              lastName: 'BLA',
              city: payload.city,
              country: payload.country ?? 'SN',
              address: payload.address,
              latitude: payload.latitude !== undefined ? new Prisma.Decimal(payload.latitude) : undefined,
              longitude: payload.longitude !== undefined ? new Prisma.Decimal(payload.longitude) : undefined,
            },
          });
        }

        return tx.user.findUnique({
          where: { id: providerId },
          select: { ...ownAccountSelect, profile: true, providerProfile: true },
        });
      });

      return res.json(withKycStatus(updated));
    } catch {
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** GET /providers/me/services */
  async listMyServices(req: Request, res: Response) {
    try {
      // Services supprimés mais conservés pour l'historique des réservations : jamais listés (P-D4).
      const services = await prisma.providerService.findMany({
        where: { providerId: req.user!.id, archivedAt: null },
        include: { category: { select: { id: true, name: true, slug: true } } },
        orderBy: { createdAt: 'desc' },
      });
      return res.json({ data: services });
    } catch {
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** POST /providers/me/services */
  async createMyService(req: Request, res: Response) {
    const payload = req.body as CreateProviderServiceInput;

    try {
      const category = await prisma.category.findFirst({
        where: { id: payload.categoryId, ...visibleCategoryWhere },
        select: { id: true },
      });
      if (!category) {
        return res.status(404).json(CATEGORY_UNAVAILABLE);
      }

      const fields = {
        title: payload.title,
        description: payload.description ?? null,
        priceType: payload.priceType ?? null,
        price: payload.price !== undefined ? new Prisma.Decimal(payload.price) : null,
        isActive: payload.isActive ?? true,
      };
      const existing = await prisma.providerService.findUnique({
        where: { providerId_categoryId: { providerId: req.user!.id, categoryId: payload.categoryId } },
        select: { id: true, title: true, archivedAt: true },
      });
      if (existing && !existing.archivedAt) return res.status(409).json(SERVICE_ALREADY_EXISTS);

      // Catégorie libérée par la suppression d'un service encore référencé par des réservations
      // (P-D4) : sa ligne archivée est réutilisée pour le nouveau service (une seule ligne par
      // catégorie et par prestataire en base). Les réservations gardent leur montant, et l'ancien
      // titre est d'abord copié dans celles qui ne l'ont pas encore enregistré.
      const service = existing
        ? (await prisma.$transaction([
          prisma.booking.updateMany({
            where: { serviceId: existing.id, serviceTitle: null },
            data: { serviceTitle: existing.title },
          }),
          prisma.providerService.update({
            where: { id: existing.id },
            data: { ...fields, archivedAt: null },
            include: serviceCategorySelect,
          }),
        ]))[1]
        : await prisma.providerService.create({
          data: { providerId: req.user!.id, categoryId: payload.categoryId, ...fields },
          include: serviceCategorySelect,
        });

      return res.status(201).json(service);
    } catch (err: unknown) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return res.status(409).json(SERVICE_ALREADY_EXISTS);
      }
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** PUT /providers/me/services/:id */
  async updateMyService(req: Request, res: Response) {
    const { id } = req.params;
    const payload = req.body as UpdateProviderServiceInput;

    try {
      const existing = await prisma.providerService.findFirst({
        where: { id, providerId: req.user!.id, archivedAt: null },
        select: { id: true },
      });
      if (!existing) {
        return res.status(404).json({ error: 'Service introuvable' });
      }

      if (payload.categoryId) {
        const category = await prisma.category.findFirst({
          where: { id: payload.categoryId, ...visibleCategoryWhere },
          select: { id: true },
        });
        if (!category) {
          return res.status(404).json(CATEGORY_UNAVAILABLE);
        }
      }

      const updated = await prisma.providerService.update({
        where: { id },
        data: {
          categoryId: payload.categoryId,
          title: payload.title,
          description: payload.description,
          priceType: payload.priceType,
          price: payload.price !== undefined ? new Prisma.Decimal(payload.price) : undefined,
          isActive: payload.isActive,
        },
        include: { category: { select: { id: true, name: true, slug: true } } },
      });

      return res.json(updated);
    } catch (err: unknown) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return res.status(409).json(SERVICE_ALREADY_EXISTS);
      }
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /**
   * DELETE /providers/me/services/:id (P-D4) — vraie suppression si aucune réservation ne
   * référence le service ; sinon archivage (conservé pour l'historique des réservations, masqué
   * partout, catégorie libérée pour un nouveau service).
   */
  async deleteMyService(req: Request, res: Response) {
    const { id } = req.params;
    try {
      const existing = await prisma.providerService.findFirst({
        where: { id, providerId: req.user!.id, archivedAt: null },
        select: { id: true, _count: { select: { bookings: true } } },
      });
      if (!existing) {
        return res.status(404).json({ error: 'Service introuvable' });
      }

      if (existing._count.bookings === 0) {
        try {
          await prisma.providerService.delete({ where: { id } });
          return res.json({ message: 'Service supprimé', deleted: true });
        } catch (err: unknown) {
          // Réservation créée entre-temps (clé étrangère) : archivage ci-dessous.
          if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003')) throw err;
        }
      }

      await prisma.providerService.update({
        where: { id },
        data: { isActive: false, archivedAt: new Date() },
      });
      return res.json({ message: 'Service supprimé', archived: true });
    } catch {
      return res.status(500).json({ error: 'Erreur serveur' });
    }
  },

  /** PUT /providers/me/availability */
  async updateAvailability(req: Request, res: Response) {
    const { isAvailable } = req.body;
    try {
      await prisma.providerProfile.upsert({
        where: { userId: req.user!.id },
        update: { isAvailable: Boolean(isAvailable) },
        create: {
          userId: req.user!.id,
          isAvailable: Boolean(isAvailable),
        },
      });
      res.json({ message: 'Disponibilité mise à jour' });
    } catch (err) {
      res.status(500).json({ error: 'Erreur serveur' });
    }
  },
};
