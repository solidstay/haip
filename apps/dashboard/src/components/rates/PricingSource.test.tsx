import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import PricingSource, { roomPrice, sourceName, updateOverdue } from './PricingSource';
import { stayRules } from './RatePlanCalendar';

describe('staff pricing', () => {
  const plan = { importSource: 'provider:room:private-key-id', importStatus: { checkedAt:'2026-03-01T10:00:00Z', from:'2026-03-01', through:'2026-05-29', providerName:'Pricing service', listingName:'One-bedroom suite', intervalMinutes:360 } };
  it('shows the provider, listing and actual successful sync, including overdue checks', () => {
    expect(updateOverdue(plan,Date.parse('2026-03-01T16:01:00Z'))).toBe(false);
    expect(updateOverdue(plan,Date.parse('2026-03-01T16:16:00Z'))).toBe(true);
    render(<PricingSource plan={plan}/>);
    expect(screen.getByText('Pricing service connection')).toBeInTheDocument();
    expect(screen.getByText(/One-bedroom suite/)).toBeInTheDocument();
    expect(screen.getByText('Last successful sync')).toBeInTheDocument();
    expect(screen.queryByText(/private-key-id/)).not.toBeInTheDocument();
    expect(sourceName({})).toBe('Managed in PMS');
  });
  it('formats money with its currency and describes only applicable stay rules', () => {
    expect(roomPrice(69,'GBP')).toContain('£69');
    expect(stayRules([{minLos:1},{minLos:2,maxLos:4,closedToArrival:true}])).toEqual({ minimum:'2 nights', other:['Maximum 4 nights','No check-in'] });
    expect(stayRules([]).minimum).toBe('1 night');
  });
});
