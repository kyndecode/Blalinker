/**
 * RBAC multi-admin : propriétaire protégé et rôles demandés (OPS_MANAGER, SUPPORT, MODERATOR).
 */
import { guardGrant, guardTeamAction } from '../../src/modules/admin/team.guard';
import { ROLE_PRESETS, ROLE_LABELS, TEAM_MAIN_PRESETS, PERMISSIONS } from '../../src/config/permissions';

const owner = { id: 'o', role: 'super_admin', isOwner: true };
const s2 = { id: 's2', role: 'super_admin' };
const manager = { id: 'm', role: 'admin', permissions: ['admins.manage', 'users.read'] };
const ownerTarget = { id: 'o', role: 'super_admin', isOwner: true };

describe('propriétaire de la plateforme', () => {
  it('intouchable par tout autre membre, y compris la déconnexion forcée', () => {
    for (const action of ['update', 'remove', 'reset_password', 'reset_mfa', 'force_logout'] as const) {
      expect(guardTeamAction(s2, ownerTarget, action)?.body.code).toBe('OWNER_PROTECTED');
      expect(guardTeamAction(manager, ownerTarget, action)?.body.code).toBe('OWNER_PROTECTED');
    }
    expect(guardTeamAction(owner, ownerTarget, 'update')).toBeNull();
  });

  it('seul le propriétaire agit sur un autre super-administrateur', () => {
    for (const action of ['update', 'remove', 'reset_password', 'reset_mfa'] as const) {
      expect(guardTeamAction(owner, { id: 's2', role: 'super_admin' }, action)).toBeNull();
      expect(guardTeamAction(s2, { id: 's3', role: 'super_admin' }, action)?.body.code).toBe('SUPER_ADMIN_PROTECTED');
    }
  });

  it('création d\'un super-administrateur : propriétaire seulement, dès qu\'il est désigné', () => {
    expect(guardGrant(s2, [], true, true)?.body.code).toBe('OWNER_ONLY');
    expect(guardGrant(owner, [], true, true)).toBeNull();
    // Aucun propriétaire désigné : comportement inchangé (super-administrateur).
    expect(guardGrant(s2, [], true, false)).toBeNull();
  });
});

describe('rôles de l\'équipe', () => {
  it('OPS_MANAGER = prédéfini ops_manager, sans droits réservés au super-administrateur', () => {
    const ops = ROLE_PRESETS.ops_manager;
    expect(ops).toEqual(expect.arrayContaining([
      PERMISSIONS.USERS_READ, PERMISSIONS.USERS_SUSPEND, PERMISSIONS.PROVIDERS_VERIFY, PERMISSIONS.BOOKINGS_READ,
      PERMISSIONS.REVIEWS_MODERATE, PERMISSIONS.REPORTS_HANDLE, PERMISSIONS.CONTACTS_HANDLE, PERMISSIONS.AUDIT_READ,
    ]));
    for (const reserved of [PERMISSIONS.ADMINS_MANAGE, PERMISSIONS.PAYMENTS_REFUND, PERMISSIONS.SETTINGS_MANAGE]) {
      expect(ops).not.toContain(reserved);
    }
    expect(ROLE_LABELS.ops_manager).toBe('Responsable des opérations');
  });

  it('les trois rôles principaux sont proposés en premier : ops_manager, support_manager, moderator', () => {
    expect(TEAM_MAIN_PRESETS).toEqual(['ops_manager', 'support_manager', 'moderator']);
    for (const key of TEAM_MAIN_PRESETS) expect(ROLE_PRESETS[key]).toBeDefined();
  });
});
