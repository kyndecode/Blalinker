/**
 * Jeu de données de TEST public (comptes, catalogue, services, réservations à chaque statut,
 * paiements, avis, litiges, notifications, contacts, historique, contenus) pour le banc
 * d'essai LOCAL : alimente le site local et chaque vue de l'administration locale.
 *
 * JAMAIS en production. Simulation par défaut. Écriture seulement avec :
 *   npx tsx scripts/seed-public-test-data.ts --apply --confirm=<hôte>/<base>
 * (depuis backend/, DATABASE_URL = base LOCALE ; hôte localhost ou 127.0.0.1 uniquement).
 *
 * Garde-fous : voir scripts/test-data/guard.ts ; une seule transaction (lecture répétable) ;
 * instantané avant/après des comptes d'administration non marqués et de TOUTES les lignes non
 * marquées : au moindre écart, annulation complète. Mots de passe aléatoires jamais affichés,
 * écrits seulement dans .claude/banc-local/localenv/qa-comptes.json (hors Git).
 * Nettoyage : scripts/clean-test-data.ts.
 */
import path from 'node:path';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import { GuardError, parseArgs, runGuards } from './test-data/guard';
import { CATALOGUE_SLUGS } from './test-data/catalogue';
import { QA_SLUG_PREFIX } from './test-data/marker';
import { PLAN_TABLES, buildPlan, localMidnight, planCounts } from './test-data/plan';
import { applyPlan, assertNoIdentityClash, assertPlanIsSafe } from './test-data/apply';
import { assertSafeAccountsPath, defaultAccountsFile, readPasswords, resolvePasswords, writeAccountsFile } from './test-data/accounts-file';
import { diffFingerprints, fingerprints, globalDigest, readSeedContext, snapshotAdmins, snapshotReusedAccount } from './test-data/sql';

const FLAGS = ['--allow-populated'] as const;
/** Au-delà, la base ressemble à une vraie base (copie de production ?) : refus sauf --allow-populated. */
export const POPULATED_LIMIT = 50;
const BCRYPT_COST = 10;
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const USAGE = `Usage (depuis backend/, DATABASE_URL = base LOCALE) :
  npx tsx scripts/seed-public-test-data.ts                                   simulation (rien n'est écrit)
  npx tsx scripts/seed-public-test-data.ts --apply --confirm=<hôte>/<base>   écriture (ex. --confirm=127.0.0.1/bla_local)
Options : --allow-populated (base de plus de ${POPULATED_LIMIT} comptes non marqués)`;

class IntegrityError extends Error {}

function line(label: string, value: string | number): string {
  return `  ${label.padEnd(22, '.')} ${value}`;
}

async function main(argv: string[], env: NodeJS.ProcessEnv): Promise<number> {
  let guard;
  try {
    if (parseArgs(argv, FLAGS).help) { console.log(USAGE); return 0; }
    guard = runGuards(argv, env, FLAGS);
  } catch (err) {
    if (err instanceof GuardError) { console.error(`REFUS : ${err.message}`); return 2; }
    throw err;
  }
  const apply = guard.mode === 'apply';
  const accountsFile = defaultAccountsFile(REPO_ROOT);
  if (apply) {
    assertSafeAccountsPath(accountsFile);
    if (!fs.existsSync(path.dirname(accountsFile))) {
      console.error(`REFUS : dossier du banc local introuvable (${path.relative(REPO_ROOT, path.dirname(accountsFile))}).`);
      return 2;
    }
  }
  const anchor = localMidnight(new Date());
  console.log(`Jeu de données de test : ${apply ? 'ÉCRITURE' : 'SIMULATION (rien n\'est écrit)'} sur ${guard.target.label}`);

  const { PrismaClient, Prisma } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url: guard.databaseUrl } } });
  try {
    await prisma.$transaction(async (tx) => {
      if (!apply) await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const slugs = [...CATALOGUE_SLUGS, `${QA_SLUG_PREFIX}categorie-inactive`, `${QA_SLUG_PREFIX}categorie-vide`];
      const ctx = await readSeedContext(tx, slugs);
      if (ctx.unmarkedUsers > POPULATED_LIMIT && !guard.args.flags.has('--allow-populated')) {
        throw new GuardError(`${ctx.unmarkedUsers} comptes non marqués : cette base ressemble à une vraie base. Refusé (option --allow-populated pour un banc local volumineux).`);
      }
      const plan = buildPlan({ anchor, reusedClientId: ctx.reusedClientId, existingCategoryIds: ctx.existingCategoryIds });
      assertPlanIsSafe(plan);
      assertNoIdentityClash(plan, ctx.markedUsers);

      const markedBefore = await fingerprints(tx, 'marked');
      const counts = planCounts(plan);
      console.log(`Ancre des dates : ${anchor.toISOString()} (minuit local)`);
      console.log(`Compte QA existant réutilisé : ${ctx.reusedClientId ? 'oui' : 'non (absent : ses lignes ne sont pas planifiées)'}`);
      console.log(`Comptes non marqués en base : ${ctx.unmarkedUsers}`);
      console.log('Lignes planifiées (upsert ; catégories : seulement celles absentes) :');
      for (const t of PLAN_TABLES) console.log(line(t, counts[t]));
      console.log('Lignes marquées déjà présentes (avant) :');
      for (const [t, fp] of Object.entries(markedBefore)) if (fp.count) console.log(line(t, fp.count));
      if (!apply) {
        console.log('Simulation terminée : aucune écriture. Pour écrire : --apply --confirm=' + guard.target.label);
        return;
      }

      // Mots de passe : réutilisés depuis le fichier local, sinon générés ; empreinte inchangée si déjà valide.
      const passwords = resolvePasswords(plan.accounts, readPasswords(accountsFile));
      const hashes = new Map<string, string>();
      for (const a of plan.accounts) {
        const password = passwords.get(a.email) as string;
        const current = ctx.markedUsers.get(a.email);
        hashes.set(a.email, current && await bcrypt.compare(password, current.passwordHash) ? current.passwordHash : await bcrypt.hash(password, BCRYPT_COST));
      }

      const adminsBefore = JSON.stringify(await snapshotAdmins(tx));
      const reusedBefore = await snapshotReusedAccount(tx);
      const unmarkedBefore = await fingerprints(tx, 'unmarked');

      const written = await applyPlan(tx, plan, hashes);

      const adminsAfter = JSON.stringify(await snapshotAdmins(tx));
      if (adminsAfter !== adminsBefore) throw new IntegrityError('Un compte d\'administration non marqué a changé : annulation complète.');
      if (await snapshotReusedAccount(tx) !== reusedBefore) throw new IntegrityError('Le compte QA existant a changé : annulation complète.');
      const changed = diffFingerprints(unmarkedBefore, await fingerprints(tx, 'unmarked'));
      if (changed.length) throw new IntegrityError(`Lignes non marquées modifiées (${changed.join(', ')}) : annulation complète.`);

      const markedAfter = await fingerprints(tx, 'marked');
      console.log('Écrit (lignes) :');
      for (const t of PLAN_TABLES) console.log(line(t, written[t]));
      console.log('Lignes marquées par table (avant -> après) :');
      for (const [t, fp] of Object.entries(markedAfter)) if (fp.count || markedBefore[t]?.count) console.log(line(t, `${markedBefore[t]?.count ?? 0} -> ${fp.count}`));
      console.log(`Comptes d'administration non marqués : ${JSON.parse(adminsBefore).length}, inchangés.`);
      console.log('Lignes non marquées : inchangées dans toutes les tables.');
      // Condensé des données marquées : identique entre deux exécutions du même jour = idempotence.
      const { createHash } = await import('node:crypto');
      console.log(`Empreinte des données marquées : ${createHash('sha256').update(globalDigest(markedAfter)).digest('hex').slice(0, 16)}`);

      writeAccountsFile(accountsFile, plan.accounts, passwords, guard.target.label, Boolean(ctx.reusedClientId));
      console.log(`Mots de passe (jamais affichés) : ${path.relative(REPO_ROOT, accountsFile)}`);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 600_000, maxWait: 30_000 });
    return 0;
  } catch (err) {
    if (err instanceof GuardError) { console.error(`REFUS : ${err.message}`); return 2; }
    if (err instanceof IntegrityError) { console.error(`ANNULÉ : ${err.message}`); return 3; }
    throw err;
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main(process.argv.slice(2), process.env).then((code) => process.exit(code), (err) => {
    console.error(`ÉCHEC (transaction annulée) : ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}

export { main };
