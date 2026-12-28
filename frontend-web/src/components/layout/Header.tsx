import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { LogIn } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import api from '../../services/api';
import { logout as logoutSession } from '../../services/logout';
import { setFlashNotice } from '../../utils/flashNotice';
import Logo from '../common/Logo';
import NotificationBell from '../notifications/NotificationBell';

const LANGUAGES = [
  { code: 'fr', shortLabel: 'FR', label: 'Français' },
  { code: 'en', shortLabel: 'EN', label: 'English' },
];

function useClickOutside(ref: React.RefObject<HTMLElement>, cb: () => void) {
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) cb();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [ref, cb]);
}

export default function Header() {
  const { t, i18n }    = useTranslation();
  const { isAuthenticated, user } = useAuthStore();
  const { isDark, toggle: toggleTheme }   = useThemeStore();
  const navigate   = useNavigate();
  const location   = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const [query, setQuery]       = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null!);
  const searchRef   = useRef<HTMLDivElement>(null!);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  useClickOutside(userMenuRef, () => setUserMenu(false));
  useClickOutside(searchRef,   () => setSearchOpen(false));

  // Menu mobile (UX-04) : focus sur le premier lien à l'ouverture ; Échap ferme et rend le
  // focus au bouton ; changement de page : menu fermé.
  useEffect(() => {
    if (!menuOpen) return undefined;
    mobileMenuRef.current?.querySelector<HTMLElement>('a[href]')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  /**
   * Déconnexion : interface mise à jour immédiatement (session locale effacée, cache vidé,
   * autres onglets prévenus), fermeture côté serveur en arrière-plan (renvoyée au prochain
   * chargement si l'API ne répond pas). Retour à la connexion avec une confirmation.
   */
  const handleLogout = () => {
    setUserMenu(false);
    setMenuOpen(false);
    // Message transmis par sessionStorage : le garde de la page privée en cours redirige aussi
    // vers /login (sans état de navigation), et l'emporterait sur un message passé en « state ».
    setFlashNotice(t('auth.logged_out'));
    navigate('/login', { replace: true });
    void logoutSession();
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) navigate(`/search?q=${encodeURIComponent(query.trim())}`);
    setSearchOpen(false);
    setQuery('');
  };

  const changeLang = (code: string) => {
    i18n.changeLanguage(code);
    localStorage.setItem('bla_lang', code);
  };
  const languageCode = (i18n.resolvedLanguage || i18n.language || 'fr').split('-')[0];

  const isActive = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);
  const loginCurrent = location.pathname === '/login' ? 'page' as const : undefined;

  const navLinks = [
    { to: '/',        label: t('nav.home')   },
    { to: '/search',  label: t('nav.search') },
    { to: '/about',   label: t('nav.about') },
    { to: '/contact', label: t('nav.contact') },
    ...(isAuthenticated ? [{ to: '/dashboard', label: t('nav.dashboard') }] : []),
  ];

  // Identité affichée : profil du compte connecté (jamais rien hors session).
  const { data: me } = useQuery({
    queryKey: ['session-me'],
    queryFn: () => api.get('/users/me').then((r) => r.data as {
      firstName?: string; lastName?: string; email?: string; phone?: string; avatarUrl?: string;
    }),
    enabled: isAuthenticated,
    staleTime: 5 * 60_000,
  });
  const fullName = [me?.firstName, me?.lastName].filter(Boolean).join(' ').trim();
  const contactLine = me?.email || me?.phone || user?.email || user?.phone || '';
  const initial = (me?.firstName || contactLine || t('nav.my_account')).slice(0, 1).toUpperCase();
  const avatar = me?.avatarUrl
    ? <img src={me.avatarUrl} alt="" className="w-8 h-8 rounded-full object-cover shrink-0" />
    : (
      <span className="w-8 h-8 rounded-full bg-green-700 flex items-center justify-center text-white text-sm font-bold shrink-0" aria-hidden="true">
        {initial}
      </span>
    );

  return (
    <header className="sticky top-0 z-50 bg-[#1a2744] shadow-lg transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-4">

          {/* Logo */}
          <Link to="/" className="tap flex-shrink-0" onClick={() => setMenuOpen(false)}>
            <Logo size="sm" variant="white" />
          </Link>

          {/* Navigation : Desktop */}
          <nav className="hidden lg:flex items-center gap-1 flex-1 justify-center">
            {navLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className={`px-3 xl:px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive(link.to)
                    ? 'bg-white/15 text-white'
                    : 'text-white/70 hover:text-white hover:bg-white/10'
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          {/* Actions : Desktop */}
          <div className="hidden lg:flex items-center gap-2" data-testid="header-desktop-actions">

            {/* Recherche rapide */}
            <div className="relative" ref={searchRef}>
              <button
                onClick={() => setSearchOpen(!searchOpen)}
                className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors"
                aria-label={t('search.title')}
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </button>
              {searchOpen && (
                <form onSubmit={handleSearch} className="absolute right-0 top-11 w-72 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-2xl p-3 flex gap-2">
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('search.placeholder')}
                    className="flex-1 px-3 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-green-500"
                  />
                  <button type="submit" className="px-3 py-2 bg-green-700 text-white rounded-lg text-sm font-medium hover:bg-green-800">{t('common.ok')}</button>
                </form>
              )}
            </div>

            {/* Dark mode */}
            <button
              onClick={toggleTheme}
              className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors"
              aria-label={isDark ? t('theme.light') : t('theme.dark')}
            >
              {isDark
                ? <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707m12.728 0l-.707-.707M6.343 6.343l-.707-.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>
                : <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>
              }
            </button>

            {/* Langue */}
            <select
              value={languageCode}
              onChange={(e) => changeLang(e.target.value)}
              className="text-xs border border-white/20 rounded-lg bg-white/10 text-white/80 px-2 py-1.5 cursor-pointer focus:outline-none"
              aria-label={t('common.language')}
            >
              {/* Libellé court dans l'en-tête (place limitée entre 1024 et 1280 px) ; nom complet au survol. */}
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} title={l.label} className="text-gray-900 bg-white">
                  {l.shortLabel}
                </option>
              ))}
            </select>

            {/* Auth */}
            {isAuthenticated ? (
              <div className="flex items-center gap-2">
                <NotificationBell />
                {/* Avatar + nom */}
                <div className="relative" ref={userMenuRef}>
                  <button
                    onClick={() => setUserMenu(!userMenu)}
                    aria-haspopup="menu"
                    aria-expanded={userMenu}
                    className="flex items-center gap-2 px-2 xl:px-3 py-1.5 rounded-xl hover:bg-white/10 transition-colors"
                  >
                    {avatar}
                    <span className="text-sm font-medium text-white/90 whitespace-nowrap">{t('nav.my_account')}</span>
                    <svg className={`w-4 h-4 text-white/50 transition-transform ${userMenu ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {userMenu && (
                    <div className="absolute right-0 top-12 w-52 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-2xl py-1.5 z-50">
                      {(fullName || contactLine) && (
                        <div className="px-4 py-2.5 border-b border-gray-100 dark:border-gray-700" data-testid="account-identity">
                          <p className="text-xs text-gray-500 dark:text-gray-400">{t('auth.logged_as')}</p>
                          {fullName && <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{fullName}</p>}
                          {contactLine && <p className="text-xs text-gray-600 dark:text-gray-300 truncate">{contactLine}</p>}
                        </div>
                      )}
                      <Link to="/dashboard" onClick={() => setUserMenu(false)} className="flex items-center gap-2.5 px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-green-50 dark:hover:bg-green-800/10 hover:text-green-700 dark:hover:text-green-400 transition-colors">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7h18M3 12h18M3 17h18"/></svg>
                        {t('nav.dashboard')}
                      </Link>
                      <Link to="/profile" onClick={() => setUserMenu(false)} className="flex items-center gap-2.5 px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-green-50 dark:hover:bg-green-800/10 hover:text-green-700 dark:hover:text-green-400 transition-colors">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg>
                        {t('nav.profile')}
                      </Link>
                      <div className="border-t border-gray-100 dark:border-gray-700 mt-1 pt-1">
                        <button onClick={handleLogout} className="flex items-center gap-2.5 w-full px-4 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/></svg>
                          {t('nav.logout')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

              </div>
            ) : (
              // Un seul bouton hors connexion : « Créer un compte » est proposé sur la page de connexion.
              <Link to="/login" aria-current={loginCurrent} className="inline-flex items-center gap-2 px-4 py-2 bg-green-700 hover:bg-green-800 text-white text-sm font-semibold rounded-lg whitespace-nowrap transition-colors shadow-sm">
                <LogIn aria-hidden="true" className="h-4 w-4" />
                {t('auth.login')}
              </Link>
            )}
          </div>

          {/* Mobile : droite */}
          <div className="flex lg:hidden items-center gap-1.5 sm:gap-2" data-testid="header-mobile-actions">
            {isAuthenticated && <NotificationBell variant="mobile" />}
            {isAuthenticated && avatar}
            <button
              onClick={toggleTheme}
              className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
              aria-label={isDark ? t('theme.light') : t('theme.dark')}
            >
              {isDark
                ? <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707m12.728 0l-.707-.707M6.343 6.343l-.707-.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>
                : <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>
              }
            </button>
            {!isAuthenticated && (
              // Libellé court (« Connexion ») et icône dès 390 px : la barre tient sans chevauchement dès 360 px.
              <Link to="/login" aria-current={loginCurrent} className="tap inline-flex items-center gap-1.5 px-2.5 min-[390px]:px-3 py-1.5 bg-green-700 hover:bg-green-800 text-white text-sm font-semibold rounded-lg whitespace-nowrap">
                <LogIn aria-hidden="true" className="hidden min-[390px]:block h-4 w-4" />
                {t('nav.login_short')}
              </Link>
            )}
            <button
              ref={menuButtonRef}
              className="p-2 rounded-lg text-white/70 hover:bg-white/10"
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label={t('common.menu')}
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                {menuOpen
                  ? <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  : <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />}
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Menu mobile : toujours présent (cible d'aria-controls), masqué quand il est fermé. */}
      <div id="mobile-menu" ref={mobileMenuRef} hidden={!menuOpen} className="lg:hidden border-t border-white/10 bg-[#1a2744] px-4 py-3 space-y-1">
        {menuOpen && (<>
          {/* Recherche mobile */}
          <form onSubmit={handleSearch} className="flex gap-2 mb-3">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('search.placeholder')}
              className="flex-1 px-3 py-2 text-sm bg-white/10 border border-white/20 rounded-lg text-white placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-green-500"
            />
            <button type="submit" className="px-4 py-2 bg-green-700 text-white text-sm font-medium rounded-lg">
              {t('home.search_btn')}
            </button>
          </form>

          <nav aria-label={t('common.menu')} className="space-y-1">
          {navLinks.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              aria-current={isActive(link.to) ? 'page' : undefined}
              onClick={() => setMenuOpen(false)}
              className={`flex min-h-11 items-center px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                isActive(link.to)
                  ? 'bg-white/15 text-white'
                  : 'text-white/70 hover:bg-white/10 hover:text-white'
              }`}
            >
              {link.label}
            </Link>
          ))}
          </nav>

          {isAuthenticated ? (
            <>
              {(fullName || contactLine) && (
                <div className="px-3 pt-2 pb-1 border-t border-white/10 mt-2">
                  <p className="text-xs text-white/60">{t('auth.logged_as')}</p>
                  <p className="text-sm font-medium text-white truncate">{fullName || contactLine}</p>
                </div>
              )}
              <Link to="/profile" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center px-3 py-2 rounded-lg text-sm text-white/70 hover:bg-white/10 hover:text-white">{t('nav.profile')}</Link>
              <button onClick={handleLogout} className="block w-full text-left px-3 py-2 rounded-lg text-sm text-red-400 hover:bg-red-500/10">{t('nav.logout')}</button>
            </>
          ) : (
            <div className="pt-2">
              <Link to="/login" aria-current={loginCurrent} onClick={() => setMenuOpen(false)} className="flex w-full min-h-11 items-center justify-center gap-2 py-2 bg-green-700 hover:bg-green-800 text-white rounded-lg text-sm font-semibold">
                <LogIn aria-hidden="true" className="h-4 w-4" />
                {t('auth.login')}
              </Link>
            </div>
          )}

          {/* Langue mobile */}
          <div className="flex gap-2 pt-2">
            {LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                lang={l.code}
                aria-pressed={languageCode === l.code}
                aria-label={l.label}
                onClick={() => changeLang(l.code)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  languageCode === l.code ? 'bg-green-700 text-white' : 'bg-white/10 text-white/60'
                }`}
              >
                {l.shortLabel}
              </button>
            ))}
          </div>
        </>)}
      </div>
    </header>
  );
}

