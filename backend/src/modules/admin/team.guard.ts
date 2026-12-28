/**
 * Règles de protection de l'équipe d'administration (aucun accès à la base : fonctions pures,
 * testables et réutilisées par chaque route de l'équipe).
 *
 * 1. Plafond de délégation : hors super-administrateur, on n'accorde que des permissions que
 *    l'on détient soi-même, et on ne modifie, suspend, réinitialise ni supprime un membre qui
 *    a des droits que l'on n'a pas (la déconnexion forcée, sans effet durable, reste permise).
 * 2. Propriétaire (`is_owner`, désigné par lui-même en SQL) : personne d'autre n'agit sur son
 *    compte, pas même la déconnexion forcée. Un déclencheur en base le protège aussi.
 * 3. Super-administrateur contre super-administrateur : seul le propriétaire peut modifier,
 *    suspendre, réinitialiser (mot de passe, MFA) ou supprimer un autre super-administrateur.
 *    Sans propriétaire désigné, aucun ne le peut. La déconnexion forcée reste possible entre
 *    super-administrateurs (réponse à incident). Le contrôleur garde au moins un super-admin actif.
 * 4. Création d'un super-administrateur : réservée au propriétaire dès qu'il est désigné.
 */
import { PERMISSIONS } from '../../config/permissions';

export type TeamAction = 'update' | 'remove' | 'force_logout' | 'reset_password' | 'reset_mfa';

export interface TeamActor {
  id: string;
  role: string;
  permissions?: string[];
  isOwner?: boolean;
}

export interface TeamTarget {
  id: string;
  role: string;
  permissions?: unknown;
  isOwner?: boolean;
}

export interface TeamDenial {
  status: 403;
  body: { error: string; code: string; missing?: string[] };
}

const SUPER_ADMIN_ONLY: TeamDenial = {
  status: 403,
  body: { error: 'Action réservée au super administrateur', code: 'SUPER_ADMIN_ONLY' },
};

function asPermissionList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((p): p is string => typeof p === 'string') : [];
}

/** Permissions demandées que l'auteur ne détient pas (toujours vide pour un super-administrateur). */
export function permissionsNotHeld(actor: TeamActor, granted: string[]): string[] {
  if (actor.role === 'super_admin') return [];
  const held = new Set(actor.permissions ?? []);
  return granted.filter((p) => !held.has(p));
}

/**
 * Refus (ou null) pour l'attribution de permissions, à la création comme à la modification.
 * `admins.manage` et la création d'un super-administrateur restent réservés au super-administrateur.
 */
export function guardGrant(
  actor: TeamActor,
  granted: string[],
  wantsSuperAdmin = false,
  ownerDesignated = false,
): TeamDenial | null {
  if (wantsSuperAdmin && ownerDesignated && !(actor.role === 'super_admin' && actor.isOwner)) {
    return {
      status: 403,
      body: { error: 'Seul le propriétaire de la plateforme peut créer un super administrateur.', code: 'OWNER_ONLY' },
    };
  }
  if (actor.role !== 'super_admin' && (wantsSuperAdmin || granted.includes(PERMISSIONS.ADMINS_MANAGE))) {
    return {
      status: 403,
      body: { error: 'Seul le super administrateur peut accorder ce niveau de droits.', code: 'SUPER_ADMIN_ONLY' },
    };
  }
  const missing = permissionsNotHeld(actor, granted);
  if (missing.length > 0) {
    return {
      status: 403,
      body: {
        error: 'Vous ne pouvez accorder que des permissions que vous détenez vous-même.',
        code: 'PERMISSION_NOT_HELD',
        missing,
      },
    };
  }
  return null;
}

/** Refus (ou null) pour une action sur un membre existant de l'équipe. */
export function guardTeamAction(actor: TeamActor, target: TeamTarget, action: TeamAction): TeamDenial | null {
  if (target.isOwner && actor.id !== target.id) {
    return {
      status: 403,
      body: { error: 'Le compte du propriétaire de la plateforme ne peut être modifié que par lui-même.', code: 'OWNER_PROTECTED' },
    };
  }
  if (target.role === 'super_admin') {
    if (actor.role !== 'super_admin') return SUPER_ADMIN_ONLY;
    if (actor.id !== target.id && action !== 'force_logout' && !actor.isOwner) {
      return {
        status: 403,
        body: {
          error: 'Un super administrateur ne peut pas modifier, suspendre, réinitialiser ni supprimer un autre super administrateur.',
          code: 'SUPER_ADMIN_PROTECTED',
        },
      };
    }
    return null;
  }

  // Membre ordinaire : géré seulement par un auteur qui détient au moins tous ses droits.
  // La déconnexion forcée (sans effet durable) reste ouverte à tout titulaire de « admins.manage ».
  if (action === 'force_logout') return null;
  const missing = permissionsNotHeld(actor, asPermissionList(target.permissions));
  if (missing.length > 0) {
    return {
      status: 403,
      body: {
        error: 'Ce membre a des droits que vous n’avez pas : seul le super administrateur peut le gérer.',
        code: 'TARGET_ABOVE_ACTOR',
      },
    };
  }
  return null;
}
