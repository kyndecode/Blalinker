import { useEffect, useMemo, useRef, useState } from 'react';
import AccessDenied, { isForbidden } from '../components/AccessDenied';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search, Send, Archive } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../components/ui/Toast';
import { getApiErrorMessage } from '../utils/apiError';

type ContactStatus = 'new' | 'read' | 'answered' | 'done' | 'closed';

interface ContactRequestItem {
  id: string;
  userId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  countryCode: string;
  subject: string;
  subjectLabel?: string;
  message: string;
  status: ContactStatus;
  statusLabel?: string;
  adminResponse: string | null;
  handledBy: string | null;
  handledAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

const STATUS_OPTIONS: Array<{ value: ContactStatus; label: string }> = [
  { value: 'new', label: 'Nouveau' },
  { value: 'read', label: 'Lu' },
  { value: 'answered', label: 'Répondu' },
  { value: 'done', label: 'Terminé' },
  { value: 'closed', label: 'Clôturé' },
];

/** Libellé affiché : celui de l'écran (accentué), le libellé du serveur ne sert qu'en repli. */
function statusLabel(row: Pick<ContactRequestItem, 'status' | 'statusLabel'>): string {
  return STATUS_OPTIONS.find((item) => item.value === row.status)?.label ?? row.statusLabel ?? row.status;
}

const STATUS_STYLES: Record<ContactStatus, string> = {
  new: 'bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-300',
  read: 'bg-amber-50 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300',
  answered: 'bg-emerald-50 dark:bg-emerald-900/50 text-emerald-900 dark:text-emerald-300',
  done: 'bg-purple-50 dark:bg-purple-900/50 text-purple-800 dark:text-purple-300',
  closed: 'bg-gray-100 dark:bg-white/10 text-gray-700 dark:text-gray-300',
};

function formatDate(value: string | null): string {
  if (!value) return '-';
  return new Date(value).toLocaleString('fr-FR');
}

export default function Contacts() {
  const qc = useQueryClient();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState<ContactStatus>('read');
  const [adminResponse, setAdminResponse] = useState('');
  // Après le choix d'une demande (souris ou clavier), le focus va sur son détail.
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusDetailRef = useRef(false);
  // Échec de l'envoi : message affiché sous le bouton jusqu'au prochain essai ou au changement de demande.
  const [submitError, setSubmitError] = useState<string | null>(null);

  const query = useQuery<PaginatedResponse<ContactRequestItem>>({
    queryKey: ['admin-contacts', page, search, status],
    queryFn: () =>
      api.get('/admin/contacts', {
        params: {
          page,
          limit: 20,
          search: search || undefined,
          status: status || undefined,
        },
      }).then((res) => res.data),
  });

  const selectedContact = useMemo(
    () => query.data?.data.find((row) => row.id === selectedId) ?? null,
    [query.data, selectedId]
  );

  const updateStatus = useMutation({
    mutationFn: (payload: { id: string; status: ContactStatus; adminResponse: string }) =>
      api.patch(`/admin/contacts/${payload.id}/status`, {
        status: payload.status,
        adminResponse: payload.adminResponse,
      }),
    onMutate: () => setSubmitError(null),
    onSuccess: async (_res, payload) => {
      // Succès annoncé seulement après la confirmation du serveur.
      const label = STATUS_OPTIONS.find((item) => item.value === payload.status)?.label ?? payload.status;
      toast.success(`Demande mise à jour (statut : ${label}).${payload.adminResponse ? ' Réponse enregistrée.' : ''}`);
      setNextStatus(payload.status);
      await qc.invalidateQueries({ queryKey: ['admin-contacts'] });
    },
    onError: (error) => setSubmitError(getApiErrorMessage(error, 'La mise à jour a échoué. Réessayez.')),
  });

  useEffect(() => {
    if (focusDetailRef.current && selectedContact) {
      focusDetailRef.current = false;
      detailHeadingRef.current?.focus();
    }
  }, [selectedContact]);

  const handleSelect = (row: ContactRequestItem) => {
    focusDetailRef.current = true;
    setSubmitError(null);
    setSelectedId(row.id);
    setNextStatus(row.status === 'new' ? 'read' : row.status);
    setAdminResponse(row.adminResponse ?? '');
  };

  const handleSubmitStatus = () => {
    if (!selectedContact || updateStatus.isPending) return;
    updateStatus.mutate({
      id: selectedContact.id,
      status: nextStatus,
      adminResponse: adminResponse.trim(),
    });
  };

  if (isForbidden(query.error)) return <AccessDenied permission="Gérer contacts" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Messages de contact</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Suivi des demandes : statut, réponse de l'équipe et archivage.
          </p>
        </div>
        <div className="text-xs text-gray-500 dark:text-gray-400">
          {query.data?.meta.total ?? 0} demande(s)
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1.6fr_1fr] gap-4">
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400" />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                aria-label="Rechercher une demande"
                placeholder="Rechercher nom, e-mail, téléphone, sujet…"
                className="w-full bg-white dark:bg-[#1a2744] border border-gray-200 dark:border-white/10 rounded-lg pl-9 pr-3 py-2 text-sm text-gray-900 dark:text-white
                           focus:outline-none focus:ring-2 focus:ring-green-500"
              />
            </div>
            <select
              aria-label="Filtrer par statut"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
              className="bg-white dark:bg-[#1a2744] border border-gray-200 dark:border-white/10 rounded-lg px-3 py-2 text-sm text-gray-900 dark:text-white
                         focus:outline-none focus:ring-2 focus:ring-green-500"
            >
              <option value="">Tous les statuts</option>
              {STATUS_OPTIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div role="region" aria-label="Tableau : Messages de contact" tabIndex={0} className="relative bg-white dark:bg-[#1a2744] shadow-sm dark:shadow-none border border-gray-100 dark:border-white/10 rounded-xl overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-white/10">
                  <th className="text-left font-medium px-4 py-3">Contact</th>
                  <th className="text-left font-medium px-4 py-3">Sujet</th>
                  <th className="text-left font-medium px-4 py-3">Statut</th>
                  <th className="text-left font-medium px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody>
                {query.isLoading && Array.from({ length: 8 }).map((_, index) => (
                  <tr key={index} className="border-b border-gray-100 dark:border-white/10">
                    <td colSpan={4} className="px-4 py-3">
                      <div className="h-4 w-2/3 bg-gray-200 dark:bg-white/10 rounded animate-pulse" />
                    </td>
                  </tr>
                ))}

                {!query.isLoading && query.data?.data.map((row) => (
                  <tr
                    key={row.id}
                    /* Ligne choisie survolée en sombre : même teinte qu'avant le thème (règle tbody tr:hover). */
                    className={`border-b border-gray-100 dark:border-white/10 cursor-pointer transition-colors ${
                      selectedId === row.id ? 'bg-green-50 dark:bg-white/10 dark:hover:bg-gray-800/40' : 'hover:bg-gray-50 dark:hover:bg-white/5'
                    }`}
                    onClick={() => handleSelect(row)}
                  >
                    <td className="px-4 py-3">
                      {/* Bouton : la demande s'ouvre aussi au clavier (Tab puis Entrée ou Espace). */}
                      <button
                        type="button"
                        aria-current={selectedId === row.id ? 'true' : undefined}
                        onClick={(event) => {
                          event.stopPropagation();
                          handleSelect(row);
                        }}
                        className="block w-full text-left rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500"
                      >
                        <span className="block text-gray-900 dark:text-white font-medium">{row.firstName} {row.lastName}</span>
                        <span className="block text-gray-500 dark:text-gray-400 text-xs mt-0.5">{row.email}</span>
                      </button>
                    </td>
                    <td className="px-4 py-3 text-gray-700 dark:text-gray-300">{row.subjectLabel ?? row.subject}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLES[row.status]}`}>
                        {statusLabel(row)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-500 dark:text-gray-400">{formatDate(row.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {query.data?.meta && (
            <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
              <span>
                Page {query.data.meta.page} / {query.data.meta.totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                  disabled={page <= 1}
                  aria-label="Page précédente"
                  className="p-1 rounded hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setPage((prev) => prev + 1)}
                  disabled={page >= query.data.meta.totalPages}
                  aria-label="Page suivante"
                  className="p-1 rounded hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-[#1a2744] shadow-sm dark:shadow-none border border-gray-100 dark:border-white/10 rounded-xl p-4">
          {!selectedContact ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <div className="w-11 h-11 rounded-full bg-gray-100 dark:bg-white/10 flex items-center justify-center mb-3">
                <Archive className="w-5 h-5 text-gray-500 dark:text-gray-400" />
              </div>
              <p className="text-gray-700 dark:text-gray-300 font-medium">Sélectionnez une demande</p>
              <p className="text-gray-500 dark:text-gray-400 text-xs mt-1">
                Le détail s'affiche ici pour traiter la demande et prévenir le client.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <p className="text-xs text-gray-500 dark:text-gray-400">Demande #{selectedContact.id.slice(0, 8)}</p>
                <h2 ref={detailHeadingRef} tabIndex={-1} className="text-lg font-semibold text-gray-900 dark:text-white mt-1 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500">
                  {selectedContact.subjectLabel ?? selectedContact.subject}
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  {selectedContact.firstName} {selectedContact.lastName} - {selectedContact.email}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Téléphone : {selectedContact.phone} ({selectedContact.countryCode})
                </p>
              </div>

              <div className="bg-gray-50 dark:bg-white/5 border border-gray-200 dark:border-white/10 rounded-lg p-3">
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Message client</p>
                <p className="text-sm text-gray-700 dark:text-gray-200 whitespace-pre-line">{selectedContact.message}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-gray-500 dark:text-gray-400">Créée le</p>
                  <p className="text-gray-700 dark:text-gray-200 mt-0.5">{formatDate(selectedContact.createdAt)}</p>
                </div>
                <div>
                  <p className="text-gray-500 dark:text-gray-400">Dernier traitement</p>
                  <p className="text-gray-700 dark:text-gray-200 mt-0.5">{formatDate(selectedContact.handledAt)}</p>
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="contact-next-status" className="text-xs text-gray-500 dark:text-gray-400">Changer le statut</label>
                <select
                  id="contact-next-status"
                  value={nextStatus}
                  onChange={(event) => setNextStatus(event.target.value as ContactStatus)}
                  className="w-full bg-gray-50 dark:bg-[#0f1829] border border-gray-200 dark:border-white/10 rounded-lg px-3 py-2 text-sm text-gray-900 dark:text-white
                             focus:outline-none focus:ring-2 focus:ring-green-500"
                >
                  {STATUS_OPTIONS.filter((item) => item.value !== 'new').map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label htmlFor="contact-admin-response" className="text-xs text-gray-500 dark:text-gray-400">Réponse de l'équipe (optionnelle)</label>
                <textarea
                  id="contact-admin-response"
                  value={adminResponse}
                  onChange={(event) => setAdminResponse(event.target.value.slice(0, 3000))}
                  rows={6}
                  maxLength={3000}
                  className="w-full bg-gray-50 dark:bg-[#0f1829] border border-gray-200 dark:border-white/10 rounded-lg px-3 py-2 text-sm text-gray-900 dark:text-white resize-none
                             focus:outline-none focus:ring-2 focus:ring-green-500"
                  placeholder="Message envoyé au client (e-mail et notification)…"
                />
                <p className="text-[11px] text-gray-500 dark:text-gray-400 text-right">{adminResponse.length}/3000</p>
              </div>

              <button
                onClick={handleSubmitStatus}
                disabled={updateStatus.isPending}
                className="w-full inline-flex items-center justify-center gap-2 bg-green-700 hover:bg-green-800
                           disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold
                           rounded-lg py-2.5 transition-colors"
              >
                <Send className="w-4 h-4" />
                {updateStatus.isPending ? 'Mise à jour…' : 'Mettre à jour et notifier'}
              </button>

              {submitError && (
                <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                  {submitError}
                </p>
              )}

              {nextStatus === 'closed' && (
                <div className="bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-700/40 rounded-lg p-3">
                  <p className="text-xs text-amber-900 dark:text-amber-200">
                    Cette demande sera archivée (statut « Clôturé »). Le client en sera informé.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
