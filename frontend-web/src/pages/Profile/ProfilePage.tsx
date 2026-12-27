import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ServiceEditDialog from '../../components/provider/ServiceEditDialog';
import { ConfirmDialog } from '../../components/booking/BookingDialogs';
import { classifyApiError, getApiErrorCode, getApiErrorMessage } from '../../utils/apiError';
import { applyServerFieldErrors, focusFirstInvalidSoon } from '../../utils/formErrors';
import { FormMessage } from '../../components/common/FormMessage';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuthStore } from '../../store/authStore';
import { Input } from '../../components/common/Input';
import { Button } from '../../components/common/Button';
import api from '../../services/api';
import { AlertTriangle, BadgeCheck, Clock, Info, MapPin, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { formatLocale } from '../../utils/locale';
import { categoryLabel } from '../../utils/categories';

function buildSchema(t: TFunction) {
  return z.object({
    firstName: z.string().trim().min(1, t('profile.first_name_required')),
    lastName: z.string().trim().min(1, t('profile.last_name_required')),
    email: z.string().email(t('errors.invalid_email')).optional().or(z.literal('')),
    phone: z.string().optional(),
    bio: z.string().max(500, t('profile.bio_too_long')).optional().or(z.literal('')),
    city: z.string().optional().or(z.literal('')),
    // Exigé par le serveur pour un VRAI changement d'adresse (SEC-08) ; jamais envoyé sinon.
    currentPassword: z.string().optional(),
  });
}

/** Adresse comparée comme le serveur (minuscules, sans espaces autour). */
const normalizeEmail = (value: string | undefined | null) => (value ?? '').trim().toLowerCase();

/** Message d'une action de la page (sens indiqué par une icône, pas seulement la couleur). */
type Notice = { tone: 'success' | 'error' | 'info'; text: string } | null;

/** Taille maximale acceptée par le serveur pour un fichier (photo, pièce d'identité). */
const MAX_UPLOAD_MB = 6;
function tooLarge(file: File, t: TFunction, locale: string): string | null {
  return file.size > MAX_UPLOAD_MB * 1024 * 1024
    ? t('profile.file_too_large', { size: (file.size / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 1 }), max: MAX_UPLOAD_MB })
    : null;
}

type FormData = z.infer<ReturnType<typeof buildSchema>>;

/** Champs du profil prestataire, contrôlés comme le serveur (providers.schemas.ts) avant l'envoi. */
type ProviderField = 'businessName' | 'currency' | 'yearsExperience' | 'radiusKm' | 'hourlyRate' | 'dailyRate' | 'bioPro';
const PROVIDER_FIELD_KEY: Record<ProviderField, string> = {
  businessName: 'business_name',
  currency: 'currency',
  yearsExperience: 'years_experience',
  radiusKm: 'radius',
  hourlyRate: 'rate',
  dailyRate: 'rate',
  bioPro: 'bio_pro',
};
const isProviderField = (field: string): field is ProviderField => field in PROVIDER_FIELD_KEY;

function invalidProviderFields(p: ProviderProfileData): ProviderField[] {
  const invalid: ProviderField[] = [];
  const name = (p.businessName ?? '').trim();
  if (name && (name.length < 2 || name.length > 200)) invalid.push('businessName');
  const currency = (p.currency ?? '').trim();
  if (currency && (currency.length < 3 || currency.length > 10)) invalid.push('currency');
  const years = Number(p.yearsExperience ?? 0);
  if (!Number.isInteger(years) || years < 0 || years > 70) invalid.push('yearsExperience');
  const radius = Number(p.radiusKm ?? 10);
  if (!Number.isInteger(radius) || radius < 1 || radius > 200) invalid.push('radiusKm');
  for (const field of ['hourlyRate', 'dailyRate'] as const) {
    const rate = p[field];
    if (rate != null && (!Number.isFinite(rate) || rate <= 0 || rate > 100_000_000)) invalid.push(field);
  }
  if ((p.bioPro ?? '').trim().length > 3000) invalid.push('bioPro');
  return invalid;
}

interface ProfileData {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  bio?: string;
  city?: string;
  country?: string;
  address?: string;
  avatarUrl?: string;
  role?: string;
  isVerified?: boolean;
}

interface ProviderProfileData {
  businessName?: string | null;
  yearsExperience?: number;
  hourlyRate?: number | null;
  dailyRate?: number | null;
  currency?: string;
  radiusKm?: number;
  isAvailable?: boolean;
  bioPro?: string | null;
}

/** État de la pièce d'identité renvoyé par `/providers/me/profile` (`profile.kycStatus`, P-D5). */
type KycStatus = 'none' | 'pending' | 'rejected' | 'verified';
const KYC_STATE: Record<KycStatus, { icon: LucideIcon; box: string }> = {
  none: { icon: Info, box: 'bg-gray-50 text-gray-700 dark:bg-gray-800 dark:text-gray-300' },
  pending: { icon: Clock, box: 'bg-blue-50 text-blue-800 dark:bg-blue-900/20 dark:text-blue-300' },
  rejected: { icon: AlertTriangle, box: 'bg-red-50 text-red-800 dark:bg-red-900/20 dark:text-red-300' },
  verified: { icon: BadgeCheck, box: 'bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-300' },
};
const isKycStatus = (value: unknown): value is KycStatus => typeof value === 'string' && value in KYC_STATE;

interface CategoryNode {
  id: string;
  name: string;
  slug?: string;
  children?: Array<{ id: string; name: string; slug?: string }>;
}

/** Nom affiché d'une catégorie venue de la base, dans la langue du site (repli : nom en base). */
const categoryResponseRows = (data: unknown): CategoryNode[] => (Array.isArray(data) ? data as CategoryNode[] : []);

const labelOf = (t: TFunction, node: { name: string; slug?: string }) => (node.slug ? categoryLabel(t, node.slug, node.name) : node.name);

interface ProviderService {
  id: string;
  title: string;
  description?: string | null;
  price?: number | null;
  priceType?: string | null;
  isActive: boolean;
  categoryId?: string;
  category?: { id: string; name: string; slug?: string };
}

/** Sous-catégorie occupée par un service (règle du serveur : un service par sous-catégorie). */
const serviceCategoryId = (service: ProviderService) => service.category?.id ?? service.categoryId;

interface ProviderServiceCreateInput {
  categoryId: string;
  title: string;
  description: string;
  price: string;
  priceType: 'fixed' | 'hourly' | 'daily';
}

function normalizeCurrency(value: string): string {
  const trimmed = value.trim().toUpperCase();
  return trimmed || 'XOF';
}

export default function ProfilePage() {
  const { t, i18n } = useTranslation();
  // Traduction lue au moment de l'erreur : changer de langue ne recharge pas les données
  // (et n'efface pas une saisie en cours).
  const tRef = useRef(t);
  tRef.current = t;
  const locale = formatLocale(i18n.language);
  const user = useAuthStore((s) => s.user);
  const isProvider = user?.role === 'provider';
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [apiError, setApiError] = useState('');

  const [providerLoading, setProviderLoading] = useState(false);
  const [providerSaving, setProviderSaving] = useState(false);
  const [providerSuccess, setProviderSuccess] = useState('');
  const [providerError, setProviderError] = useState('');
  const [providerFieldErrors, setProviderFieldErrors] = useState<Partial<Record<ProviderField, string>>>({});
  const providerCardRef = useRef<HTMLDivElement>(null);

  const [providerProfile, setProviderProfile] = useState<ProviderProfileData>({
    businessName: '',
    yearsExperience: 0,
    hourlyRate: null,
    dailyRate: null,
    currency: 'XOF',
    radiusKm: 10,
    isAvailable: true,
    bioPro: '',
  });

  const [providerLocation, setProviderLocation] = useState<{ latitude?: number; longitude?: number; address?: string }>({});
  const [locSaving, setLocSaving] = useState(false);
  const [locMsg, setLocMsg] = useState<Notice>(null);
  const [avatarMsg, setAvatarMsg] = useState<Notice>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [kycUploading, setKycUploading] = useState(false);
  const [editingService, setEditingService] = useState<ProviderService | null>(null);
  const [deletingService, setDeletingService] = useState<ProviderService | null>(null);
  const [serviceDialogBusy, setServiceDialogBusy] = useState(false);
  const [serviceDialogError, setServiceDialogError] = useState<string | null>(null);
  const [kycMsg, setKycMsg] = useState<Notice>(null);
  const [kyc, setKyc] = useState<{ status: KycStatus; reason: string | null } | null>(null);
  const [balance, setBalance] = useState<{ available: number; held: number; pendingWithdrawal: number; currency: string } | null>(null);
  const [payouts, setPayouts] = useState<Array<{ id: string; amount: number; currency: string; status: string; createdAt: string }>>([]);
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [payoutMsg, setPayoutMsg] = useState<Notice>(null);

  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [services, setServices] = useState<ProviderService[]>([]);
  const [serviceLoading, setServiceLoading] = useState(false);
  const [serviceSaving, setServiceSaving] = useState(false);
  const [serviceError, setServiceError] = useState('');
  const [serviceNotice, setServiceNotice] = useState('');
  const [serviceForm, setServiceForm] = useState<ProviderServiceCreateInput>({
    categoryId: '',
    title: '',
    description: '',
    price: '',
    priceType: 'fixed',
  });

  const schema = useMemo(() => buildSchema(t), [t]);
  const { register, handleSubmit, reset, setError, watch, setValue, formState: { errors } } = useForm<FormData>({
    resolver: zodResolver(schema),
  });
  const emailChanged = normalizeEmail(watch('email')) !== normalizeEmail(profile?.email);

  // Un service par sous-catégorie : celles déjà proposées sont signalées et non sélectionnables
  // (avant : la règle n'apparaissait qu'après l'envoi).
  const takenCategoryIds = useMemo(() => new Set(services.map(serviceCategoryId).filter(Boolean)), [services]);
  const categoryOptions = useMemo(() => {
    return categories.flatMap((parent) => {
      if (Array.isArray(parent.children) && parent.children.length > 0) {
        return parent.children.map((child) => ({
          id: child.id,
          name: `${labelOf(t, parent)} - ${labelOf(t, child)}`,
          taken: takenCategoryIds.has(child.id),
        }));
      }
      return [{ id: parent.id, name: labelOf(t, parent), taken: takenCategoryIds.has(parent.id) }];
    });
  }, [categories, t, takenCategoryIds]);

  const loadProviderData = useCallback(async () => {
    if (!isProvider) return;

    setProviderLoading(true);
    setServiceLoading(true);
    setProviderError('');
    setServiceError('');

    try {
      const [providerResponse, servicesResponse, categoriesResponse, balanceResponse, payoutsResponse] = await Promise.all([
        api.get('/providers/me/profile'),
        api.get('/providers/me/services'),
        api.get('/categories'),
        api.get('/payouts/me/balance'),
        api.get('/payouts/me'),
      ]);

      setBalance(balanceResponse.data);
      setPayouts(payoutsResponse.data?.data ?? []);

      const me = providerResponse.data as {
        providerProfile?: ProviderProfileData | null;
        profile?: {
          latitude?: number | string | null; longitude?: number | string | null; address?: string | null;
          kycStatus?: string | null; idRejectionReason?: string | null;
        } | null;
      };

      const kycStatus = me.profile?.kycStatus;
      setKyc(isKycStatus(kycStatus) ? { status: kycStatus, reason: me.profile?.idRejectionReason?.trim() || null } : null);

      setProviderLocation({
        latitude: me.profile?.latitude != null ? Number(me.profile.latitude) : undefined,
        longitude: me.profile?.longitude != null ? Number(me.profile.longitude) : undefined,
        address: me.profile?.address ?? '',
      });

      const providerData = me.providerProfile ?? {};
      setProviderProfile({
        businessName: providerData.businessName ?? '',
        yearsExperience: providerData.yearsExperience ?? 0,
        hourlyRate: providerData.hourlyRate ?? null,
        dailyRate: providerData.dailyRate ?? null,
        currency: providerData.currency ?? 'XOF',
        radiusKm: providerData.radiusKm ?? 10,
        isAvailable: providerData.isAvailable ?? true,
        bioPro: providerData.bioPro ?? '',
      });

      const serviceRows = (servicesResponse.data?.data ?? []) as ProviderService[];
      setServices(serviceRows);

      const categoryRows = categoryResponseRows(categoriesResponse.data);
      setCategories(categoryRows);
      // Choix par défaut : la première sous-catégorie encore libre.
      const taken = new Set(serviceRows.map(serviceCategoryId).filter(Boolean));
      const leaves = categoryRows.flatMap((parent) => (parent.children?.length ? parent.children : [parent]));
      const firstFree = leaves.find((category) => !taken.has(category.id))?.id ?? '';
      setServiceForm((prev) => ({
        ...prev,
        categoryId: prev.categoryId && !taken.has(prev.categoryId) ? prev.categoryId : firstFree,
      }));
    } catch (error: unknown) {
      const message = getApiErrorMessage(error, tRef.current('profile.provider_load_error'));
      setProviderError(message);
      setServiceError(message);
    } finally {
      setProviderLoading(false);
      setServiceLoading(false);
    }
  }, [isProvider]);

  useEffect(() => {
    api.get('/users/me')
      .then((r) => {
        const data = r.data as ProfileData;
        setProfile(data);
        reset({
          firstName: data.firstName || '',
          lastName: data.lastName || '',
          email: data.email || '',
          phone: data.phone || '',
          bio: data.bio || '',
          city: data.city || '',
        });
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [reset]);

  useEffect(() => {
    loadProviderData();
  }, [loadProviderData]);

  const onSubmit = async (data: FormData) => {
    const { currentPassword, ...fields } = data;
    // Changement d'adresse : mot de passe actuel exigé (motif sous le champ, focus, rien envoyé).
    if (emailChanged && !currentPassword) {
      setError('currentPassword', { type: 'required', message: t('profile.current_password_required') }, { shouldFocus: true });
      return;
    }
    setSaving(true);
    setApiError('');
    setSuccess(false);
    try {
      await api.patch('/users/me', emailChanged ? { ...fields, currentPassword } : fields);
      setSuccess(true);
      setTimeout(() => setSuccess(false), 6000);
      setProfile((prev) => ({ ...(prev || {}), ...fields }));
      setValue('currentPassword', '');
    } catch (err: unknown) {
      const { code, message } = classifyApiError(err);
      if (code === 'CURRENT_PASSWORD_REQUIRED' || code === 'INVALID_CURRENT_PASSWORD') {
        setError('currentPassword', { type: 'server', message }, { shouldFocus: true });
      } else if (applyServerFieldErrors(err, setError, ['firstName', 'lastName', 'email', 'phone', 'bio', 'city']) === 0) {
        // Erreurs de validation du serveur : sous le champ ; sinon message général précis.
        setApiError(getApiErrorMessage(err, t('profile.update_error')));
      }
    } finally {
      setSaving(false);
    }
  };

  /** Motif traduit sous chaque champ signalé, focus sur le premier (rien n'est envoyé). */
  const showProviderFieldErrors = (fields: ProviderField[]) => {
    setProviderFieldErrors(Object.fromEntries(fields.map((field) => [field, t(`profile.field_errors.${PROVIDER_FIELD_KEY[field]}`)])));
    focusFirstInvalidSoon(providerCardRef.current ?? undefined);
  };

  /** Saisie d'un champ du profil prestataire : son motif d'erreur disparaît. */
  const editProvider = <K extends ProviderField | 'isAvailable'>(field: K, value: ProviderProfileData[K]) => {
    setProviderProfile((prev) => ({ ...prev, [field]: value }));
    if (field !== 'isAvailable') setProviderFieldErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const saveProviderProfile = async () => {
    setProviderError('');
    setProviderSuccess('');
    const invalid = invalidProviderFields(providerProfile);
    if (invalid.length > 0) {
      showProviderFieldErrors(invalid);
      return;
    }
    setProviderFieldErrors({});
    setProviderSaving(true);

    try {
      await api.put('/providers/me/profile', {
        businessName: providerProfile.businessName || undefined,
        yearsExperience: Number(providerProfile.yearsExperience || 0),
        hourlyRate: providerProfile.hourlyRate ? Number(providerProfile.hourlyRate) : undefined,
        dailyRate: providerProfile.dailyRate ? Number(providerProfile.dailyRate) : undefined,
        currency: normalizeCurrency(providerProfile.currency || 'XOF'),
        radiusKm: Number(providerProfile.radiusKm || 10),
        isAvailable: Boolean(providerProfile.isAvailable),
        bioPro: providerProfile.bioPro || undefined,
      });
      setProviderSuccess(t('profile.provider_updated'));
      await loadProviderData();
    } catch (error: unknown) {
      // Refus de validation du serveur : motif traduit sous le champ concerné.
      const refused = Object.keys(classifyApiError(error).fieldErrors).filter(isProviderField);
      if (refused.length > 0) showProviderFieldErrors(refused);
      else setProviderError(getApiErrorMessage(error, t('profile.provider_update_error')));
    } finally {
      setProviderSaving(false);
    }
  };

  // Encadré position / pièce d'identité : un seul message, celui de la dernière action (avant :
  // l'ancienne erreur du fichier restait affichée à côté du message de position).
  const useMyGPS = () => {
    setLocMsg(null);
    setKycMsg(null);
    if (!('geolocation' in navigator)) { setLocMsg({ tone: 'error', text: t('profile.geo_unavailable') }); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => setProviderLocation((p) => ({ ...p, latitude: pos.coords.latitude, longitude: pos.coords.longitude })),
      () => setLocMsg({ tone: 'error', text: t('profile.geo_denied') }),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const saveLocation = async () => {
    setKycMsg(null);
    if (providerLocation.latitude == null || providerLocation.longitude == null) {
      setLocMsg({ tone: 'error', text: t('profile.location_missing') });
      return;
    }
    setLocSaving(true);
    setLocMsg(null);
    try {
      await api.put('/providers/me/profile', {
        latitude: providerLocation.latitude,
        longitude: providerLocation.longitude,
        address: providerLocation.address || undefined,
      });
      // Visible dans la recherche seulement une fois l'identité validée (règle du serveur).
      setLocMsg({ tone: 'success', text: t(profile?.isVerified ? 'profile.location_saved' : 'profile.location_saved_pending') });
    } catch (error: unknown) {
      setLocMsg({ tone: 'error', text: getApiErrorMessage(error, t('profile.location_error')) });
    } finally {
      setLocSaving(false);
    }
  };

  const uploadAvatar = async (file: File) => {
    // Avant : toute erreur était ignorée, le bouton semblait ne rien faire.
    const sizeError = tooLarge(file, t, locale);
    if (sizeError) { setAvatarMsg({ tone: 'error', text: sizeError }); return; }
    setAvatarMsg(null);
    setAvatarUploading(true);
    try {
      const r = await api.postForm('/uploads/avatar', { file });
      setProfile((prev) => ({ ...(prev || {}), avatarUrl: r.data.url }));
      setAvatarMsg({ tone: 'success', text: t('profile.avatar_updated') });
    } catch (error: unknown) {
      setAvatarMsg({ tone: 'error', text: getApiErrorMessage(error, t('profile.avatar_error')) });
    } finally {
      setAvatarUploading(false);
    }
  };

  const uploadKyc = async (file: File) => {
    setLocMsg(null);
    const sizeError = tooLarge(file, t, locale);
    if (sizeError) { setKycMsg({ tone: 'error', text: sizeError }); return; }
    setKycUploading(true);
    setKycMsg(null);
    try {
      const r = await api.postForm('/uploads/id-card', { file });
      setKycMsg({ tone: 'success', text: r.data.message || t('profile.kyc_sent') });
      // Nouvelle pièce déposée : elle repasse « en attente » côté serveur.
      setKyc({ status: 'pending', reason: null });
    } catch (error: unknown) {
      setKycMsg({ tone: 'error', text: getApiErrorMessage(error, t('profile.kyc_error')) });
    } finally {
      setKycUploading(false);
    }
  };

  const requestPayout = async () => {
    setPayoutBusy(true);
    setPayoutMsg(null);
    try {
      await api.post('/payouts/me/request', {});
      setPayoutMsg({ tone: 'success', text: t('profile.payout_sent') });
      await loadProviderData();
    } catch (error: unknown) {
      setPayoutMsg({ tone: 'error', text: getApiErrorMessage(error, t('profile.payout_error')) });
    } finally {
      setPayoutBusy(false);
    }
  };

  const createService = async () => {
    if (!serviceForm.categoryId || !serviceForm.title.trim()) {
      setServiceError(t('profile.service_missing_fields'));
      return;
    }
    if (takenCategoryIds.has(serviceForm.categoryId)) {
      setServiceError(t('profile.one_service_per_category'));
      return;
    }

    const numericPrice = Number(serviceForm.price);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setServiceError(t('service_edit.error_price'));
      return;
    }

    setServiceSaving(true);
    setServiceError('');
    setServiceNotice('');
    try {
      await api.post('/providers/me/services', {
        categoryId: serviceForm.categoryId,
        title: serviceForm.title.trim(),
        description: serviceForm.description.trim() || undefined,
        priceType: serviceForm.priceType,
        price: numericPrice,
        isActive: true,
      });
      setServiceForm((prev) => ({
        ...prev,
        title: '',
        description: '',
        price: '',
      }));
      await loadProviderData();
    } catch (error: unknown) {
      // P-D15 : doublon (service créé entre-temps, par exemple dans un autre onglet) : la liste est
      // rechargée pour que la sous-catégorie apparaisse comme déjà proposée.
      if (getApiErrorCode(error) === 'SERVICE_ALREADY_EXISTS') await loadProviderData();
      setServiceError(getApiErrorMessage(error, t('profile.service_create_error')));
    } finally {
      setServiceSaving(false);
    }
  };

  const toggleService = async (service: ProviderService) => {
    setServiceNotice('');
    try {
      await api.put(`/providers/me/services/${service.id}`, {
        isActive: !service.isActive,
      });
      await loadProviderData();
    } catch (error: unknown) {
      setServiceError(getApiErrorMessage(error, t('profile.service_toggle_error')));
    }
  };

  // Modification et suppression via des fenêtres accessibles (plus d'invites du navigateur).
  const editService = (service: ProviderService) => { setServiceDialogError(null); setServiceNotice(''); setEditingService(service); };
  const removeService = (service: ProviderService) => { setServiceDialogError(null); setServiceNotice(''); setDeletingService(service); };

  const saveService = async (values: { title: string; description?: string; price: number }) => {
    if (!editingService) return;
    setServiceDialogBusy(true);
    try {
      await api.put(`/providers/me/services/${editingService.id}`, values);
      setEditingService(null);
      await loadProviderData();
    } catch (error: unknown) {
      setServiceDialogError(getApiErrorMessage(error, t('profile.service_update_error')));
    } finally {
      setServiceDialogBusy(false);
    }
  };

  const confirmRemoveService = async () => {
    if (!deletingService) return;
    setServiceDialogBusy(true);
    try {
      await api.delete(`/providers/me/services/${deletingService.id}`);
      // P-D4 : supprimé ou archivé par le serveur, le service disparaît de la liste (plus de bascule
      // « Inactif ») et sa sous-catégorie redevient disponible.
      const removedId = deletingService.id;
      setDeletingService(null);
      setServices((prev) => prev.filter((service) => service.id !== removedId));
      setServiceNotice(t('profile.service_deleted'));
      await loadProviderData();
    } catch (error: unknown) {
      setServiceDialogError(getApiErrorMessage(error, t('profile.service_delete_error')));
    } finally {
      setServiceDialogBusy(false);
    }
  };

  const initials = profile?.firstName && profile?.lastName
    ? `${profile.firstName[0]}${profile.lastName[0]}`.toUpperCase()
    : user?.email?.[0]?.toUpperCase() || '?';

  const roleLabel = user?.role === 'provider' ? t('auth.role_provider') : user?.role === 'admin' ? t('profile.role_admin') : t('auth.role_client');

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-8">
        <div className="animate-pulse">
          <div className="h-10 bg-gray-200 dark:bg-gray-700 rounded-xl mb-4" />
          <div className="h-64 bg-gray-200 dark:bg-gray-700 rounded-2xl" />
        </div>
      </div>
    );
  }

  // P-D5 : état de la pièce d'identité (serveur) ; repli sur « vérifiée » si seul isVerified est connu.
  const kycState = kyc ?? (profile?.isVerified ? { status: 'verified' as const, reason: null } : null);

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t('nav.profile')}</h1>

      <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-4 sm:p-6 flex flex-wrap items-center gap-4">
        {profile?.avatarUrl ? (
          <img src={profile.avatarUrl} alt={t('profile.avatar_alt')} className="w-20 h-20 rounded-full object-cover" />
        ) : (
          <div className="w-20 h-20 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center text-green-700 dark:text-green-400 text-2xl font-bold">
            {initials}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-gray-900 dark:text-white text-lg break-words">
            {profile?.firstName} {profile?.lastName}
          </p>
          <div className="flex items-center gap-2 mt-1">
            <span className="badge badge-green">{roleLabel}</span>
            {profile?.isVerified && <span className="badge badge-blue">{t('profile.verified')}</span>}
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 break-all">
            {profile?.email || profile?.phone || ''}
          </p>
        </div>
        {/* Champ visuellement masqué mais atteignable au clavier (« hidden » le rendait inaccessible). */}
        <label className="w-full sm:w-auto sm:ml-auto shrink-0 cursor-pointer text-sm font-medium text-green-700 dark:text-green-400 hover:underline focus-within:ring-2 focus-within:ring-green-500 rounded-lg px-1">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={avatarUploading}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadAvatar(f); }}
          />
          {avatarUploading ? t('common.sending') : t('profile.change_photo')}
        </label>
      </div>
      <FormMessage tone={avatarMsg?.tone ?? 'info'} className="mb-4">{avatarMsg?.text}</FormMessage>

      <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-6">
        <h2 className="text-base font-semibold text-gray-900 dark:text-white mb-5">{t('profile.personal_info')}</h2>

        <FormMessage tone="success" className="mb-5">{success ? t('profile.updated') : null}</FormMessage>
        <FormMessage tone="error" className="mb-5">{apiError}</FormMessage>

        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-2 gap-4">
            <Input id="profile-first-name" label={t('auth.first_name')} autoComplete="given-name" error={errors.firstName?.message} {...register('firstName')} />
            <Input id="profile-last-name" label={t('auth.last_name')} autoComplete="family-name" error={errors.lastName?.message} {...register('lastName')} />
          </div>
          <Input id="profile-email" label={t('profile.email')} type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
          {emailChanged && (
            <div className="flex flex-col gap-1.5">
              <Input
                id="profile-current-password"
                label={t('profile.current_password')}
                type="password"
                autoComplete="current-password"
                helperText={t('profile.current_password_help')}
                error={errors.currentPassword?.message}
                {...register('currentPassword')}
              />
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t('profile.current_password_google')}{' '}
                <Link to="/forgot-password" className="font-medium text-green-700 underline hover:text-green-800 dark:text-green-400">
                  {t('auth.forgot_password')}
                </Link>
              </p>
            </div>
          )}
          <Input id="profile-phone" label={t('profile.phone')} type="tel" {...register('phone')} disabled />
          <Input id="profile-city" label={t('profile.city')} placeholder={t('profile.city_placeholder')} autoComplete="address-level2" {...register('city')} />
          <div>
            <label htmlFor="profile-bio" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              {t('profile.bio')}
            </label>
            <textarea id="profile-bio" {...register('bio')} rows={3} placeholder={t('profile.bio_placeholder')} className="input resize-none" aria-invalid={!!errors.bio} aria-describedby={errors.bio ? 'profile-bio-error' : undefined} />
            {errors.bio && <p id="profile-bio-error" role="alert" className="text-red-600 dark:text-red-400 text-xs mt-1">{errors.bio.message}</p>}
          </div>

          <Button type="submit" loading={saving} className="w-full mt-1">
            {t('profile.save_changes')}
          </Button>
        </form>
      </div>

      {isProvider && (
        <>
          <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-6">
            <h2 className="text-base font-semibold text-gray-900 dark:text-white mb-1">{t('profile.location_title')}</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
              {t('profile.location_intro')}
            </p>

            <FormMessage tone={locMsg?.tone ?? 'info'} className="mb-4">{locMsg?.text}</FormMessage>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t('profile.gps_label')}</label>
                <div className="flex gap-2">
                  <button type="button" onClick={useMyGPS} className="btn-secondary inline-flex items-center gap-1.5 text-sm px-3 py-2"><MapPin aria-hidden="true" className="h-4 w-4" />{t('profile.use_my_location')}</button>
                  <span className="text-xs text-gray-500 dark:text-gray-400 self-center">
                    {providerLocation.latitude != null && providerLocation.longitude != null
                      ? `${providerLocation.latitude.toFixed(4)}, ${providerLocation.longitude.toFixed(4)}`
                      : t('profile.location_unset')}
                  </span>
                </div>
              </div>
              <Input
                label={t('profile.address')}
                placeholder={t('profile.address_placeholder')}
                value={providerLocation.address || ''}
                onChange={(e) => setProviderLocation((p) => ({ ...p, address: e.target.value }))}
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button onClick={saveLocation} loading={locSaving}>{t('profile.save_location')}</Button>

              {/* Champ visuellement masqué mais atteignable au clavier (« hidden » le rendait inaccessible). */}
              <label className="cursor-pointer btn-secondary text-sm px-4 py-2 focus-within:ring-2 focus-within:ring-green-500">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="sr-only"
                  disabled={kycUploading}
                  aria-describedby={kycState ? 'kyc-state' : undefined}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadKyc(f); }}
                />
                {kycUploading ? t('common.sending') : <span className="inline-flex items-center gap-1.5"><BadgeCheck aria-hidden="true" className="h-4 w-4" />{t('profile.kyc_upload')}</span>}
              </label>
            </div>
            {kycState && (() => {
              const { icon: KycIcon, box } = KYC_STATE[kycState.status];
              return (
                <p id="kyc-state" className={`mt-3 flex gap-2 rounded-lg px-3 py-2 text-sm ${box}`}>
                  <KycIcon className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>
                    <span>{t(`profile.kyc_state.${kycState.status}`)}</span>
                    {kycState.status === 'rejected' && kycState.reason && (
                      <span className="block font-medium">{t('profile.kyc_reason', { reason: kycState.reason })}</span>
                    )}
                  </span>
                </p>
              );
            })()}
            <FormMessage tone={kycMsg?.tone ?? 'info'} className="mt-2">{kycMsg?.text}</FormMessage>
          </div>

          <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-6">
            <h2 className="text-base font-semibold text-gray-900 dark:text-white mb-1">{t('profile.earnings_title')}</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
              {t('profile.earnings_intro')}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
              <div className="rounded-xl bg-green-50 dark:bg-green-900/20 p-4">
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('profile.balance_available')}</p>
                <p className="text-xl font-bold text-green-700 dark:text-green-400">{(balance?.available ?? 0).toLocaleString(locale)} XOF</p>
              </div>
              <div className="rounded-xl bg-gray-50 dark:bg-gray-800/50 p-4">
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('profile.balance_held')}</p>
                <p className="text-xl font-bold text-gray-700 dark:text-gray-200">{(balance?.held ?? 0).toLocaleString(locale)} XOF</p>
              </div>
              <div className="rounded-xl bg-yellow-50 dark:bg-yellow-900/20 p-4">
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('profile.balance_pending')}</p>
                <p className="text-xl font-bold text-yellow-700 dark:text-yellow-400">{(balance?.pendingWithdrawal ?? 0).toLocaleString(locale)} XOF</p>
              </div>
            </div>

            <FormMessage tone={payoutMsg?.tone ?? 'info'} className="mb-3">{payoutMsg?.text}</FormMessage>

            <Button onClick={requestPayout} loading={payoutBusy} disabled={!balance || balance.available <= 0}>
              {t('profile.request_payout')}
            </Button>

            {payouts.length > 0 && (
              <div className="mt-5 space-y-2">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">{t('profile.payout_history')}</p>
                {payouts.map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-sm border border-gray-100 dark:border-gray-800 rounded-lg px-3 py-2">
                    <span className="text-gray-700 dark:text-gray-200">{Number(p.amount).toLocaleString(locale)} {p.currency}</span>
                    <span className="text-gray-500 dark:text-gray-400">{new Date(p.createdAt).toLocaleDateString(locale)}</span>
                    <span className={`badge ${p.status === 'paid' ? 'badge-green' : p.status === 'rejected' ? 'badge-red' : 'badge-orange'}`}>{t(`profile.payout_status.${p.status}`, { defaultValue: p.status })}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div ref={providerCardRef} className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-6">
            <h2 className="text-base font-semibold text-gray-900 dark:text-white mb-4">{t('profile.provider_title')}</h2>

            <FormMessage tone="error" className="mb-4">{providerError}</FormMessage>
            <FormMessage tone="success" className="mb-4">{providerSuccess}</FormMessage>

            <div className="grid md:grid-cols-2 gap-4">
              <Input
                id="provider-business-name"
                label={t('profile.business_name')}
                value={providerProfile.businessName || ''}
                error={providerFieldErrors.businessName}
                onChange={(e) => editProvider('businessName', e.target.value)}
              />
              <Input
                id="provider-currency"
                label={t('profile.currency')}
                value={providerProfile.currency || 'XOF'}
                error={providerFieldErrors.currency}
                onChange={(e) => editProvider('currency', e.target.value)}
              />
              <Input
                id="provider-years-experience"
                label={t('profile.years_experience')}
                type="number"
                min={0}
                max={70}
                value={providerProfile.yearsExperience ?? 0}
                error={providerFieldErrors.yearsExperience}
                onChange={(e) => editProvider('yearsExperience', Number(e.target.value || 0))}
              />
              <Input
                id="provider-radius"
                label={t('profile.radius')}
                type="number"
                min={1}
                max={200}
                value={providerProfile.radiusKm ?? 10}
                error={providerFieldErrors.radiusKm}
                onChange={(e) => editProvider('radiusKm', Number(e.target.value || 10))}
              />
              <Input
                id="provider-hourly-rate"
                label={t('profile.hourly_rate')}
                type="number"
                min={1}
                value={providerProfile.hourlyRate ?? ''}
                error={providerFieldErrors.hourlyRate}
                onChange={(e) => editProvider('hourlyRate', e.target.value ? Number(e.target.value) : null)}
              />
              <Input
                id="provider-daily-rate"
                label={t('profile.daily_rate')}
                type="number"
                min={1}
                value={providerProfile.dailyRate ?? ''}
                error={providerFieldErrors.dailyRate}
                onChange={(e) => editProvider('dailyRate', e.target.value ? Number(e.target.value) : null)}
              />
            </div>

            <div className="mt-4">
              <label htmlFor="provider-bio-pro" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                {t('profile.bio_pro')}
              </label>
              <textarea
                id="provider-bio-pro"
                rows={4}
                className={`input resize-none ${providerFieldErrors.bioPro ? 'input-error' : ''}`}
                value={providerProfile.bioPro || ''}
                onChange={(e) => editProvider('bioPro', e.target.value)}
                placeholder={t('profile.bio_pro_placeholder')}
                aria-invalid={!!providerFieldErrors.bioPro}
                aria-describedby={providerFieldErrors.bioPro ? 'provider-bio-pro-error' : undefined}
              />
              {providerFieldErrors.bioPro && <p id="provider-bio-pro-error" role="alert" className="text-red-600 dark:text-red-400 text-xs mt-1">{providerFieldErrors.bioPro}</p>}
            </div>

            <label className="mt-4 inline-flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={Boolean(providerProfile.isAvailable)}
                onChange={(e) => editProvider('isAvailable', e.target.checked)}
                className="w-4 h-4 accent-green-600"
              />
              {t('profile.available_for_bookings')}
            </label>

            <div className="mt-4">
              <Button onClick={saveProviderProfile} loading={providerSaving || providerLoading}>
                {t('profile.save_provider')}
              </Button>
            </div>
          </div>

          <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-6">
            <h2 className="text-base font-semibold text-gray-900 dark:text-white mb-4">{t('profile.services_title')}</h2>

            <FormMessage tone="error" className="mb-4">{serviceError}</FormMessage>
            <FormMessage tone="success" className="mb-4">{serviceError ? null : serviceNotice}</FormMessage>

            <div className="grid md:grid-cols-2 gap-3">
              <div className="md:col-span-2">
                <label htmlFor="service-category" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t('profile.category')}</label>
                <select
                  id="service-category"
                  value={serviceForm.categoryId}
                  onChange={(e) => setServiceForm((prev) => ({ ...prev, categoryId: e.target.value }))}
                  className="input"
                  aria-describedby="service-category-help"
                >
                  <option value="">{t('profile.choose_category')}</option>
                  {categoryOptions.map((category) => (
                    <option key={category.id} value={category.id} disabled={category.taken}>
                      {category.taken ? `${category.name} ${t('profile.category_taken')}` : category.name}
                    </option>
                  ))}
                </select>
                <p id="service-category-help" className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('profile.one_service_per_category')}</p>
              </div>

              <Input
                label={t('profile.service_title')}
                value={serviceForm.title}
                onChange={(e) => setServiceForm((prev) => ({ ...prev, title: e.target.value }))}
                placeholder={t('profile.service_title_placeholder')}
              />

              <Input
                label={t('service_edit.field_price')}
                type="number"
                value={serviceForm.price}
                onChange={(e) => setServiceForm((prev) => ({ ...prev, price: e.target.value }))}
                placeholder="15000"
              />

              <div className="md:col-span-2">
                <label htmlFor="service-description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t('service_edit.field_description')}</label>
                <textarea
                  id="service-description"
                  rows={3}
                  className="input resize-none"
                  value={serviceForm.description}
                  onChange={(e) => setServiceForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder={t('profile.service_description_placeholder')}
                />
              </div>

              <div>
                <label htmlFor="service-price-type" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t('profile.price_type')}</label>
                <select
                  id="service-price-type"
                  value={serviceForm.priceType}
                  onChange={(e) => setServiceForm((prev) => ({ ...prev, priceType: e.target.value as ProviderServiceCreateInput['priceType'] }))}
                  className="input"
                >
                  <option value="fixed">{t('profile.price_type_fixed')}</option>
                  <option value="hourly">{t('profile.price_type_hourly')}</option>
                  <option value="daily">{t('profile.price_type_daily')}</option>
                </select>
              </div>

              <div className="flex items-end">
                <Button onClick={createService} loading={serviceSaving || serviceLoading} className="w-full">
                  {t('profile.add_service')}
                </Button>
              </div>
            </div>

            <div className="mt-6 space-y-3">
              {services.length === 0 && (
                <p className="text-sm text-gray-500 dark:text-gray-400">{t('profile.no_services')}</p>
              )}

              {services.map((service) => (
                <div
                  key={service.id}
                  className="border border-gray-100 dark:border-gray-800 rounded-xl p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-gray-900 dark:text-white">{service.title}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        {service.category?.name ? labelOf(t, service.category) : t('profile.no_category')} • {service.price ? `${Number(service.price).toLocaleString(locale)} XOF` : t('profile.no_price')}
                      </p>
                    </div>
                    <span className={`badge ${service.isActive ? 'badge-green' : 'badge-gray'}`}>
                      {service.isActive ? t('profile.service_active') : t('profile.service_inactive')}
                    </span>
                  </div>

                  {service.description && (
                    <p className="text-sm text-gray-600 dark:text-gray-300">{service.description}</p>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => editService(service)} className="btn-secondary text-xs px-3 py-1.5">
                      {t('common.edit')}
                    </button>
                    <button onClick={() => toggleService(service)} className="btn-secondary text-xs px-3 py-1.5">
                      {service.isActive ? t('profile.deactivate') : t('profile.activate')}
                    </button>
                    <button
                      onClick={() => removeService(service)}
                      className="text-xs px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20"
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      <ServiceEditDialog service={editingService} busy={serviceDialogBusy} error={serviceDialogError}
        onClose={() => setEditingService(null)} onSave={saveService} />
      <ConfirmDialog open={Boolean(deletingService)} onClose={() => setDeletingService(null)} busy={serviceDialogBusy} error={serviceDialogError}
        title={t('profile.delete_service_title')} message={t('profile.delete_service_message', { title: deletingService?.title ?? '' })}
        confirmLabel={t('common.delete')} danger onConfirm={confirmRemoveService} />
    </div>
  );
}
