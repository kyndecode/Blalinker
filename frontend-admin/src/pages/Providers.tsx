import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import AccessDenied, { isForbidden } from '../components/AccessDenied';
import { useMyPermissions } from '../components/AdminLayout';
import KycBadge, { KYC_FILTER_OPTIONS, type KycStatus } from '../components/KycBadge';
import Pagination from '../components/ui/Pagination';
import { FilterBar, SearchInput, SelectFilter } from '../components/ui/Filters';
import api from '../services/api';
import { getApiErrorMessage } from '../utils/apiError';

interface ProviderRow {
  id: string; email: string | null; phone: string | null; status: string; createdAt: string; lastLoginAt: string | null;
  profile: {
    firstName: string; lastName: string; city: string | null; idVerified: boolean;
    /** État de la pièce (contrat serveur A-D2) ; absent d'une ancienne API : déduit de idVerified. */
    kycStatus?: KycStatus; idRejectedAt?: string | null; idRejectionReason?: string | null;
  } | null;
  providerProfile: { isAvailable: boolean; ratingAverage: string | number; ratingCount: number; completedJobs: number } | null;
}

const STATUS: Record<string, string> = { active: 'Actif', pending: 'En attente', suspended: 'Suspendu', banned: 'Banni' };

const fullName = (p: ProviderRow) => (p.profile ? `${p.profile.firstName} ${p.profile.lastName}`.trim() : '') || '-';

export default function Providers() {
  const [params] = useSearchParams();
  const [page, setPage] = useState(1);
  // « ?kyc=pending » : file des pièces à traiter (lien direct pour l'équipe KYC).
  const initialKyc = KYC_FILTER_OPTIONS.some((o) => o.value && o.value === params.get('kyc')) ? params.get('kyc') as string : '';
  const [filters, setFilters] = useState({ search: '', status: '', kyc: initialKyc, sort: 'createdAt:desc' });
  const canOpenUser = useMyPermissions().can('users.read');
  const set = (k: keyof typeof filters) => (v: string) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };

  const { data, isLoading, error } = useQuery<{ data: ProviderRow[]; meta: { total: number; totalPages: number } }>({
    queryKey: ['admin-providers', page, filters],
    queryFn: () => api.get('/admin/providers', { params: { page, limit: 20, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) } }).then((r) => r.data),
  });

  if (isForbidden(error)) return <AccessDenied permission="Voir prestataires" />;
  const rows = data?.data ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Prestataires</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">Vérification d’identité et changements de statut : « Ouvrir la fiche » du prestataire.</p>
      </div>
      <FilterBar>
        <SearchInput value={filters.search} onChange={set('search')} placeholder="Nom, e-mail, téléphone…" />
        <SelectFilter label="Statut" value={filters.status} onChange={set('status')} options={[{ value: '', label: 'Tous' }, ...Object.entries(STATUS).map(([value, label]) => ({ value, label }))]} />
        <SelectFilter label="Pièce d’identité" value={filters.kyc} onChange={set('kyc')} options={KYC_FILTER_OPTIONS} />
        <SelectFilter label="Tri" value={filters.sort} onChange={set('sort')} options={[{ value: 'createdAt:desc', label: 'Inscription récente' }, { value: 'lastLoginAt:desc', label: 'Connexion récente' }]} />
      </FilterBar>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{getApiErrorMessage(error)}</p>}
      <div role="region" aria-label="Tableau : Prestataires" tabIndex={0} className="relative overflow-x-auto rounded-xl border border-gray-100 dark:border-white/10 bg-white dark:bg-[#1a2744] shadow-sm dark:shadow-none focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr className="border-b border-gray-200 dark:border-white/10 text-gray-500 dark:text-gray-400">
            <th scope="col" className="px-4 py-3 text-left font-medium">Nom</th>
            <th scope="col" className="px-4 py-3 text-left font-medium">Contact</th>
            <th scope="col" className="px-4 py-3 text-left font-medium">Ville</th>
            <th scope="col" className="px-4 py-3 text-left font-medium">Note</th>
            <th scope="col" className="px-4 py-3 text-left font-medium">Missions</th>
            <th scope="col" className="px-4 py-3 text-left font-medium">Identité</th>
            <th scope="col" className="px-4 py-3 text-left font-medium">Statut</th>
            {canOpenUser && <th scope="col" className="px-4 py-3 text-left font-medium"><span className="sr-only">Actions</span></th>}
          </tr></thead>
          <tbody>
            {isLoading && <tr><td colSpan={8} className="px-4 py-6 text-center text-gray-500 dark:text-gray-400">Chargement…</td></tr>}
            {!isLoading && rows.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">Aucun prestataire ne correspond.</td></tr>}
            {rows.map((p) => (
              <tr key={p.id} className="border-b border-gray-100 dark:border-white/5 hover:bg-gray-50 dark:hover:bg-white/5">
                <td className="px-4 py-3 text-gray-900 dark:text-white">{fullName(p)}</td>
                <td className="px-4 py-3 text-gray-700 dark:text-gray-300">{p.email ?? p.phone ?? '-'}</td>
                <td className="px-4 py-3 text-gray-700 dark:text-gray-300">{p.profile?.city ?? '-'}</td>
                <td className="px-4 py-3 text-gray-700 dark:text-gray-300">{p.providerProfile && p.providerProfile.ratingCount > 0 ? `${Number(p.providerProfile.ratingAverage).toFixed(1)} (${p.providerProfile.ratingCount})` : '-'}</td>
                <td className="px-4 py-3 text-gray-700 dark:text-gray-300">{p.providerProfile?.completedJobs ?? 0}</td>
                <td className="px-4 py-3">
                  <KycBadge status={p.profile?.kycStatus ?? (p.profile?.idVerified ? 'verified' : undefined)} />
                  {p.profile?.kycStatus === 'rejected' && p.profile.idRejectionReason && (
                    <p className="mt-1 max-w-[16rem] text-xs text-gray-500 dark:text-gray-400">Motif : {p.profile.idRejectionReason}</p>
                  )}
                </td>
                <td className="px-4 py-3 text-gray-700 dark:text-gray-300">{STATUS[p.status] ?? p.status}</td>
                {canOpenUser && (
                  <td className="px-4 py-3 text-right">
                    <Link to={`/users?open=${p.id}`} aria-label={`Ouvrir la fiche de ${fullName(p)}`}
                      className="inline-flex whitespace-nowrap rounded-lg border border-gray-200 dark:border-white/15 px-3 py-1 text-xs text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500">
                      Ouvrir la fiche
                    </Link>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data?.meta && <Pagination page={page} totalPages={data.meta.totalPages} total={data.meta.total} noun={{ one: 'prestataire', other: 'prestataires' }} onChange={setPage} />}
    </div>
  );
}
