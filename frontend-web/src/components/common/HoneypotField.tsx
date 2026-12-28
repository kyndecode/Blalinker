import { forwardRef, type InputHTMLAttributes } from 'react';

/**
 * Champ piège anti-robot « website » (inscription, contact). Invisible pour les humains : hors
 * écran (pas display:none, que certains robots repèrent), hors tabulation, ignoré des lecteurs
 * d'écran, sans saisie automatique. Toujours envoyé : vide pour un humain ; rempli, la demande
 * est ignorée silencieusement par le serveur.
 */
export const HoneypotField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  (props, ref) => (
    <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', top: 'auto', width: 1, height: 1, overflow: 'hidden' }}>
      <input ref={ref} type="text" tabIndex={-1} autoComplete="off" {...props} name="website" />
    </div>
  ),
);
HoneypotField.displayName = 'HoneypotField';
