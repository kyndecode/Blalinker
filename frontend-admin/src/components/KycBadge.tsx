import { Check, Clock, FileQuestion, X } from 'lucide-react';

/** État de la pièce d'identité renvoyé par le serveur (A-D2). */
export type KycStatus = 'none' | 'pending' | 'rejected' | 'verified';

const KYC: Record<KycStatus, { label: string; cls: string; Icon: typeof Check }> = {
  verified: { label: 'Vérifiée', cls: 'bg-green-100 dark:bg-green-900/50 text-green-800 dark:text-green-300', Icon: Check },
  pending: { label: 'À traiter', cls: 'bg-amber-50 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300', Icon: Clock },
  rejected: { label: 'Refusée', cls: 'bg-red-100 dark:bg-red-900/50 text-red-800 dark:text-red-300', Icon: X },
  none: { label: 'Aucune pièce', cls: 'bg-gray-100 dark:bg-white/10 text-gray-700 dark:text-gray-300', Icon: FileQuestion },
};

/** Filtre « Pièce d'identité » (paramètre `kyc` de GET /admin/providers). */
export const KYC_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Toutes' },
  { value: 'pending', label: 'À traiter' },
  { value: 'rejected', label: 'Refusées' },
  { value: 'verified', label: 'Vérifiées' },
  { value: 'none', label: 'Aucune pièce' },
];

/** Badge lisible sans la couleur : icône + texte. État inconnu (ancienne API) : « Non vérifiée ». */
export default function KycBadge({ status }: { status: KycStatus | undefined }) {
  if (!status || !(status in KYC)) {
    return <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 dark:bg-white/10 px-2 py-0.5 text-xs text-gray-700 dark:text-gray-300">Non vérifiée</span>;
  }
  const { label, cls, Icon } = KYC[status];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>
      <Icon className="h-3 w-3" aria-hidden="true" />{label}
    </span>
  );
}
