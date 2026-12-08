import { describe, expect, it, vi } from 'vitest';
import { StaffNotificationService } from './staff-notification.service';

describe('idempotent staff notifications', () => {
  it('creates and broadcasts one notification for repeated delivery of the same incident', async () => {
    const incident = { id:'incident', propertyId:'property', type:'pricing_sync_overdue', title:'Overdue', message:'Review pricing.' };
    const returning = vi.fn().mockResolvedValueOnce([incident]).mockResolvedValueOnce([]);
    const onConflictDoNothing = vi.fn().mockReturnValue({returning});
    const values = vi.fn().mockReturnValue({onConflictDoNothing});
    const emit = vi.fn();
    const broadcastStaffNotification = vi.fn();
    const service = new StaffNotificationService({insert: () => ({values})}, {emit} as never, {broadcastStaffNotification} as never);
    expect(await service.create(incident)).toEqual(incident);
    expect(await service.create(incident)).toBeNull();
    expect(values).toHaveBeenCalledWith(expect.objectContaining({id:incident.id,propertyId:incident.propertyId}));
    expect(emit).toHaveBeenCalledTimes(1);
    expect(broadcastStaffNotification).toHaveBeenCalledTimes(1);
  });
});
