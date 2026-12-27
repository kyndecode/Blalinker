import { ChevronLeft, ChevronRight } from 'lucide-react';
import { countLabel, type CountNoun } from '../../i18n/count';

interface PaginationProps {
  page: number;
  totalPages: number;
  total?: number;
  /** Nom des éléments comptés, au singulier et au pluriel (« 1 prestataire », « 2 prestataires »). */
  noun?: CountNoun;
  onChange: (page: number) => void;
}

const ITEMS: CountNoun = { one: 'élément', other: 'éléments' };

/** Pagination côté serveur (page courante / total). */
export default function Pagination({ page, totalPages, total, noun = ITEMS, onChange }: PaginationProps) {
  const pages = Math.max(1, totalPages || 1);
  return (
    <nav className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-500 dark:text-gray-400" aria-label="Pagination">
      <span>{total !== undefined ? countLabel(total, noun) : ''}</span>
      <div className="flex items-center gap-2">
        <button onClick={() => onChange(Math.max(1, page - 1))} disabled={page <= 1} aria-label="Page précédente" className="rounded p-1.5 hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-40">
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <span aria-current="page">Page {page} / {pages}</span>
        <button onClick={() => onChange(Math.min(pages, page + 1))} disabled={page >= pages} aria-label="Page suivante" className="rounded p-1.5 hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-40">
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
