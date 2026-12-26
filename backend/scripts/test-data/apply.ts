/**
 * Écriture du plan dans la transaction appelante (upsert par identifiant déterministe).
 * Aucune ligne non marquée n'est créée ni modifiée ; jamais de compte `super_admin`.
 */
import type { Prisma } from '@prisma/client';
import { REUSED_QA_ACCOUNT, isMarkedEmail, isMarkedText } from './marker';
import { PLAN_TABLES, type PlanTable, type SeedPlan } from './plan';

type Db = Prisma.TransactionClient;

/** Contrôles du plan avant toute écriture (lève une erreur au premier écart). */
export function assertPlanIsSafe(plan: SeedPlan): void {
  const ids = new Set<string>();
  for (const u of plan.users) {
    if (!isMarkedEmail(u.email)) throw new Error(`Compte non marqué dans le plan : refusé (${u.email}).`);
    if (u.email === REUSED_QA_ACCOUNT) throw new Error('Le compte QA existant ne doit jamais être créé ni modifié par le seed.');
    if ((u.role as string) === 'super_admin') throw new Error('Création d\'un super-administrateur interdite.');
    if (ids.has(u.id)) throw new Error(`Identifiant de compte en double dans le plan : ${u.id}`);
    ids.add(u.id);
  }
  for (const c of plan.categories) {
    if (!isMarkedText(c.name) && !isMarkedText(c.description)) throw new Error(`Catégorie non marquée dans le plan : ${c.slug}`);
  }
}

/**
 * Vérifie qu'aucun compte marqué existant n'a une adresse du plan avec un autre identifiant
 * (compte créé à la main) : sinon l'upsert échouerait ou toucherait un autre compte.
 */
export function assertNoIdentityClash(plan: SeedPlan, existing: ReadonlyMap<string, { id: string; role: string }>): void {
  for (const u of plan.users) {
    const found = existing.get(u.email);
    if (found && found.id !== u.id) {
      throw new Error(`Le compte ${u.email} existe déjà avec un autre identifiant : lancez d'abord le nettoyage (clean-test-data).`);
    }
  }
}

function without<T extends object, K extends keyof T>(row: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...row };
  for (const k of keys) delete copy[k];
  return copy;
}

export async function applyPlan(db: Db, plan: SeedPlan, passwordHashes: ReadonlyMap<string, string>): Promise<Record<PlanTable, number>> {
  assertPlanIsSafe(plan);
  const counts = Object.fromEntries(PLAN_TABLES.map((t) => [t, 0])) as Record<PlanTable, number>;

  for (const row of plan.categories) {
    // Catégorie absente au moment du plan (même transaction) : création simple, jamais de mise à jour.
    await db.category.create({ data: row });
    counts.categories += 1;
  }
  for (const row of plan.users) {
    const passwordHash = passwordHashes.get(row.email);
    if (!passwordHash) throw new Error(`Empreinte de mot de passe manquante (${row.email}).`);
    await db.user.upsert({ where: { id: row.id }, create: { ...row, passwordHash }, update: { ...without(row, 'id'), passwordHash } });
    counts.users += 1;
  }
  for (const row of plan.profiles) {
    await db.profile.upsert({ where: { userId: row.userId }, create: row, update: without(row, 'id', 'userId') });
    counts.profiles += 1;
  }
  for (const row of plan.providerProfiles) {
    await db.providerProfile.upsert({ where: { userId: row.userId }, create: row, update: without(row, 'id', 'userId') });
    counts.providerProfiles += 1;
  }
  for (const row of plan.services) { await db.providerService.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.services += 1; }
  for (const row of plan.bookings) { await db.booking.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.bookings += 1; }
  for (const row of plan.payouts) { await db.payout.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.payouts += 1; }
  for (const row of plan.transactions) { await db.transaction.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.transactions += 1; }
  for (const row of plan.reviews) { await db.review.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.reviews += 1; }
  for (const row of plan.reports) { await db.report.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.reports += 1; }
  for (const row of plan.locations) { await db.location.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.locations += 1; }
  for (const row of plan.notifications) { await db.notification.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.notifications += 1; }
  for (const row of plan.contactRequests) { await db.contactRequest.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.contactRequests += 1; }
  for (const row of plan.auditLogs) { await db.auditLog.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.auditLogs += 1; }
  for (const row of plan.sessions) { await db.userSession.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.sessions += 1; }
  for (const row of plan.contentPages) { await db.contentPage.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.contentPages += 1; }
  for (const row of plan.faqItems) { await db.faqItem.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.faqItems += 1; }
  for (const row of plan.announcements) { await db.announcement.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.announcements += 1; }
  for (const row of plan.countries) { await db.country.upsert({ where: { code: row.code }, create: row, update: without(row, 'code') }); counts.countries += 1; }
  for (const row of plan.siteSettings) { await db.siteSetting.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.siteSettings += 1; }
  for (const row of plan.mediaAssets) { await db.mediaAsset.upsert({ where: { id: row.id }, create: row, update: without(row, 'id') }); counts.mediaAssets += 1; }
  return counts;
}
