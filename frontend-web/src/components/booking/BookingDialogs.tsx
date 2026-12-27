import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '../common/Modal';

const fieldClass =
  'w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-500';
const labelClass = 'block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1';

interface BaseDialogProps {
  open: boolean;
  onClose: () => void;
  busy?: boolean;
  error?: string | null;
}

function DialogError({ error }: { error?: string | null }) {
  return error ? <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p> : null;
}

function DialogButtons({ onClose, busy, disabled, submitLabel, danger }: { onClose: () => void; busy?: boolean; disabled?: boolean; submitLabel: string; danger?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex gap-3 pt-2">
      <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-gray-300 dark:border-gray-600 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700">
        {t('common.back')}
      </button>
      <button
        type="submit"
        disabled={busy || disabled}
        aria-busy={busy}
        className={`flex-1 rounded-xl py-2.5 text-sm font-semibold text-white disabled:opacity-60 ${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-green-700 hover:bg-green-800'}`}
      >
        {busy ? t('common.sending') : submitLabel}
      </button>
    </div>
  );
}

/**
 * Confirmation simple d'une action (accepter, démarrer, terminer, valider…). `children` : action
 * de repli proposée sous l'erreur (ex. « Refuser la demande » quand la date est passée).
 */
export function ConfirmDialog({
  open, onClose, busy, error, title, message, confirmLabel, danger, onConfirm, children,
}: BaseDialogProps & { title: string; message: string; confirmLabel: string; danger?: boolean; onConfirm: () => void; children?: ReactNode }) {
  return (
    <Modal open={open} onClose={onClose} title={title} description={message}>
      <form onSubmit={(e) => { e.preventDefault(); onConfirm(); }} className="space-y-3">
        <DialogError error={error} />
        {children}
        <DialogButtons onClose={onClose} busy={busy} submitLabel={confirmLabel} danger={danger} />
      </form>
    </Modal>
  );
}

/** Fenêtre d'une action motivée : motif facultatif (500 caractères), transmis à l'autre partie. */
function ReasonDialog({ open, onClose, busy, error, onSubmit, id, title, description, label, submitLabel }: BaseDialogProps & {
  onSubmit: (reason: string) => void; id: string; title: string; description: string; label: string; submitLabel: string;
}) {
  const [reason, setReason] = useState('');
  return (
    <Modal open={open} onClose={onClose} title={title} description={description}>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit(reason.trim()); }} className="space-y-3">
        <div>
          <label htmlFor={id} className={labelClass}>{label}</label>
          <textarea id={id} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby={`${id}-count`} className={fieldClass} />
          <p id={`${id}-count`} className="mt-1 text-xs text-gray-500 dark:text-gray-400">{reason.length}/500</p>
        </div>
        <DialogError error={error} />
        <DialogButtons onClose={onClose} busy={busy} submitLabel={submitLabel} danger />
      </form>
    </Modal>
  );
}

/** Annulation avec motif facultatif (transmis à l'autre partie). */
export function CancelDialog(props: BaseDialogProps & { onSubmit: (reason: string) => void }) {
  const { t } = useTranslation();
  return (
    <ReasonDialog {...props} id="cancel-reason" title={t('booking_dialogs.cancel_title')} description={t('booking_dialogs.cancel_description')}
      label={t('booking_dialogs.cancel_reason')} submitLabel={t('booking_dialogs.cancel_title')} />
  );
}

/** Refus d'une demande par le prestataire, avec motif facultatif transmis au client (P-D13). */
export function RejectDialog(props: BaseDialogProps & { onSubmit: (reason: string) => void }) {
  const { t } = useTranslation();
  return (
    <ReasonDialog {...props} id="reject-reason" title={t('booking_detail.reject_title')} description={t('booking_detail.reject_message')}
      label={t('booking_dialogs.reject_reason')} submitLabel={t('booking_detail.reject')} />
  );
}

/**
 * Motifs de litige : codes enregistrés par le serveur (inchangés) et libellés traduits qui leur
 * correspondent (I18N-06 : trois libellés étaient décalés d'un code). « other » par défaut.
 */
export const DISPUTE_REASONS = ['no_show', 'fraud', 'harassment', 'inappropriate', 'other'] as const;

/** Le client signale un problème : la mission passe en litige, l'équipe tranche. */
export function DisputeDialog({ open, onClose, busy, error, onSubmit }: BaseDialogProps & { onSubmit: (v: { reason: string; description: string }) => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('other');
  const [description, setDescription] = useState('');
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const [tried, setTried] = useState(false);
  const length = description.trim().length;
  // Bouton toujours actif : un envoi incomplet explique quoi faire et place le focus sur le champ.
  const descriptionError = (tried || length > 0) && length < 10
    ? (length === 0 ? t('booking_dialogs.dispute_required') : t('booking_dialogs.dispute_remaining', { count: 10 - length }))
    : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (length < 10) { setTried(true); descriptionRef.current?.focus(); return; }
    onSubmit({ reason, description: description.trim() });
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('booking_detail.report_problem')}
      description={t('booking_dialogs.dispute_description')}
    >
      <form onSubmit={submit} className="space-y-3" noValidate>
        <div>
          <label htmlFor="dispute-reason" className={labelClass}>{t('booking_dialogs.dispute_reason')}</label>
          <select id="dispute-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={fieldClass}>
            {DISPUTE_REASONS.map((code) => <option key={code} value={code}>{t(`booking_dialogs.dispute_reasons.${code}`)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="dispute-description" className={labelClass}>{t('booking_dialogs.dispute_what')}</label>
          <textarea
            id="dispute-description"
            rows={4}
            maxLength={1000}
            ref={descriptionRef}
            required
            aria-invalid={Boolean(descriptionError)}
            aria-describedby="dispute-help"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={fieldClass}
          />
          <p id="dispute-help" role={descriptionError ? 'alert' : undefined} className={`mt-1 text-xs ${descriptionError ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>
            {descriptionError ?? t('booking_dialogs.dispute_help')}
          </p>
        </div>
        <DialogError error={error} />
        <DialogButtons onClose={onClose} busy={busy} submitLabel={t('booking_dialogs.dispute_submit')} danger />
      </form>
    </Modal>
  );
}

/** Note de 1 à 5 et commentaire facultatif ; publié après modération. */
export function ReviewDialog({ open, onClose, busy, error, onSubmit }: BaseDialogProps & { onSubmit: (v: { rating: number; comment: string }) => void }) {
  const { t } = useTranslation();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [tried, setTried] = useState(false);
  const firstStarRef = useRef<HTMLButtonElement>(null);
  const ratingError = tried && rating === 0 ? t('booking_dialogs.rating_required') : null;
  return (
    <Modal open={open} onClose={onClose} title={t('booking_detail.rate_service')} description={t('booking_dialogs.review_description')}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (rating === 0) { setTried(true); firstStarRef.current?.focus(); return; }
          onSubmit({ rating, comment: comment.trim() });
        }}
        className="space-y-3"
      >
        <fieldset>
          <legend className={labelClass}>{t('booking_dialogs.your_rating')}</legend>
          <div className="flex gap-1" role="radiogroup" aria-label={t('booking_dialogs.rating_out_of_5')} aria-invalid={Boolean(ratingError)} aria-describedby={ratingError ? 'review-rating-error' : undefined}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                ref={n === 1 ? firstStarRef : undefined}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={t('common.out_of_5', { rating: n })}
                onClick={() => setRating(n)}
                className={`text-3xl leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 rounded ${n <= rating ? 'text-yellow-400' : 'text-gray-300 dark:text-gray-600'}`}
              >
                ★
              </button>
            ))}
          </div>
          {ratingError && <p id="review-rating-error" role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{ratingError}</p>}
        </fieldset>
        <div>
          <label htmlFor="review-comment" className={labelClass}>{t('booking_dialogs.comment')}</label>
          <textarea id="review-comment" rows={4} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} className={fieldClass} />
          <p className="mt-1 text-xs text-gray-500">{comment.length}/1000</p>
        </div>
        <DialogError error={error} />
        <DialogButtons onClose={onClose} busy={busy} submitLabel={t('booking_dialogs.review_submit')} />
      </form>
    </Modal>
  );
}
