import { useEffect, useState } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAdminAuthStore } from './store/adminAuthStore';
import { isRedirectingToLogin, restoreAdminSession } from './services/api';
import AdminLayout  from './components/AdminLayout';
import Login        from './pages/Login';
import Dashboard    from './pages/Dashboard';
import Users        from './pages/Users';
import Providers    from './pages/Providers';
import Bookings     from './pages/Bookings';
import Transactions from './pages/Transactions';
import Reviews      from './pages/Reviews';
import Reports      from './pages/Reports';
import Categories   from './pages/Categories';
import Contacts     from './pages/Contacts';
import Team         from './pages/Team';
import AuditLog     from './pages/AuditLog';
import Payouts      from './pages/Payouts';
import Security     from './pages/Security';
import Pages        from './pages/content/Pages';
import Faq          from './pages/content/Faq';
import Announcements from './pages/content/Announcements';
import Media        from './pages/content/Media';
import Settings     from './pages/settings/Settings';
import Countries    from './pages/settings/Countries';

export function RequireAdmin({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAdminAuthStore((s) => s.isAuthenticated);
  const user = useAdminAuthStore((s) => s.user);
  // Jeton d'accès gardé en mémoire seulement : après un rechargement, il est redemandé par le
  // cookie HttpOnly avant d'afficher les pages (aucune requête partie sans jeton).
  const [restoring, setRestoring] = useState(() => Boolean(user && !useAdminAuthStore.getState().accessToken));
  useEffect(() => {
    if (!restoring) return;
    let active = true;
    void restoreAdminSession().finally(() => { if (active) setRestoring(false); });
    return () => { active = false; };
  }, [restoring]);

  // Fin de session imposée : la page se recharge sur /login (avec son explication) ; rien à afficher d'ici là.
  if (!isAuthenticated || !user) return isRedirectingToLogin() ? null : <Navigate to="/login" replace />;
  if (!['admin', 'super_admin'].includes(user.role)) return <Navigate to="/login" replace />;
  if (restoring) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 dark:bg-[#0f1829]">
        <p role="status" className="text-sm text-gray-500 dark:text-gray-400">Chargement de la session…</p>
      </div>
    );
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      <Route path="/" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
        <Route index                element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard"    element={<Dashboard />} />
        <Route path="users"        element={<Users />} />
        <Route path="providers"    element={<Providers />} />
        <Route path="bookings"     element={<Bookings />} />
        <Route path="transactions" element={<Transactions />} />
        <Route path="payouts"      element={<Payouts />} />
        <Route path="reviews"      element={<Reviews />} />
        <Route path="reports"      element={<Reports />} />
        <Route path="contacts"     element={<Contacts />} />
        <Route path="categories"   element={<Categories />} />
        <Route path="team"         element={<Team />} />
        <Route path="audit"        element={<AuditLog />} />
        <Route path="securite"     element={<Security />} />
        <Route path="content/pages"         element={<Pages />} />
        <Route path="content/faq"           element={<Faq />} />
        <Route path="content/announcements" element={<Announcements />} />
        <Route path="content/media"         element={<Media />} />
        <Route path="settings"     element={<Settings />} />
        <Route path="countries"    element={<Countries />} />
        <Route path="*"            element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  );
}
