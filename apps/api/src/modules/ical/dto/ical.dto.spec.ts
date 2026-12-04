import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreateIcalFeedDto, UpdateIcalFeedDto } from './ical.dto';

describe.each([CreateIcalFeedDto, UpdateIcalFeedDto])('%s export option validation', Dto => {
  it.each([undefined, 'all_busy', 'booked_only', null, '', 'unknown'])('validates %s', async exportMode => {
    const errors = await validate(Object.assign(new Dto(), { exportMode }));
    expect(errors.some(error => error.property === 'exportMode')).toBe(![undefined, 'all_busy', 'booked_only'].includes(exportMode as any));
  });
});
