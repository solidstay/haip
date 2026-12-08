import { afterEach, describe, expect, it, vi } from 'vitest';
import { PricingConnectionController } from './pricing-connection.controller';

const ids = ['20000001-0000-4000-a000-000000000001', '20000001-0000-4000-a000-000000000002'];
const staff = { sub:'staff', email:'staff@example.test', name:'Staff', roles:['admin'] };
afterEach(() => {vi.unstubAllEnvs(); vi.unstubAllGlobals();});
function setup(grants: string[][]) {
  vi.stubEnv('PRICING_ADMIN_URL', 'http://pricing.internal');
  vi.stubEnv('PRICING_ADMIN_TOKEN', 'test-credential');
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({propertyIds: ids, provider:'Demo'})).mockResolvedValueOnce(Response.json({enabled:true}));
  vi.stubGlobal('fetch', fetcher);
  const permissions = {findLocalUser: async () => ({id:'staff'}), getEffectivePermissions: async (_: string, id: string) => grants[ids.indexOf(id)]};
  return {controller:new PricingConnectionController(permissions as any), fetcher};
}
describe('portfolio pricing administration', () => {
  it('requires both grants at every participating property before forwarding an action', async () => {
    const {controller,fetcher}=setup([['settings.manage','rateplans.manage'],['settings.manage']]);
    await expect(controller.update('enable',{},staff)).rejects.toMatchObject({status:403});
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('forwards only a supported action with the authenticated actor', async () => {
    const {controller, fetcher}=setup(ids.map(()=>['settings.manage','rateplans.manage']));
    await expect(controller.update('anything',{},staff)).rejects.toMatchObject({status:404});
    await expect(controller.update('check',{version:2},staff)).resolves.toEqual({enabled:true});
    expect(fetcher.mock.calls[1][1].headers['x-staff-sub']).toBe(staff.sub);
  });
  it('does not disclose the provider to other staff', async () => {
    const {controller,fetcher}=setup([]);
    expect(await controller.access({...staff,roles:[]})).toEqual({available:false});
    expect(fetcher).not.toHaveBeenCalled();
  });
});
