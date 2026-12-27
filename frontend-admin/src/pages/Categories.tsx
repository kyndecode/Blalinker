import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronRight, Eye, Image as ImageIcon, Pencil, Plus, Trash2 } from 'lucide-react';
import AccessDenied, { isForbidden } from '../components/AccessDenied';
import CategoryIcon, { ICON_OPTIONS, iconChoiceOf, isCategoryImage, resolveCategoryIcon } from '../components/CategoryIcon';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import Modal from '../components/ui/Modal';
import { useToast } from '../components/ui/Toast';
import { CheckboxField, SelectField, TextArea, TextField, fieldErrors, useFocusFirstError } from '../components/ui/Field';
import api from '../services/api';
import { getApiErrorMessage } from '../utils/apiError';

interface Category {
  id: string; name: string; slug: string; description: string | null; iconUrl: string | null;
  isActive: boolean; sortOrder: number; parentId: string | null; _count?: { services: number };
}
/** Choix d'icône du formulaire : clé du site, '' (par défaut), image https, ou valeur inconnue conservée. */
type IconChoice = string;
type Draft = {
  name: string; slug: string; description: string; isActive: boolean; sortOrder: number; parentId: string;
  icon: IconChoice; imageUrl: string; customIcon: string;
};
type Editing = { mode: 'edit'; item: Category } | { mode: 'new'; parentId: string | null } | null;

const EMPTY: Draft = { name: '', slug: '', description: '', isActive: true, sortOrder: 0, parentId: '', icon: '', imageUrl: '', customIcon: '' };

/** « Électricité générale » → « electricite-generale » */
export function slugify(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
}

/** « Aucune prestation », « 1 prestation », « 3 prestations ». */
export function servicesLabel(count: number): string {
  if (count <= 0) return 'Aucune prestation';
  return count === 1 ? '1 prestation' : `${count} prestations`;
}

/**
 * Catégorie principale : ses prestations directes ET celles de ses sous-catégories
 * (avant : « 1 prestation » alors que les sous-catégories en comptaient 12).
 */
export function rootServicesLabel(direct: number, inSubcategories: number): string {
  if (inSubcategories <= 0) return servicesLabel(direct);
  if (direct <= 0) return `${servicesLabel(inSubcategories)} dans les sous-catégories`;
  return `${servicesLabel(direct + inSubcategories)} (${direct} ${direct === 1 ? 'directe' : 'directes'}, ${inSubcategories} dans les sous-catégories)`;
}

/** « 1 sous-catégorie », « 3 sous-catégories ». */
export function subcategoriesLabel(count: number): string {
  return count === 1 ? '1 sous-catégorie' : `${count} sous-catégories`;
}

const byPosition = (a: Category, b: Category) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'fr');

// Boutons de 44 px de haut ; marge réduite sur mobile pour garder les trois actions sur une ligne dès 360 px.
const BADGE = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium';
const BTN_PRIMARY = 'inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-green-700 px-3 sm:px-4 text-sm font-semibold text-white hover:bg-green-800';
const BTN_SECONDARY = 'inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-gray-200 dark:border-white/15 px-3 sm:px-4 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5 disabled:opacity-50';
const BTN_DANGER = 'inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-500/40 px-3 sm:px-4 text-sm text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-500/10';

/**
 * Pastille d'icône : la même icône vectorielle que sur le site (jamais le texte brut de la clé),
 * taille fixe, jamais rétrécie ni débordante : aucun chevauchement possible avec le texte voisin.
 */
function Icon({ value, slug }: { value: string | null; slug: string }) {
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100 dark:bg-white/10" aria-hidden="true" data-testid="category-icon">
      <CategoryIcon value={value} slug={slug} className={isCategoryImage(value) ? 'h-10 w-10' : 'h-6 w-6'} />
    </div>
  );
}

/** Statut lisible sans la couleur : texte « Active / Inactive » + pastille. */
function StatusBadge({ active }: { active: boolean }) {
  return active
    ? <span className={`${BADGE} bg-green-100 dark:bg-green-900/50 text-green-800 dark:text-green-300`}><Check className="h-3 w-3" aria-hidden="true" />Active</span>
    : <span className={`${BADGE} bg-gray-100 dark:bg-white/10 text-gray-700 dark:text-gray-300`}>Inactive</span>;
}

function HomeBadge() {
  return <span className={`${BADGE} bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-300`}><Eye className="h-3 w-3" aria-hidden="true" />Visible sur l’accueil</span>;
}

/** Choix visuel de l'icône : boutons radio (clavier et lecteurs d'écran), valeurs = clés du site. */
function IconPicker({ d, setD, slug, imageError }: {
  d: Draft; setD: (fn: (x: Draft) => Draft) => void; slug: string; imageError?: string;
}) {
  const DefaultIcon = resolveCategoryIcon('', slug);
  const options = [
    { key: '', label: 'Par défaut', Icon: DefaultIcon },
    ...ICON_OPTIONS.map((o) => ({ key: o.key, label: o.label, Icon: resolveCategoryIcon(o.key) })),
    { key: 'image', label: 'Image (adresse https)', Icon: ImageIcon },
  ];
  return (
    <fieldset aria-describedby="category-icon-hint">
      <legend className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">Icône</legend>
      <p id="category-icon-hint" className="mb-2 text-xs text-gray-500 dark:text-gray-400">
        La même icône s’affiche sur le site public. « Par défaut » : icône choisie d’après l’adresse, sinon icône générique.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {options.map(({ key, label, Icon: OptionIcon }) => {
          const checked = d.icon === key;
          return (
            <label key={key || 'default'}
              className={`relative flex min-h-[44px] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 text-center text-xs focus-within:ring-2 focus-within:ring-green-500 ${checked
                ? 'border-green-700 bg-green-50 text-green-800 dark:border-green-400 dark:bg-green-900/50 dark:text-white'
                : 'border-gray-200 dark:border-white/15 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5'}`}>
              <input type="radio" name="category-icon" value={key} checked={checked} className="sr-only"
                onChange={() => setD((x) => ({ ...x, icon: key }))} />
              <OptionIcon className="h-6 w-6" aria-hidden="true" strokeWidth={1.75} />
              <span className="font-medium">{label}</span>
              {checked && <Check className="absolute right-1 top-1 h-3.5 w-3.5" aria-hidden="true" />}
            </label>
          );
        })}
      </div>
      {d.icon === 'custom' && (
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          Valeur actuelle non reconnue : « {d.customIcon} » (icône générique affichée). Choisissez une icône pour la remplacer.
        </p>
      )}
      {d.icon === 'image' && (
        <div className="mt-3 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <TextField label="Adresse de l’image" required value={d.imageUrl} maxLength={500} error={imageError} placeholder="https://"
              hint="Image de la médiathèque, adresse commençant par https://"
              onChange={(e) => { const imageUrl = e.target.value; setD((x) => ({ ...x, imageUrl })); }} />
          </div>
          {isCategoryImage(d.imageUrl.trim()) && (
            <div className="mt-6 flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100 dark:bg-white/10">
              <CategoryIcon value={d.imageUrl.trim()} className="h-11 w-11" />
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
}

function Editor({ editing, all, onClose }: { editing: Editing; all: Category[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [d, setD] = useState<Draft>(EMPTY);
  const [slugTouched, setSlugTouched] = useState(false);
  const [imageError, setImageError] = useState<string | undefined>();
  const [localTry, setLocalTry] = useState<object | null>(null);
  const item = editing?.mode === 'edit' ? editing.item : null;
  const isNew = editing?.mode === 'new';
  // Liste lue au moment de l'ouverture : un rechargement de la liste n'efface pas la saisie en cours.
  const allRef = useRef(all);
  allRef.current = all;

  useEffect(() => {
    if (!editing) return;
    setImageError(undefined);
    setLocalTry(null);
    if (editing.mode === 'edit') {
      const c = editing.item;
      const choice = iconChoiceOf(c.iconUrl);
      setSlugTouched(true);
      setD({
        name: c.name, slug: c.slug, description: c.description ?? '', isActive: c.isActive, sortOrder: c.sortOrder,
        parentId: c.parentId ?? '', icon: choice, imageUrl: choice === 'image' ? (c.iconUrl ?? '').trim() : '',
        customIcon: choice === 'custom' ? (c.iconUrl ?? '').trim() : '',
      });
    } else {
      // Nouvelle catégorie : placée après la dernière de son niveau.
      const siblings = allRef.current.filter((c) => (c.parentId ?? null) === editing.parentId);
      const next = siblings.reduce((max, c) => Math.max(max, c.sortOrder), 0) + 1;
      setSlugTouched(false);
      setD({ ...EMPTY, parentId: editing.parentId ?? '', sortOrder: next });
    }
  }, [editing]);

  // Catégories principales possibles : premier niveau, autres que celle-ci.
  const parents = all.filter((c) => !c.parentId && c.id !== item?.id).sort(byPosition);
  const iconValue = (): string | null => {
    if (d.icon === 'image') return d.imageUrl.trim() || null;
    if (d.icon === 'custom') return d.customIcon || null;
    return d.icon || null;
  };
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: d.name, slug: d.slug, description: d.description.trim() || null, iconUrl: iconValue(),
        isActive: d.isActive, sortOrder: Number(d.sortOrder) || 0, parentId: d.parentId || null,
      };
      return isNew ? api.post('/admin/categories', body) : api.put(`/admin/categories/${(item as Category).id}`, body);
    },
    // Succès annoncé seulement après la réponse du serveur.
    onSuccess: () => { toast.success('Catégorie enregistrée'); qc.invalidateQueries({ queryKey: ['admin-categories'] }); onClose(); },
  });
  const errors = fieldErrors(save.error);
  useFocusFirstError(save.error ?? localTry);

  const submit = () => {
    if (save.isPending) return;
    if (d.icon === 'image' && !isCategoryImage(d.imageUrl.trim())) {
      save.reset();
      setImageError('Saisissez une adresse qui commence par https://');
      setLocalTry({});
      return;
    }
    setImageError(undefined);
    save.mutate();
  };

  return (
    <Modal open={Boolean(editing)} onClose={onClose} size="lg" title={isNew ? (d.parentId ? 'Nouvelle sous-catégorie' : 'Nouvelle catégorie') : 'Modifier la catégorie'}>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-4" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Nom" required value={d.name} maxLength={100} error={errors.name}
            onChange={(e) => { const name = e.target.value; setD((x) => ({ ...x, name, slug: slugTouched ? x.slug : slugify(name) })); }} />
          <TextField label="Identifiant (adresse)" required value={d.slug} maxLength={100} error={errors.slug} hint="minuscules, chiffres, tirets"
            onChange={(e) => { setSlugTouched(true); setD((x) => ({ ...x, slug: e.target.value })); }} />
        </div>
        <IconPicker d={d} setD={setD} slug={d.slug} imageError={imageError ?? errors.iconUrl} />
        <TextArea label="Description" rows={2} value={d.description} maxLength={1000} error={errors.description} onChange={(e) => setD((x) => ({ ...x, description: e.target.value }))} />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Catégorie principale" value={d.parentId} error={errors.parentId} onChange={(e) => setD((x) => ({ ...x, parentId: e.target.value }))}>
            <option value="">Aucune : c’est une catégorie principale</option>
            {parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </SelectField>
          <TextField label="Position" type="number" min={0} value={d.sortOrder} error={errors.sortOrder} hint="Ordre d’affichage : 1 en premier"
            onChange={(e) => setD((x) => ({ ...x, sortOrder: Number(e.target.value) }))} />
        </div>
        <CheckboxField label="Active" hint="Une catégorie inactive disparaît du site sans être supprimée." checked={d.isActive} onChange={(v) => setD((x) => ({ ...x, isActive: v }))} />
        {save.isError && !Object.keys(errors).length && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{getApiErrorMessage(save.error)}</p>}
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>Annuler</button>
          <button type="submit" disabled={save.isPending} className={`${BTN_PRIMARY} disabled:opacity-50`}>{save.isPending ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Categories() {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const { data, isLoading, error } = useQuery<Category[] | { data: Category[] }>({
    queryKey: ['admin-categories'],
    queryFn: () => api.get('/admin/categories').then((r) => r.data),
  });
  const categories = useMemo(() => (Array.isArray(data) ? data : data?.data ?? []), [data]);
  const { tree, orphans } = useMemo(() => {
    const roots = categories.filter((c) => !c.parentId).sort(byPosition);
    const rootIds = new Set(roots.map((r) => r.id));
    return {
      tree: roots.map((root) => ({ root, children: categories.filter((c) => c.parentId === root.id).sort(byPosition) })),
      // Sous-catégories dont la catégorie principale n'est pas de premier niveau : jamais masquées.
      orphans: categories.filter((c) => c.parentId && !rootIds.has(c.parentId)).sort(byPosition),
    };
  }, [categories]);
  const withChildren = tree.filter((t) => t.children.length > 0).map((t) => t.root.id);
  const allOpen = withChildren.length > 0 && withChildren.every((id) => open.has(id));

  const toggle = useMutation({
    mutationFn: (c: Category) => api.put(`/admin/categories/${c.id}`, { isActive: !c.isActive }),
    onSuccess: () => { toast.success('Catégorie mise à jour'); qc.invalidateQueries({ queryKey: ['admin-categories'] }); },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/categories/${id}`),
    onSuccess: () => { toast.success('Catégorie supprimée'); setDeleting(null); qc.invalidateQueries({ queryKey: ['admin-categories'] }); },
  });

  if (isForbidden(error)) return <AccessDenied permission="Gérer catégories" />;

  const switchOpen = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // Ligne d'information : passe à la ligne (adresses longues coupées) pour que la position reste visible.
  const count = (c: Category) => c._count?.services ?? 0;
  const info = (c: Category, children?: Category[]) => {
    const services = children
      ? rootServicesLabel(count(c), children.reduce((sum, child) => sum + count(child), 0))
      : servicesLabel(count(c));
    return `Adresse /${c.slug} · ${services} · Position ${c.sortOrder}`;
  };

  // « Modifier » principal, « Activer / Désactiver » secondaire, « Supprimer » à part et marqué dangereux.
  const actions = (c: Category) => {
    const busy = toggle.isPending && toggle.variables?.id === c.id;
    return (
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <button type="button" onClick={() => setEditing({ mode: 'edit', item: c })} aria-label={`Modifier ${c.name}`} className={BTN_PRIMARY}>
          <Pencil className="h-4 w-4" aria-hidden="true" />Modifier
        </button>
        <button type="button" onClick={() => { if (!busy) toggle.mutate(c); }} disabled={busy} aria-busy={busy}
          aria-label={`${c.isActive ? 'Désactiver' : 'Activer'} ${c.name}`} className={BTN_SECONDARY}>
          {c.isActive ? 'Désactiver' : 'Activer'}
        </button>
        <span className="mx-1 hidden h-6 w-px bg-gray-200 dark:bg-white/15 sm:block" aria-hidden="true" />
        <button type="button" onClick={() => { remove.reset(); setDeleting(c); }} aria-label={`Supprimer ${c.name}`} className={`ml-auto sm:ml-0 ${BTN_DANGER}`}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />Supprimer
        </button>
      </div>
    );
  };

  const subRow = (c: Category) => (
    <li key={c.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-100 dark:border-white/10 bg-gray-50 dark:bg-white/5 p-3">
      <div className="flex min-w-0 flex-1 basis-60 items-center gap-3">
        <Icon value={c.iconUrl} slug={c.slug} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="min-w-0 max-w-full truncate font-medium text-gray-900 dark:text-white" title={c.name}>{c.name}</h3>
            <StatusBadge active={c.isActive} />
          </div>
          <p className="break-words text-xs text-gray-500 dark:text-gray-400">{info(c)}</p>
        </div>
      </div>
      {actions(c)}
    </li>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Catégories</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">Les catégories principales actives apparaissent sur l’accueil du site, dans l’ordre de leur position.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {withChildren.length > 0 && (
            <button type="button" className={BTN_SECONDARY}
              onClick={() => setOpen(allOpen ? new Set() : new Set(withChildren))}>
              {allOpen ? 'Tout replier' : 'Tout déplier'}
            </button>
          )}
          <button type="button" onClick={() => setEditing({ mode: 'new', parentId: null })} className={BTN_PRIMARY}>
            <Plus className="h-4 w-4" aria-hidden="true" />Nouvelle catégorie
          </button>
        </div>
      </div>
      {!isLoading && categories.length > 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {tree.length === 1 ? '1 catégorie principale' : `${tree.length} catégories principales`}, {subcategoriesLabel(categories.length - tree.length)}.
        </p>
      )}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{getApiErrorMessage(error)}</p>}
      {isLoading && <p className="text-sm text-gray-500 dark:text-gray-400">Chargement…</p>}
      {!isLoading && categories.length === 0 && <p className="rounded-xl border border-dashed border-gray-200 dark:border-white/15 p-8 text-center text-sm text-gray-500 dark:text-gray-400">Aucune catégorie pour le moment.</p>}

      <ul className="space-y-3">
        {tree.map(({ root, children }) => {
          const panelId = `subs-${root.id}`;
          const isOpen = open.has(root.id);
          return (
            <li key={root.id}>
              <article aria-labelledby={`cat-${root.id}`} className="rounded-xl border border-gray-100 dark:border-white/10 bg-white dark:bg-[#1a2744] shadow-sm dark:shadow-none">
                <div className="flex flex-wrap items-center gap-3 p-4">
                  {/* Icône + texte : le bloc texte peut rétrécir (min-w-0) et tronque ; les boutons passent dessous s'il manque de place. */}
                  <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
                    <Icon value={root.iconUrl} slug={root.slug} />
                    <div className="min-w-0 flex-1">
                      <h2 id={`cat-${root.id}`} className="truncate text-base font-semibold text-gray-900 dark:text-white" title={root.name}>{root.name}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <StatusBadge active={root.isActive} />
                        {root.isActive && <HomeBadge />}
                      </div>
                      <p className="mt-1 break-words text-xs text-gray-500 dark:text-gray-400">{info(root, children)}</p>
                    </div>
                  </div>
                  {actions(root)}
                </div>
                <div className="border-t border-gray-100 dark:border-white/10 px-2 py-1 sm:px-3">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    {children.length > 0 ? (
                      <button type="button" aria-expanded={isOpen} aria-controls={panelId} onClick={() => switchOpen(root.id)}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-2 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                        <ChevronRight className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-90' : ''}`} aria-hidden="true" />
                        {subcategoriesLabel(children.length)}
                      </button>
                    ) : (
                      <p className="px-2 py-3 text-sm text-gray-500 dark:text-gray-400">Aucune sous-catégorie</p>
                    )}
                    <button type="button" onClick={() => setEditing({ mode: 'new', parentId: root.id })} aria-label={`Ajouter une sous-catégorie à ${root.name}`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-green-700 dark:text-green-400 hover:bg-green-50 dark:hover:bg-white/5">
                      <Plus className="h-4 w-4" aria-hidden="true" />Ajouter une sous-catégorie
                    </button>
                  </div>
                  {children.length > 0 && isOpen && (
                    <ul id={panelId} className="space-y-2 px-1 pb-3 pt-1">{children.map(subRow)}</ul>
                  )}
                </div>
              </article>
            </li>
          );
        })}
      </ul>

      {orphans.length > 0 && (
        <section aria-labelledby="orphans-title" className="space-y-2">
          <h2 id="orphans-title" className="text-sm font-semibold text-gray-900 dark:text-white">Autres sous-catégories</h2>
          <ul className="space-y-2">{orphans.map(subRow)}</ul>
        </section>
      )}

      <Editor editing={editing} all={categories} onClose={() => setEditing(null)} />
      <ConfirmDialog open={Boolean(deleting)} danger title={`Supprimer « ${deleting?.name ?? ''} »`}
        message="Refusé si des prestations ou des sous-catégories l’utilisent : désactivez-la dans ce cas." confirmLabel="Supprimer"
        busy={remove.isPending} error={remove.isError ? getApiErrorMessage(remove.error) : null}
        onClose={() => setDeleting(null)} onConfirm={() => deleting && remove.mutate(deleting.id)} />
    </div>
  );
}
