/**
 * Révocation immédiate des jetons d'accès (A-D13, 2026-12-27).
 *
 * Un jeton d'accès vit 15 minutes. Auparavant, fermer les sessions d'un compte (déconnexion
 * forcée, suspension, bannissement, membre retiré, mot de passe réinitialisé, vol de jeton
 * détecté) n'empêchait que le RENOUVELLEMENT : le jeton d'accès déjà délivré restait accepté
 * jusqu'à 15 minutes. Désormais chaque requête authentifiée (et chaque connexion temps réel)
 * vérifie que la session du jeton existe encore.
 *
 * Tolérance : un renouvellement remplace la session (rotation). Le jeton d'accès précédent reste
 * accepté pendant la fenêtre de rejeu (30 s) À CONDITION que la session issue de la rotation soit
 * encore ouverte : les requêtes parties juste avant un renouvellement ne sont pas rejetées, mais
 * une déconnexion ou une révocation pendant cette fenêtre ferme aussi la session suivante, donc
 * le jeton précédent est refusé.
 */
import { prisma } from '../config/database';
import { redis } from '../config/redis';
import { decrypt } from './encryption.util';
import { verifyRefreshToken } from './jwt.util';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Clé Redis du résultat d'une rotation récente (écrite par AuthService.refreshTokens). */
export const rotationReplayKey = (sessionId: string) => `refresh:replay:${sessionId}`;

/**
 * Session issue de la rotation récente (moins de 30 s) de `sessionId`, ou null.
 * Redis indisponible ou entrée illisible : null (comportement strict).
 */
export async function rotationSuccessor(sessionId: string, userId: string): Promise<string | null> {
  try {
    const stored = await redis.get(rotationReplayKey(sessionId));
    if (!stored) return null;
    const entry = JSON.parse(decrypt(stored)) as { tokens: { refreshToken: string } };
    const successor = verifyRefreshToken(entry.tokens.refreshToken);
    return successor.userId === userId ? successor.sessionId : null;
  } catch {
    return null;
  }
}

async function sessionExists(userId: string, sessionId: string): Promise<boolean> {
  if (!UUID_RE.test(sessionId)) return false;
  const session = await prisma.userSession.findFirst({ where: { id: sessionId, userId }, select: { id: true } });
  return Boolean(session);
}

/** La session à laquelle appartient le jeton d'accès est-elle encore ouverte ? */
export async function isAccessSessionActive(userId: string, sessionId: string): Promise<boolean> {
  if (await sessionExists(userId, sessionId)) return true;
  const successor = await rotationSuccessor(sessionId, userId);
  return successor ? sessionExists(userId, successor) : false;
}
