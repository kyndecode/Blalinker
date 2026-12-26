import type { Request, Response, NextFunction } from 'express';
import { logger } from '../config/logger';

/**
 * Champ piège anti-robot (0 €) : le site l'ajoute caché aux humains (hors écran, sans
 * tabulation, sans saisie automatique). Un robot qui remplit tous les champs le remplit aussi :
 * la requête est alors ignorée avec une réponse neutre identique à un succès (le robot ne
 * peut pas savoir qu'il a été repéré). Journal sans aucune donnée personnelle.
 */
export const HONEYPOT_FIELD = 'website';

export function honeypot(respond: (req: Request, res: Response) => unknown) {
  return (req: Request, res: Response, next: NextFunction) => {
    const value = (req.body as Record<string, unknown> | undefined)?.[HONEYPOT_FIELD];
    const filled = value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === '');
    if (!filled) return next();
    logger.warn('Champ piège rempli : requête ignorée', { route: `${req.baseUrl}${req.path}`, requestId: req.id });
    return respond(req, res);
  };
}
