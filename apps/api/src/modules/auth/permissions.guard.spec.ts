import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { PermissionsGuard } from './permissions.guard';

function ctx(req: any) {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
}

describe('PermissionsGuard', () => {
  let reflector: any;
  let config: any;
  let permissions: any;
  let guard: PermissionsGuard;

  beforeEach(() => {
    reflector = { getAllAndOverride: vi.fn() };
    config = { get: vi.fn().mockReturnValue('true') }; // AUTH_ENABLED=true
    permissions = {
      findLocalUser: vi.fn(),
      getEffectivePermissions: vi.fn(),
    };
    guard = new PermissionsGuard(reflector, config, permissions);
  });

  it('bypasses everything when AUTH_ENABLED=false', async () => {
    config.get.mockReturnValue('false');
    reflector.getAllAndOverride.mockReturnValue(['admin.users.manage']);
    await expect(guard.canActivate(ctx({}))).resolves.toBe(true);
    expect(permissions.findLocalUser).not.toHaveBeenCalled();
  });

  it('allows when no @RequirePermissions metadata is present', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    await expect(guard.canActivate(ctx({ user: { sub: 's' } }))).resolves.toBe(true);
  });

  it('limits the pricing client to its own routes and still checks the property grant', async () => {
    const request = ctx({ user: { sub: 'pricing-worker', rateImportOnly: true }, query: { propertyId: 'p1' } });
    for (const required of [undefined, ['reservations.read'], ['rateplans.import', 'rateplans.manage']]) {
      reflector.getAllAndOverride.mockReturnValue(required);
      await expect(guard.canActivate(request)).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(permissions.findLocalUser).not.toHaveBeenCalled();

    reflector.getAllAndOverride.mockReturnValue(['rateplans.import']);
    permissions.findLocalUser.mockResolvedValue({ id: 'local-worker' });
    permissions.getEffectivePermissions.mockResolvedValue(['rateplans.import.replace']);
    await expect(guard.canActivate(request)).rejects.toBeInstanceOf(ForbiddenException);
    permissions.getEffectivePermissions.mockResolvedValue(['rateplans.import']);
    await expect(guard.canActivate(request)).resolves.toBe(true);
    expect(permissions.getEffectivePermissions).toHaveBeenLastCalledWith('local-worker', 'p1');
  });

  it('allows when the local user has all required permissions', async () => {
    reflector.getAllAndOverride.mockReturnValue(['admin.users.manage']);
    permissions.findLocalUser.mockResolvedValue({ id: 'u1' });
    permissions.getEffectivePermissions.mockResolvedValue(['admin.users.manage', 'rooms.read']);
    const req = { user: { sub: 'kc-1', email: 'a@b.com' }, query: { propertyId: 'p1' } };
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
    expect(permissions.findLocalUser).toHaveBeenCalledWith('kc-1', 'a@b.com');
    expect(permissions.getEffectivePermissions).toHaveBeenCalledWith('u1', 'p1');
  });

  it('forbids when a required permission is missing', async () => {
    reflector.getAllAndOverride.mockReturnValue(['admin.roles.manage']);
    permissions.findLocalUser.mockResolvedValue({ id: 'u1' });
    permissions.getEffectivePermissions.mockResolvedValue(['rooms.read']);
    const req = { user: { sub: 'kc-1' }, query: { propertyId: 'p1' } };
    await expect(guard.canActivate(ctx(req))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('forbids when there is no authenticated user', async () => {
    reflector.getAllAndOverride.mockReturnValue(['admin.users.manage']);
    await expect(guard.canActivate(ctx({ query: { propertyId: 'p1' } }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('forbids when no local user is linked to the login', async () => {
    reflector.getAllAndOverride.mockReturnValue(['admin.users.manage']);
    permissions.findLocalUser.mockResolvedValue(null);
    const req = { user: { sub: 'kc-x' }, query: { propertyId: 'p1' } };
    await expect(guard.canActivate(ctx(req))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('forbids when propertyId is absent (cannot resolve scope)', async () => {
    reflector.getAllAndOverride.mockReturnValue(['admin.users.manage']);
    const req = { user: { sub: 'kc-1' }, query: {} };
    await expect(guard.canActivate(ctx(req))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
