/**
 * Nettoyage des données de TEST du banc d'essai LOCAL : supprime SEULEMENT les lignes marquées
 * (adresse `qa.test.%@example.com`, texte `[TEST QA]%`, préfixes `qa-test-`, et les lignes qui
 * en dépendent), dans l'ordre des clés étrangères.
 *
 * JAMAIS en production. Simulation par défaut (comptage avant/après prévu). Suppression avec :
 *   npx tsx scripts/clean-test-data.ts --apply --confirm=<hôte>/<base>
 * Option : --inclure-compte-existant (supprime aussi qa.test.blalinker@example.com, conservé
 * par défaut avec son profil, ses sessions et son journal).
 *
 * Refus complet (aucune suppression) si une ligne marquée est liée à une vraie donnée. Une
 * seule transaction ; empreinte de toutes les lignes non marquées avant/après : au moindre
 * écart, annulation complète.
 */
import { GuardError, parseArgs, runGuards } from './test-data/guard';
import { DELETE_ORDER, analyzeCleanup, applyCleanup, scopePredicate } from './test-data/scope';
import { SqlEngine, diffFingerprints, fingerprints, snapshotAdmins } from './test-data/sql';

const FLAGS = ['--inclure-compte-existant'] as const;

const USAGE = `Usage (depuis backend/, DATABASE_URL = base LOCALE) :
  npx tsx scripts/clean-test-data.ts                                   simulation (rien n'est supprimé)
  npx tsx scripts/clean-test-data.ts --apply --confirm=<hôte>/<base>   suppression (ex. --confirm=127.0.0.1/bla_local)
Option : --inclure-compte-existant (supprime aussi le compte qa.test.blalinker@example.com)`;

class RefusedError extends Error {}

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
  const includeReusedAccount = guard.args.flags.has('--inclure-compte-existant');
  console.log(`Nettoyage des données de test : ${apply ? 'SUPPRESSION' : 'SIMULATION (rien n\'est supprimé)'} sur ${guard.target.label}`);

  const { PrismaClient, Prisma } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url: guard.databaseUrl } } });
  try {
    await prisma.$transaction(async (tx) => {
      if (!apply) await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const engine = new SqlEngine(tx);
      const unmarkedBefore = await fingerprints(tx, 'unmarked');
      const markedBefore = await fingerprints(tx, 'marked');
      const adminsBefore = JSON.stringify(await snapshotAdmins(tx));
      const analysis = await analyzeCleanup(engine, { includeReusedAccount });

      console.log('Lignes marquées (avant) -> à supprimer :');
      for (const t of DELETE_ORDER) {
        const before = analysis.scope[t]?.length ?? 0;
        if (before) console.log(line(t, `${before} -> ${analysis.toDelete[t].length}${analysis.preserved[t] ? ` (conservées : ${analysis.preserved[t]})` : ''}`));
      }
      if (analysis.reusedAccountId) {
        console.log(includeReusedAccount
          ? 'Compte QA existant : SUPPRIMÉ avec ses lignes (option --inclure-compte-existant).'
          : 'Compte QA existant : conservé (compte, profil, sessions, journal) ; ses réservations de test sont supprimées.');
      }
      if (analysis.conflicts.length) {
        console.error('REFUS : des données de test sont liées à de vraies données (aucune suppression) :');
        for (const c of analysis.conflicts) console.error(`  ${c.table}.${c.column}${c.refTable ? ` -> ${c.refTable}` : ''} : ${c.count} ligne(s), ${c.reason}`);
        throw new RefusedError('conflits');
      }
      if (!apply) {
        console.log('Simulation terminée : aucune suppression. Pour supprimer : --apply --confirm=' + guard.target.label);
        return;
      }

      // Notifications de vrais comptes qui mentionnent des données de test : conservées, comptées.
      const deletedBookings = analysis.toDelete.bookings ?? [];
      const deletedReports = analysis.toDelete.reports ?? [];
      const mentions = await tx.$queryRawUnsafe<Array<{ n: number }>>(
        `SELECT count(*)::int AS n FROM notifications n WHERE n.user_id NOT IN (SELECT u.id FROM users u WHERE ${scopePredicate('users', 'u')})
           AND (n.data->>'bookingId' = ANY($1::text[]) OR n.data->>'reportId' = ANY($2::text[]))`, deletedBookings, deletedReports);

      const deleted = await applyCleanup(engine, analysis);

      const changed = diffFingerprints(unmarkedBefore, await fingerprints(tx, 'unmarked'));
      if (changed.length) throw new RefusedError(`lignes non marquées modifiées (${changed.join(', ')}) : annulation complète.`);
      if (JSON.stringify(await snapshotAdmins(tx)) !== adminsBefore) throw new RefusedError('un compte d\'administration non marqué a changé : annulation complète.');

      const markedAfter = await fingerprints(tx, 'marked');
      console.log('Supprimé (lignes) ; lignes marquées avant -> après :');
      for (const t of Object.keys(markedBefore).sort()) {
        if (markedBefore[t].count || deleted[t]) console.log(line(t, `${deleted[t] ?? 0} supprimée(s) ; ${markedBefore[t].count} -> ${markedAfter[t].count}`));
      }
      console.log(`Lignes non marquées : inchangées dans toutes les tables (${Object.keys(unmarkedBefore).length} tables).`);
      console.log(`Notifications de comptes réels mentionnant une donnée de test supprimée (conservées) : ${mentions[0]?.n ?? 0}`);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 600_000, maxWait: 30_000 });
    return 0;
  } catch (err) {
    if (err instanceof GuardError) { console.error(`REFUS : ${err.message}`); return 2; }
    if (err instanceof RefusedError) { if (err.message !== 'conflits') console.error(`ANNULÉ : ${err.message}`); return 3; }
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
