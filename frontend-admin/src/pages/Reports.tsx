import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import AccessDenied, { isForbidden } from '../components/AccessDenied';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import Modal from '../components/ui/Modal';
import Pagination from '../components/ui/Pagination';
import { useToast } from '../components/ui/Toast';
import api from '../services/api';
import { getApiErrorMessage } from '../utils/apiError';
import { paymentStatusPhrase } from '../utils/labels';

type ReportStatus = 'pending' | 'reviewed' | 'resolved' | 'dismissed';
interface Person { email?: string | null; phone?: string | null; role?: string; profile?: { firstName?: string; lastName?: string } | null }
interface AdminReport {
  id: string;
  reason: string;
  description: string | null;
  status: ReportStatus;
  /** Motif d'un classement sans suite (contrat serveur A-D8). */
  resolutionNote?: string | null;
  createdAt: string;
  reporter: Person;
  reported: Person;
  booking?: { id: string; status: string; amount?: string | null; currency?: string; transaction?: { status: string } | null } | null;
}

const REASON_LABELS: Record<string, string> = {
  fraud: 'Fraude', inappropriate: 'Comportement inapproprié', fake_profile: 'Faux profil',
  no_show: 'Absence', harassment: 'Harcèlement', other: 'Autre',
};
const STATUS_LABELS: Record<ReportStatus, { label: string; cls: string }> = {
  pending: { label: 'Nouveau', cls: 'bg-red-100 dark:bg-red-900/50 text-red-800 dark:text-red-300' },
  reviewed: { label: 'En examen', cls: 'bg-yellow-100 dark:bg-yellow-900/50 text-yellow-800 dark:text-yellow-300' },
  resolved: { label: 'Résolu', cls: 'bg-green-100 dark:bg-green-900/50 text-green-800 dark:text-green-300' },
  dismissed: { label: 'Classé sans suite', cls: 'bg-gray-100 dark:bg-white/10 text-gray-700 dark:text-gray-300' },
};
const BOOKING_LABELS: Record<string, string> = {
  pending: 'en attente', accepted: 'acceptée', in_progress: 'en cours', completed: 'terminée', validated: 'validée',
  cancelled: 'annulée', rejected: 'refusée', disputed: 'EN LITIGE',
};

const who = (p: Person) => {
  const n = `${p.profile?.firstName ?? ''} ${p.profile?.lastName ?? ''}`.trim();
  return `${n || '-'}${p.email ? ` (${p.email})` : ''}`;
};

function DisputeDialog({ report, onClose }: { report: AdminReport | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  // Aucune décision pré-cochée (E5) : valider libère les fonds, annuler rembourse ; le membre
  // choisit explicitement à chaque litige. La fenêtre est recréée à chaque ouverture (clé du
  // litige dans la page), donc rien n'est conservé d'un litige à l'autre.
  const [outcome, setOutcome] = useState<'validate' | 'cancel' | null>(null);
  const [note, setNote] = useState('');
  // Bouton toujours actif : un envoi incomplet explique quoi faire et place le focus sur le champ.
  const [tried, setTried] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const firstOutcomeRef = useRef<HTMLInputElement>(null);
  const outcomeError = tried && !outcome ? 'Choisissez une décision.' : null;
  const noteError = tried && note.trim().length < 5 ? 'Justifiez la décision (5 caractères minimum).' : null;
  // « Payée » seulement pour un paiement encaissé : le serveur ne libère que ceux-là (A-D14).
  // Paiement en cours : les fonds seront libérés à l'encaissement, jamais annoncés comme libérés.
  const txStatus = report?.booking?.transaction?.status;
  const paid = txStatus === 'completed';
  const inProgress = txStatus === 'processing';
  const resolve = useMutation({
    mutationFn: () => api.post(`/admin/bookings/${report!.booking!.id}/resolve-dispute`, { outcome, note: note.trim() }).then((r) => r.data),
    onSuccess: (res) => {
      const base = res?.message ?? 'Litige traité';
      // État renvoyé par le serveur (null : aucun paiement) ; à défaut, celui affiché sur la carte.
      const payment: string | null | undefined = res?.paymentStatus !== undefined ? res.paymentStatus : txStatus;
      const pendingPayment = payment === 'processing' || payment === 'pending';
      // Le serveur formule déjà l'état des fonds pour une validation : ne pas le répéter.
      const serverSaysFunds = /fonds|paiement/i.test(base);
      let detail = '';
      if (res?.refundRequired) {
        detail = pendingPayment
          ? ' Paiement en cours : à rembourser depuis « Transactions » dès son encaissement.'
          : ' Réservation payée : effectuez le remboursement depuis « Transactions ».';
      } else if (!serverSaysFunds && res?.fundsReleased === true) detail = ' Paiement encaissé : fonds libérés au prestataire.';
      else if (!serverSaysFunds && outcome === 'validate' && (pendingPayment || inProgress)) {
        detail = ' Paiement en cours : les fonds seront libérés à l’encaissement.';
      }
      toast.success(`${base}.${detail}`.replace(/\.\./g, '.'));
      qc.invalidateQueries({ queryKey: ['admin-reports'] });
      setNote('');
      onClose();
    },
  });
  return (
    <Modal
      open={Boolean(report)}
      onClose={onClose}
      title="Arbitrer le litige"
      description={<>Les deux parties sont prévenues de la décision. {paid
        ? <>Réservation <strong>payée</strong>.</>
        : inProgress ? <>Réservation non payée : <strong>paiement en cours</strong> (pas encore encaissé).</> : 'Réservation non payée.'}</>}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!outcome) { setTried(true); firstOutcomeRef.current?.focus(); return; }
          if (note.trim().length < 5) { setTried(true); noteRef.current?.focus(); return; }
          if (!resolve.isPending) resolve.mutate();
        }}
        className="space-y-3"
        noValidate
      >
        <fieldset className="space-y-2" aria-describedby={outcomeError ? 'dispute-outcome-error' : undefined}>
          <legend className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-200">Décision</legend>
          <label className="flex items-start gap-2 text-sm">
            <input ref={firstOutcomeRef} type="radio" name="outcome" checked={outcome === 'validate'} onChange={() => setOutcome('validate')} aria-invalid={Boolean(outcomeError)} className="mt-1" />
            <span>Mission réalisée : valider{paid ? ' et libérer les fonds au prestataire' : inProgress ? ' (fonds libérés à l’encaissement du paiement)' : ''}</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="outcome" checked={outcome === 'cancel'} onChange={() => setOutcome('cancel')} aria-invalid={Boolean(outcomeError)} className="mt-1" />
            <span>Mission non réalisée : annuler{paid ? ' (remboursement à effectuer ensuite)' : ''}</span>
          </label>
          {outcomeError && <p id="dispute-outcome-error" role="alert" className="text-xs text-red-600 dark:text-red-400">{outcomeError}</p>}
        </fieldset>
        <div>
          <label htmlFor="dispute-note" className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">Justification (journalisée)</label>
          <textarea id="dispute-note" ref={noteRef} aria-invalid={Boolean(noteError)} aria-describedby="dispute-note-help" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#0f1b33] px-3 py-2 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-500" />
          <p id="dispute-note-help" role={noteError ? 'alert' : undefined} className={`mt-1 text-xs ${noteError ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>{noteError ?? '5 caractères minimum.'}</p>
        </div>
        {resolve.isError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{getApiErrorMessage(resolve.error)}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-gray-200 dark:border-white/15 py-2 text-sm">Annuler</button>
          <button type="submit" disabled={resolve.isPending} className="flex-1 rounded-lg bg-green-700 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {resolve.isPending ? 'Traitement…' : 'Confirmer la décision'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Reports() {
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<ReportStatus | ''>('pending');
  const [page, setPage] = useState(1);
  const [dismissing, setDismissing] = useState<AdminReport | null>(null);
  const [arbitrating, setArbitrating] = useState<AdminReport | null>(null);

  const { data, isLoading, error } = useQuery<{ data: AdminReport[]; meta: { total: number; totalPages: number } }>({
    queryKey: ['admin-reports', status, page],
    queryFn: () => api.get('/admin/reports', { params: { page, limit: 20, status: status || undefined } }).then((r) => r.data),
  });

  const update = useMutation({
    // Classement sans suite : motif obligatoire, transmis à l'auteur du signalement (A-D8).
    mutationFn: ({ id, next, reason }: { id: string; next: ReportStatus; reason?: string }) =>
      api.patch(`/admin/reports/${id}`, { status: next, ...(reason ? { reason } : {}) }),
    onSuccess: (_r, vars) => {
      toast.success(`Signalement : ${STATUS_LABELS[vars.next].label.toLowerCase()}`);
      setDismissing(null);
      qc.invalidateQueries({ queryKey: ['admin-reports'] });
    },
    // Erreur d'un classement sans suite : affichée dans sa fenêtre (restée ouverte, saisie conservée).
    onError: (err, vars) => { if (vars.next !== 'dismissed') toast.error(getApiErrorMessage(err)); },
  });

  if (isForbidden(error)) return <AccessDenied permission="Gérer signalements" />;
  const rows = data?.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Signalements et litiges</h1>
        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
          Statut
          <select value={status} onChange={(e) => { setStatus(e.target.value as ReportStatus | ''); setPage(1); }}
            className="rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1a2744] px-3 py-2 text-sm text-gray-900 dark:text-white">
            <option value="pending">Nouveaux</option>
            <option value="reviewed">En examen</option>
            <option value="resolved">Résolus</option>
            <option value="dismissed">Classés sans suite</option>
            <option value="">Tous</option>
          </select>
        </label>
      </div>

      {error && !isForbidden(error) && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{getApiErrorMessage(error)}</p>}

      <div className="space-y-3">
        {isLoading && Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-gray-100 dark:bg-white/5" />)}
        {!isLoading && rows.length === 0 && <p className="rounded-xl border border-dashed border-gray-200 dark:border-white/15 p-8 text-center text-sm text-gray-500 dark:text-gray-400">Aucun signalement dans cette catégorie.</p>}
        {rows.map((r) => {
          const disputed = r.booking?.status === 'disputed';
          const open = r.status === 'pending' || r.status === 'reviewed';
          return (
            <article key={r.id} className={`rounded-xl border bg-white dark:bg-[#1a2744] shadow-sm dark:shadow-none p-4 ${disputed ? 'border-orange-300 dark:border-orange-500/50' : 'border-gray-200 dark:border-white/10'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <p className="text-gray-900 dark:text-white"><span className="text-gray-500 dark:text-gray-400">Signalé :</span> {who(r.reported)}</p>
                  <p className="text-gray-700 dark:text-gray-300"><span className="text-gray-500 dark:text-gray-400">Par :</span> {who(r.reporter)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-orange-100 dark:bg-orange-900/40 px-2 py-0.5 text-xs text-orange-800 dark:text-orange-300">{REASON_LABELS[r.reason] ?? r.reason}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_LABELS[r.status].cls}`}>{STATUS_LABELS[r.status].label}</span>
                </div>
              </div>
              {r.description && <p className="mt-3 whitespace-pre-line text-sm text-gray-700 dark:text-gray-200">{r.description}</p>}
              {r.status === 'dismissed' && r.resolutionNote && (
                <p className="mt-2 whitespace-pre-line text-sm text-gray-700 dark:text-gray-300"><span className="text-gray-500 dark:text-gray-400">Motif : </span>{r.resolutionNote}</p>
              )}
              <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                {new Date(r.createdAt).toLocaleString('fr-FR')}
                {r.booking && <> · Réservation <span className="font-mono">{r.booking.id.slice(0, 8)}</span> {BOOKING_LABELS[r.booking.status] ?? r.booking.status}{r.booking.amount ? ` · ${Number(r.booking.amount).toLocaleString('fr-FR')} ${r.booking.currency ?? 'XOF'}` : ''}{r.booking.transaction ? ` · paiement ${paymentStatusPhrase(r.booking.transaction.status)}` : ''}</>}
              </p>
              {open && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {disputed && (
                    <button onClick={() => setArbitrating(r)} className="rounded-lg bg-orange-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-800">Arbitrer le litige</button>
                  )}
                  {r.status === 'pending' && (
                    <button onClick={() => update.mutate({ id: r.id, next: 'reviewed' })} className="rounded-lg border border-gray-200 dark:border-white/15 px-3 py-1.5 text-xs text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">Prendre en charge</button>
                  )}
                  {!disputed && (
                    <>
                      <button onClick={() => update.mutate({ id: r.id, next: 'resolved' })} className="rounded-lg bg-green-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-800">Marquer résolu</button>
                      <button onClick={() => { update.reset(); setDismissing(r); }} className="rounded-lg border border-gray-200 dark:border-white/15 px-3 py-1.5 text-xs text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/5">Classer sans suite</button>
                    </>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {data?.meta && <Pagination page={page} totalPages={data.meta.totalPages} total={data.meta.total} noun={{ one: 'signalement', other: 'signalements' }} onChange={setPage} />}

      <ConfirmDialog
        open={Boolean(dismissing)}
        title="Classer sans suite"
        message="L'auteur du signalement est informé que son signalement est classé sans suite, avec le motif."
        confirmLabel="Classer"
        reason={{ label: 'Motif communiqué à l’auteur', required: true, minLength: 5, maxLength: 500, placeholder: 'Ex. : vérification faite, aucun manquement constaté.' }}
        busy={update.isPending}
        error={dismissing && update.isError && update.variables?.next === 'dismissed' ? getApiErrorMessage(update.error) : null}
        onClose={() => setDismissing(null)}
        onConfirm={(reason) => dismissing && update.mutate({ id: dismissing.id, next: 'dismissed', reason })}
      />
      {/* Clé du litige : fenêtre recréée à chaque ouverture, aucune décision conservée (E5). */}
      <DisputeDialog key={arbitrating?.id ?? 'ferme'} report={arbitrating} onClose={() => setArbitrating(null)} />
    </div>
  );
}
