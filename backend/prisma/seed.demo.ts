/**
 * Données de DÉMONSTRATION pour une base LOCALE uniquement : un client, un prestataire, un
 * service et une demande de prestation.
 * Garde-fous (`seed-guard.ts`) : refus en production, chez un hébergeur ou sur une base
 * distante. Aucun mot de passe dans le dépôt : DEMO_PASSWORD (variable locale) ou mot de passe
 * aléatoire jamais affiché. Aucun compte d'administration ; la double authentification n'est
 * jamais désactivée. Adresses en .invalid : aucun e-mail ne peut partir.
 *
 * Usage (depuis backend/) : DEMO_PASSWORD='…' npx tsx prisma/seed.demo.ts
 */
import { Prisma, PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { assertLocalSeedTarget, demoPassword } from './seed-guard';

const prisma = new PrismaClient();
const DEMO_BOOKING_MARKER = 'DEMO_BOOKING_CLIENT_PROVIDER_V1';

const demoAccounts = {
  client: {
    email: 'client@demo.blalinker.invalid',
    phone: '+221770001001',
    firstName: 'Awa',
    lastName: 'Diop',
    city: 'Dakar',
    address: 'Mermoz, Dakar',
  },
  provider: {
    email: 'prestataire@demo.blalinker.invalid',
    phone: '+221770001002',
    firstName: 'Moussa',
    lastName: 'Ndiaye',
    city: 'Dakar',
    address: 'Point E, Dakar',
    businessName: 'Ndiaye Plomberie Express',
  },
};

async function upsertUser(params: {
  email: string;
  phone: string;
  role: 'client' | 'provider';
  firstName: string;
  lastName: string;
  city: string;
  address: string;
}, secret: { value: string; fromEnv: boolean }) {
  const passwordHash = await bcrypt.hash(secret.value, 12);

  // Compte existant : seul DEMO_PASSWORD remplace son mot de passe ; son statut (suspendu,
  // supprimé) et sa double authentification ne sont jamais modifiés.
  const user = await prisma.user.upsert({
    where: { email: params.email },
    update: {
      phone: params.phone,
      role: params.role,
      ...(secret.fromEnv ? { passwordHash } : {}),
    },
    create: {
      email: params.email,
      phone: params.phone,
      passwordHash,
      role: params.role,
      status: 'active',
    },
  });

  await prisma.profile.upsert({
    where: { userId: user.id },
    update: {
      firstName: params.firstName,
      lastName: params.lastName,
      city: params.city,
      address: params.address,
      country: 'SN',
      idVerified: true,
      idVerifiedAt: new Date(),
    },
    create: {
      userId: user.id,
      firstName: params.firstName,
      lastName: params.lastName,
      city: params.city,
      address: params.address,
      country: 'SN',
      idVerified: true,
      idVerifiedAt: new Date(),
    },
  });

  return user;
}

async function getOrCreateCategory() {
  const bySlug = await prisma.category.findFirst({
    where: { slug: 'plomberie', isActive: true },
  });
  if (bySlug) return bySlug;

  const firstActive = await prisma.category.findFirst({
    where: { isActive: true },
    orderBy: { sortOrder: 'asc' },
  });
  if (firstActive) return firstActive;

  return prisma.category.create({
    data: {
      name: 'Services Généraux',
      slug: 'services-generaux',
      description: 'Catégorie générique de démonstration',
      isActive: true,
      sortOrder: 999,
    },
  });
}

async function main() {
  // Avant toute lecture ou écriture : base locale uniquement.
  assertLocalSeedTarget(process.env);
  const secret = demoPassword(process.env);
  console.log('=== Données de démonstration LOCALES : comptes + demande de prestation ===');

  const client = await upsertUser({
    ...demoAccounts.client,
    role: 'client',
  }, secret);

  const provider = await upsertUser({
    ...demoAccounts.provider,
    role: 'provider',
  }, secret);

  // Géolocalisation du prestataire à Abidjan (centre de recherche par défaut du site)
  // — INDISPENSABLE pour qu'il apparaisse dans la recherche géo.
  await prisma.profile.update({
    where: { userId: provider.id },
    data: {
      city: 'Abidjan',
      country: 'CI',
      latitude: new Prisma.Decimal('5.3600'),
      longitude: new Prisma.Decimal('-4.0083'),
    },
  });

  await prisma.providerProfile.upsert({
    where: { userId: provider.id },
    update: {
      businessName: demoAccounts.provider.businessName,
      yearsExperience: 6,
      hourlyRate: new Prisma.Decimal('8000'),
      dailyRate: new Prisma.Decimal('45000'),
      currency: 'XOF',
      radiusKm: 25,
      isAvailable: true,
      ratingAverage: new Prisma.Decimal('4.8'),
      ratingCount: 12,
      completedJobs: 20,
      bioPro: 'Interventions rapides en plomberie à Dakar et environs.',
    },
    create: {
      userId: provider.id,
      businessName: demoAccounts.provider.businessName,
      yearsExperience: 6,
      hourlyRate: new Prisma.Decimal('8000'),
      dailyRate: new Prisma.Decimal('45000'),
      currency: 'XOF',
      radiusKm: 25,
      isAvailable: true,
      ratingAverage: new Prisma.Decimal('4.8'),
      ratingCount: 12,
      completedJobs: 20,
      bioPro: 'Interventions rapides en plomberie à Dakar et environs.',
    },
  });

  const category = await getOrCreateCategory();

  const service = await prisma.providerService.upsert({
    where: {
      providerId_categoryId: {
        providerId: provider.id,
        categoryId: category.id,
      },
    },
    update: {
      title: 'Dépannage plomberie à domicile',
      description: 'Réparation fuite, débouchage et maintenance plomberie.',
      priceType: 'fixed',
      price: new Prisma.Decimal('15000'),
      isActive: true,
    },
    create: {
      providerId: provider.id,
      categoryId: category.id,
      title: 'Dépannage plomberie à domicile',
      description: 'Réparation fuite, débouchage et maintenance plomberie.',
      priceType: 'fixed',
      price: new Prisma.Decimal('15000'),
      isActive: true,
    },
  });

  let booking = await prisma.booking.findFirst({
    where: {
      clientId: client.id,
      providerId: provider.id,
      notes: DEMO_BOOKING_MARKER,
    },
  });

  if (!booking) {
    booking = await prisma.booking.create({
      data: {
        clientId: client.id,
        providerId: provider.id,
        serviceId: service.id,
        status: 'pending',
        description: 'Fuite sous évier cuisine + vérification pression eau.',
        scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        clientAddress: 'HLM Grand-Yoff, Dakar',
        clientLat: new Prisma.Decimal('14.7467'),
        clientLng: new Prisma.Decimal('-17.4582'),
        amount: new Prisma.Decimal('15000'),
        currency: 'XOF',
        commissionRate: new Prisma.Decimal('5.00'),
        commissionAmt: new Prisma.Decimal('750'),
        notes: DEMO_BOOKING_MARKER,
      },
    });
  }

  console.log('');
  console.log('Comptes de démonstration prêts :');
  console.log(`- CLIENT      ${demoAccounts.client.email}`);
  console.log(`- PRESTATAIRE ${demoAccounts.provider.email}`);
  console.log(secret.fromEnv
    ? 'Mot de passe : celui de DEMO_PASSWORD (jamais affiché).'
    : 'Mot de passe aléatoire, non affiché : relancez avec DEMO_PASSWORD pour pouvoir vous connecter.');
  console.log('');
  console.log(`Demande de prestation créée: ${booking.id} (status: ${booking.status})`);
  console.log(`Service associé: ${service.title}`);
}

main()
  .catch((error) => {
    console.error('Erreur seed DEMO:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
