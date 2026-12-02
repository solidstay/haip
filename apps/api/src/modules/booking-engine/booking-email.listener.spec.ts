import { afterEach, describe, expect, it, vi } from 'vitest';
import { BookingEmailListener } from './booking-email.listener';
import { publicBookingImage } from './booking-email-content';

afterEach(() => vi.unstubAllEnvs());

function fixture(options: { checkout?: boolean; photo?: string | null; photoAlt?: string; imageFails?: boolean; reference?: string; hold?: Date | null } = {}) {
  const row = {
    guest: { email: 'guest@example.test' },
    property: { id: 'p', name: '<img src=x>', countryCode: 'GB', defaultLanguage: 'en', timezone: 'Europe/London', checkInTime: '15:00', checkOutTime: '11:00' },
    booking: { channelCode: 'booking_engine', confirmationNumber: options.reference ?? 'TEST-123' },
    reservation: { id: 'r', arrivalDate: '2030-01-01', departureDate: '2030-01-03', currencyCode: 'GBP', totalAmount: '100.00', holdExpiresAt: options.hold ?? null },
  };
  const select = vi.fn((columns?: Record<string, unknown>) => {
    if (columns && 'reservation' in columns) {
      const chain: any = { from: () => chain, innerJoin: () => chain, where: async () => [row] };
      return chain;
    }
    const result = 'id' in (columns ?? {}) ? (options.checkout ? [{ id: 'checkout' }] : [])
      : options.photo ? [{ url: options.photo, altText: options.photoAlt ?? null }] : [];
    const chain: any = { from: () => chain, where: () => chain, orderBy: () => chain,
      limit: async () => {
        if (options.imageFails && 'url' in (columns ?? {})) throw new Error('media read unavailable');
        return result;
      } };
    return chain;
  });
  const send = vi.fn().mockResolvedValue({ sent: true });
  return { listener: new BookingEmailListener({ select } as any, { send } as any), send };
}

const event: any = { propertyId: 'p', entityId: 'r', data: {} };

describe('booking mail presentation', () => {
  it('shows the property photo, readable local stay times and real booking details', async () => {
    vi.stubEnv('BOOKING_TRANSACTIONAL_EMAILS', 'true'); vi.stubEnv('STRIPE_MODE', 'live');
    const h = fixture({ photo: 'https://media.example.test/property.jpg?size=large&v=1', photoAlt: 'Real room & balcony' });
    await h.listener.confirmed(event); await h.listener.cancelled(event);
    expect(h.send.mock.calls.map(c => c[0].subject)).toEqual(['Booking confirmed', 'Booking cancelled']);
    const m = h.send.mock.calls[0][0];
    expect(m.html).toContain('src="https://media.example.test/property.jpg?size=large&amp;v=1"');
    expect(m.html).toContain('alt="Real room &amp; balcony"');
    expect(m.html).toContain('Tuesday, 1 January 2030');
    expect(m.html).toContain('3:00 pm');
    expect(m.html).toContain('11:00 am');
    for (const value of ['£100.00', 'TEST-123']) { expect(m.html).toContain(value); expect(m.text).toContain(value); }
    expect(m.html).toContain('&lt;img src=x&gt;'); expect(m.html).not.toContain('<img src=x>');
    expect(m.text).toContain('Your stay is confirmed.');
    expect(h.send.mock.calls[1][0].text).toContain('These dates are no longer reserved.');
  });

  it('wraps long references safely and omits unavailable or unsafe photos', async () => {
    vi.stubEnv('BOOKING_TRANSACTIONAL_EMAILS', 'true'); vi.stubEnv('STRIPE_MODE', 'live');
    const reference = 'REF-' + 'X'.repeat(64) + '<>&"\'😀';
    const h = fixture({ reference, photo: 'javascript:alert(1)' });
    await h.listener.confirmed(event);
    const m = h.send.mock.calls[0][0];
    expect(m.text).toContain(`Booking reference: ${reference}`);
    expect(m.html).toContain('<wbr>');
    expect(m.html.replaceAll('<wbr>', '')).toContain('REF-' + 'X'.repeat(64) + '&lt;&gt;&amp;&quot;&#39;😀');
    expect(m.html).not.toContain('<img');
    expect(m.html).not.toContain('�');
    expect(publicBookingImage('http://media.example.test/photo.jpg')).toBeNull();
    const missing = fixture({ imageFails: true });
    await missing.listener.confirmed(event);
    expect(missing.send).toHaveBeenCalledOnce();
    expect(missing.send.mock.calls[0][0].html).not.toContain('<img');
  });

  it('uses a property-local human deadline for manual holds but sends no manual email for Card Checkout', async () => {
    vi.stubEnv('BOOKING_TRANSACTIONAL_EMAILS', 'true'); vi.stubEnv('STRIPE_MODE', 'mock');
    const noHold = fixture(); await noHold.listener.created(event); expect(noHold.send).not.toHaveBeenCalled();
    const hold = new Date('2030-07-01T12:00:00Z');
    const card = fixture({ hold, checkout: true }); await card.listener.created(event); expect(card.send).not.toHaveBeenCalled();
    const manual = fixture({ hold }); await manual.listener.created(event);
    const m = manual.send.mock.calls[0][0];
    expect(m.subject).toBe('[STAGING] Booking awaiting manual payment');
    expect(m.html).toContain('Unpaid hold ends:');
    expect(m.text).toContain('BST');
    expect(m.text).not.toContain('2030-07-01T12:00:00');
    expect(m.html).toContain('no real payment');
    await manual.listener.cancelled(event);
    expect(manual.send.mock.calls[1][0].text).not.toContain('Unpaid hold ends');
  });
});
