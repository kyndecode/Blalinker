import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Routes, Route, useLocation } from 'react-router-dom';
import { useAuthStore } from './store/authStore';
import { useNetworkStatus } from './hooks/useNetworkStatus';
import { useTranslation } from 'react-i18next';
import api, { refreshAccessToken, shouldLogoutAfterRefreshError, useServerStatus } from './services/api';
import { clearLocalSession, endLocalSession, subscribeAuthSync } from './services/session';
import { flushPendingLogout } from './services/logout';
import RequireAuth from './components/auth/RequireAuth';
import { SessionReadyContext } from './components/auth/SessionReady';

// Layout (chargé immédiatement : présent sur toutes les pages)
import Header from './components/layout/Header';
import Footer from './components/layout/Footer';
import AnnouncementBar from './components/content/AnnouncementBar';
import ScrollManager from './components/layout/ScrollManager';
import MetaManager from './components/layout/MetaManager';
import PageErrorBoundary from './components/common/PageErrorBoundary';
import { WifiOff } from 'lucide-react';

// Accueil (page d'atterrissage) : importé directement. Chargé à la demande, il laissait le pied
// de page sous un repli de 50 vh puis le repoussait à son arrivée (CLS 0,46).
import Home from './pages/Home/Home';

// Autres pages : chargées à la demande (code-splitting) pour alléger le bundle initial.
const Contact         = lazy(() => import('./pages/Contact/Contact'));
const AboutPage       = lazy(() => import('./pages/About/AboutPage'));
const FaqPage         = lazy(() => import('./pages/Help/FaqPage'));
const LegalNoticePage = lazy(() => import('./pages/Legal/LegalNoticePage'));
const PrivacyPage     = lazy(() => import('./pages/Legal/PrivacyPage'));
const TermsPage       = lazy(() => import('./pages/Legal/TermsPage'));
const Login           = lazy(() => import('./pages/Auth/Login'));
const Register        = lazy(() => import('./pages/Auth/Register'));
const VerifyOTP       = lazy(() => import('./pages/Auth/VerifyOTP'));
const ForgotPassword  = lazy(() => import('./pages/Auth/ForgotPassword'));

const Dashboard       = lazy(() => import('./pages/Dashboard/Dashboard'));
const SearchPage      = lazy(() => import('./pages/Search/SearchPage'));
const ProviderProfile = lazy(() => import('./pages/ProviderProfile/ProviderProfile'));
const BookingsList    = lazy(() => import('./pages/Booking/BookingsList'));
const BookingNew      = lazy(() => import('./pages/Booking/BookingNew'));
const BookingDetail   = lazy(() => import('./pages/Booking/BookingDetail'));
const ProfilePage     = lazy(() => import('./pages/Profile/ProfilePage'));
const NotificationsPage = lazy(() => import('./pages/Notifications/NotificationsPage'));
const NotFound        = lazy(() => import('./pages/NotFound/NotFound'));
const ContentPage     = lazy(() => import('./pages/Content/ContentPage'));

/** /signup -> /register, paramètres conservés (ex. ?role=provider). */
function SignupRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/register${search}`} replace />;
}

/** Repli pendant le chargement d'une page : pleine hauteur, le pied de page ne remonte pas. */
function PageFallback() {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen flex items-start justify-center pt-24">
      <div role="status" aria-label={t('common.loading')} className="h-8 w-8 animate-spin rounded-full border-2 border-green-700 border-t-transparent" />
    </div>
  );
}

export default function App() {
  const isOnline = useNetworkStatus();
  const { t }    = useTranslation();
  const accessToken = useAuthStore((state) => state.accessToken);
  const user = useAuthStore((state) => state.user);
  const setTokens = useAuthStore((state) => state.setTokens);
  const setUser = useAuthStore((state) => state.setUser);
  const [authReady, setAuthReady] = useState(false);

  // Déconnexion faite dans un autre onglet : cet onglet se déconnecte aussi (sans rediffuser).
  useEffect(() => subscribeAuthSync(() => clearLocalSession()), []);

  // Déconnexion restée en attente (serveur injoignable au moment du clic) : terminée ici.
  useEffect(() => { void flushPendingLogout(); }, []);
  const serverSlow = useServerStatus((s) => s.slowRequests > 0);

  useEffect(() => {
    let cancelled = false;

    const bootstrapAuth = async () => {
      // Déjà un access token en mémoire, ou jamais connecté → rien à restaurer.
      if (accessToken || !user) {
        if (!cancelled) setAuthReady(true);
        return;
      }

      // Une session a existé (user persisté) : on tente de la restaurer via le
      // cookie HttpOnly du refresh token (envoyé automatiquement par withCredentials).
      try {
        // Renouvellement partagé (une seule requête même si le démarrage est exécuté deux fois
        // ou si une autre requête renouvelle en même temps) : voir refreshAccessToken().
        await refreshAccessToken();
        if (cancelled) return;

        const me = await api.get('/users/me');
        setUser({
          id: me.data.id,
          role: me.data.role,
          email: me.data.email || undefined,
          phone: me.data.phone || undefined,
        });
      } catch (error) {
        // Session refusée (401/403) → déconnexion. Serveur en réveil ou réseau coupé :
        // la session est conservée et sera renouvelée à la prochaine requête.
        if (shouldLogoutAfterRefreshError(error)) endLocalSession();
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    };

    bootstrapAuth();
    return () => {
      cancelled = true;
    };
  }, [accessToken, user, setTokens, setUser]);

  // Plus d'écran bloquant pendant la restauration de la session : en-tête et pages publiques
  // affichés tout de suite ; seules les routes protégées attendent (RequireAuth).
  return (
    <SessionReadyContext.Provider value={authReady}>
    <div className="min-h-screen flex flex-col bg-white dark:bg-gray-950 transition-colors duration-200">
      {/* Bannière hors-ligne */}
      {!isOnline && (
        <div className="offline-banner" role="alert" aria-live="assertive">
          <WifiOff aria-hidden="true" className="mr-2 inline h-4 w-4 align-[-2px]" />{t('offline')}
        </div>
      )}

      <ScrollManager />
      <MetaManager />
      <AnnouncementBar />
      <Header />
      {serverSlow && (
        <div role="status" aria-live="polite" className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
          Le serveur démarre, la réponse peut prendre jusqu’à une minute. Merci de ne pas recliquer.
        </div>
      )}

      <main className={`flex-1 ${!isOnline ? 'mt-10' : ''}`}>
        <PageErrorBoundary>
        <Suspense fallback={<PageFallback />}>
        <Routes>
          {/* Publiques */}
          <Route path="/"             element={<Home />} />
          <Route path="/login"        element={<Login />} />
          <Route path="/register"     element={<Register />} />
          {/* Adresse courante (liens externes, habitudes) : même page que /register. */}
          <Route path="/signup"       element={<SignupRedirect />} />
          <Route path="/verify"       element={<VerifyOTP />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password"  element={<ForgotPassword />} />
          <Route path="/contact"      element={<Contact />} />
          <Route path="/about"        element={<AboutPage />} />
          <Route path="/help"         element={<FaqPage />} />
          <Route path="/legal-notice" element={<LegalNoticePage />} />
          <Route path="/privacy"      element={<PrivacyPage />} />
          <Route path="/terms"        element={<TermsPage />} />
          <Route path="/search"       element={<SearchPage />} />
          <Route path="/provider/:id" element={<ProviderProfile />} />
          <Route path="/page/:slug"   element={<ContentPage />} />

          {/* Authentifiées */}
          <Route path="/dashboard"    element={<RequireAuth><Dashboard /></RequireAuth>} />
          <Route path="/bookings"     element={<RequireAuth><BookingsList /></RequireAuth>} />
          <Route path="/bookings/new" element={<RequireAuth><BookingNew /></RequireAuth>} />
          <Route path="/bookings/:id" element={<RequireAuth><BookingDetail /></RequireAuth>} />
          <Route path="/profile"      element={<RequireAuth><ProfilePage /></RequireAuth>} />
          <Route path="/notifications" element={<RequireAuth><NotificationsPage /></RequireAuth>} />

          {/* 404 : affiche une vraie page plutôt qu'une redirection silencieuse */}
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
        </PageErrorBoundary>
      </main>

      <Footer />
    </div>
    </SessionReadyContext.Provider>
  );
}
