/*
 * Thème de l'administration appliqué AVANT le premier affichage (aucun flash au chargement).
 * Préférence : localStorage « bla_admin_theme » = "light" ou "dark". Absente, invalide ou
 * stockage indisponible : mode sombre (défaut historique de l'administration).
 * Fichier externe chargé de façon synchrone dans <head> : autorisé par la CSP « script-src 'self' »
 * (un script en ligne serait bloqué). Garder ce fichier minimal et sans dépendance.
 */
(function () {
  var theme = 'dark';
  try {
    if (window.localStorage.getItem('bla_admin_theme') === 'light') theme = 'light';
  } catch (e) {
    theme = 'dark';
  }
  var root = document.documentElement;
  if (theme === 'dark') root.classList.add('dark');
  else root.classList.remove('dark');
  root.style.colorScheme = theme;
})();
