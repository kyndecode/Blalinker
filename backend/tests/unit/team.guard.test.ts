import { guardGrant, guardTeamAction, permissionsNotHeld } from '../../src/modules/admin/team.guard';

const s1 = { id: 's1', role: 'super_admin' };
const s2 = { id: 's2', role: 'super_admin' };
const manager = { id: 'm', role: 'admin', permissions: ['admins.manage', 'users.read'] };

describe('règles de l\'équipe d\'administration', () => {
  it('plafond : seules les permissions détenues sont accordables (sauf super-admin)', () => {
    expect(permissionsNotHeld(manager, ['users.read', 'settings.manage'])).toEqual(['settings.manage']);
    expect(permissionsNotHeld(s1, ['settings.manage', 'payments.refund'])).toEqual([]);
    expect(guardGrant(manager, ['users.read'])).toBeNull();
    expect(guardGrant(manager, ['settings.manage'])?.body.code).toBe('PERMISSION_NOT_HELD');
  });

  it('« admins.manage » et la création d\'un super-admin restent réservés au super-admin', () => {
    expect(guardGrant(manager, ['admins.manage'])?.body.code).toBe('SUPER_ADMIN_ONLY');
    expect(guardGrant(manager, [], true)?.body.code).toBe('SUPER_ADMIN_ONLY');
    expect(guardGrant(s1, ['admins.manage'], true)).toBeNull();
  });

  it('aucun super-admin n\'agit durablement sur un autre super-admin', () => {
    for (const action of ['update', 'remove', 'reset_password', 'reset_mfa'] as const) {
      expect(guardTeamAction(s2, { id: 's1', role: 'super_admin' }, action)?.body.code).toBe('SUPER_ADMIN_PROTECTED');
      expect(guardTeamAction(manager, { id: 's1', role: 'super_admin' }, action)?.body.code).toBe('SUPER_ADMIN_ONLY');
    }
    // Déconnexion forcée (réponse à incident) : possible entre super-admins, jamais par un admin.
    expect(guardTeamAction(s2, { id: 's1', role: 'super_admin' }, 'force_logout')).toBeNull();
    expect(guardTeamAction(manager, { id: 's1', role: 'super_admin' }, 'force_logout')?.body.code).toBe('SUPER_ADMIN_ONLY');
    // Sur son propre compte, les règles existantes du contrôleur s'appliquent.
    expect(guardTeamAction(s1, { id: 's1', role: 'super_admin' }, 'update')).toBeNull();
  });

  it('membre ordinaire : géré seulement si ses droits sont inclus dans ceux de l\'auteur', () => {
    const above = { id: 'x', role: 'admin', permissions: ['users.read', 'settings.manage'] };
    const peer = { id: 'y', role: 'admin', permissions: ['users.read'] };
    expect(guardTeamAction(manager, above, 'update')?.body.code).toBe('TARGET_ABOVE_ACTOR');
    expect(guardTeamAction(manager, above, 'reset_password')?.body.code).toBe('TARGET_ABOVE_ACTOR');
    expect(guardTeamAction(manager, above, 'force_logout')).toBeNull();
    expect(guardTeamAction(manager, peer, 'remove')).toBeNull();
    expect(guardTeamAction(s1, above, 'remove')).toBeNull();
  });
});
