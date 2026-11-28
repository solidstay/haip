import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { and, eq } from 'drizzle-orm';
import { reservations, bookings, guests, properties, folios } from '@telivityhaip/database';
import { DRIZZLE } from '../../database/database.module';
import { EmailService } from '../agent/guest-comms/email.service';
import type { WebhookPayload } from '../webhook/webhook.service';

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
// Explicit break opportunities survive mail clients that strip wrapping CSS.
// Escape each chunk separately so entities and Unicode code points stay intact.
const wrappable = (value: string) => value.split(/(\s+)/u).map((token) => {
  const points = Array.from(token);
  if (points.length <= 16) return escape(token);
  const chunks: string[] = [];
  for (let i = 0; i < points.length; i += 8) chunks.push(escape(points.slice(i, i + 8).join('')));
  return chunks.join('<wbr>');
}).join('');
/** Opt-in transactional notifications using the existing PMS mail transport. */
@Injectable()
export class BookingEmailListener {
  private readonly logger = new Logger(BookingEmailListener.name);
  constructor(@Inject(DRIZZLE) private readonly db: any, private readonly email: EmailService) {}
  @OnEvent('reservation.created') async created(event: WebhookPayload) { await this.send(event, 'Booking awaiting manual payment', true); }
  @OnEvent('reservation.confirmed') async confirmed(event: WebhookPayload) { await this.send(event, 'Booking confirmed'); }
  @OnEvent('reservation.cancelled') async cancelled(event: WebhookPayload) { await this.send(event, 'Booking cancelled'); }
  @OnEvent('payment.received') async payment(event: WebhookPayload) {
    if (!event.propertyId || typeof event.data['folioId'] !== 'string') return;
    try {
      const [folio] = await this.db.select().from(folios).where(and(eq(folios.id, event.data['folioId']), eq(folios.propertyId, event.propertyId)));
      if (folio?.reservationId) {
        if (event.data['status'] === 'captured' && Number(event.data['amount']) > 0) {
          await this.db.update(reservations).set({ holdExpiresAt: null, updatedAt: new Date() }).where(and(eq(reservations.id, folio.reservationId), eq(reservations.propertyId, event.propertyId), eq(reservations.status, 'pending')));
        }
        await this.send({ ...event, entityId: folio.reservationId }, event.data['status'] === 'authorized' ? 'Card authorization received' : 'Payment recorded');
      }
    } catch { this.logger.warn({ event: 'booking_payment_email_failed', propertyId: event.propertyId }); }
  }
  private async send(event: WebhookPayload, subject: string, manualOnly = false) {
    if (process.env['BOOKING_TRANSACTIONAL_EMAILS'] !== 'true' || !event.propertyId) return;
    try {
      const [row] = await this.db.select({ reservation: reservations, booking: bookings, guest: guests, property: properties }).from(reservations)
        .innerJoin(bookings, eq(bookings.id, reservations.bookingId)).innerJoin(guests, eq(guests.id, reservations.guestId)).innerJoin(properties, eq(properties.id, reservations.propertyId))
        .where(and(eq(reservations.id, event.entityId), eq(reservations.propertyId, event.propertyId)));
      if (!row?.guest.email || row.booking.channelCode !== 'booking_engine' || (manualOnly && !row.reservation.holdExpiresAt)) return;
      const staging = process.env['STRIPE_MODE'] === 'mock' ? 'STAGING: test booking; no real payment.\n\n' : '';
      const text = `${staging}${subject}\n${row.property.name}\n${row.reservation.arrivalDate} to ${row.reservation.departureDate}\n${row.reservation.currencyCode} ${row.reservation.totalAmount}\nConfirmation: ${row.booking.confirmationNumber}\n${row.reservation.holdExpiresAt ? `Unpaid hold expires: ${row.reservation.holdExpiresAt.toISOString()}` : ''}`;
      const detail = (label: string, value: string) => `<tr><td style="padding:8px 0;font-size:14px;line-height:1.5;vertical-align:top;overflow-wrap:anywhere;word-break:break-word"><span style="color:#62626a">${label}</span><br><span style="font-weight:600">${wrappable(value)}</span></td></tr>`;
      const html = `${staging ? `<p style="font-size:14px;line-height:1.6">${escape(staging.trim())}</p>` : ''}
        <h2 style="font-size:20px;line-height:1.4;margin:0 0 18px">${wrappable(row.property.name)}</h2>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f5f5f7" style="width:100%;table-layout:fixed;border-radius:12px"><tr><td style="padding:16px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;table-layout:fixed">
        ${detail('Check-in', row.reservation.arrivalDate)}${detail('Check-out', row.reservation.departureDate)}${detail('Stay total', `${row.reservation.currencyCode} ${row.reservation.totalAmount}`)}${detail('Confirmation', row.booking.confirmationNumber)}
        </table></td></tr></table>
        ${row.reservation.holdExpiresAt ? `<p style="font-size:14px;line-height:1.6;margin:20px 0">Unpaid hold expires: ${escape(row.reservation.holdExpiresAt.toISOString())}</p>` : ''}`;
      await this.email.send({ to: row.guest.email, subject: `${staging ? '[STAGING] ' : ''}${subject}`, text, html });
    } catch { this.logger.warn({ event: 'booking_email_failed', reservationId: event.entityId, propertyId: event.propertyId }); }
  }
}
