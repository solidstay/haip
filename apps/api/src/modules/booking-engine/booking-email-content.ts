type Property = {
  name: string;
  countryCode: string;
  defaultLanguage: string;
  timezone: string;
  checkInTime: string;
  checkOutTime: string;
};

type Stay = {
  arrivalDate: string;
  departureDate: string;
  currencyCode: string;
  totalAmount: string;
  holdExpiresAt: Date | null;
};

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char] ?? char);

// Some mail clients ignore CSS word wrapping. Keep long references intact in
// text while adding HTML break opportunities between escaped Unicode chunks.
const wrappable = (value: string) => value.split(/(\s+)/u).map((token) => {
  const points = Array.from(token);
  if (points.length <= 16) return escape(token);
  const chunks: string[] = [];
  for (let i = 0; i < points.length; i += 8) chunks.push(escape(points.slice(i, i + 8).join('')));
  return chunks.join('<wbr>');
}).join('');

function localeFor(property: Property) {
  const candidate = property.defaultLanguage.includes('-')
    ? property.defaultLanguage
    : `${property.defaultLanguage}-${property.countryCode}`;
  try { return Intl.getCanonicalLocales(candidate)[0] ?? 'en-GB'; }
  catch { return 'en-GB'; }
}

function stayDate(value: string, locale: string) {
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(Date.UTC(year!, month! - 1, day!, 12)));
}

function localClock(value: string, locale: string) {
  const [hour, minute] = value.split(':').map(Number);
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC',
  }).format(new Date(Date.UTC(2020, 0, 1, hour!, minute!))).replace(/\u202f/g, ' ');
}

function holdDeadline(value: Date, locale: string, timezone: string) {
  const options: Intl.DateTimeFormatOptions = {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short',
    timeZone: timezone,
  };
  try { return new Intl.DateTimeFormat(locale, options).format(value).replace(/\u202f/g, ' '); }
  catch { return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(value).replace(/\u202f/g, ' '); }
}

function stayTotal(amount: string, currency: string, locale: string) {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric)) return `${currency} ${amount}`;
  try { return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(numeric); }
  catch { return `${currency} ${amount}`; }
}

/** Use only a public, secure property-owned image; never invent a fallback. */
export function publicBookingImage(url: string | null | undefined) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : null;
  } catch { return null; }
}

export function bookingEmailContent(input: {
  subject: string;
  property: Property;
  stay: Stay;
  confirmation: string;
  imageUrl?: string | null;
  imageAlt?: string | null;
  staging: boolean;
}) {
  const { subject, property, stay, confirmation, staging } = input;
  const locale = localeFor(property);
  const arrival = `${stayDate(stay.arrivalDate, locale)} · from ${localClock(property.checkInTime, locale)}`;
  const departure = `${stayDate(stay.departureDate, locale)} · by ${localClock(property.checkOutTime, locale)}`;
  const total = stayTotal(stay.totalAmount, stay.currencyCode, locale);
  const deadline = subject === 'Booking awaiting manual payment' && stay.holdExpiresAt
    ? holdDeadline(new Date(stay.holdExpiresAt), locale, property.timezone) : null;
  const introduction = subject === 'Booking confirmed'
    ? 'Your stay is confirmed. Here are the details to keep handy.'
    : subject === 'Booking cancelled'
      ? 'Your stay has been cancelled. These dates are no longer reserved.'
      : subject === 'Booking awaiting manual payment'
        ? 'Your dates are held while you arrange payment. Please complete it before the time below.'
        : subject === 'Payment recorded'
          ? 'We have recorded a payment for this booking. Here are your stay details.'
          : subject === 'Card authorization received'
            ? 'Your card authorization has been recorded. Here are your stay details.'
        : 'Here is an update about your stay.';
  const image = publicBookingImage(input.imageUrl);
  const stagingLine = staging ? 'STAGING: test booking; no real payment.\n\n' : '';
  const details = [
    ['Check-in', arrival], ['Check-out', departure], ['Stay total', total], ['Booking reference', confirmation],
  ];
  const text = `${stagingLine}${subject}\n${property.name}\n\n${introduction}\n\n${details.map(([label, value]) => `${label}: ${value}`).join('\n')}${deadline ? `\n\nUnpaid hold ends: ${deadline}` : ''}`;
  const detail = (label: string, value: string) => `<tr><td style="padding:9px 0;font-size:14px;line-height:1.5;vertical-align:top;overflow-wrap:anywhere;word-break:break-word"><span style="color:#62626a">${escape(label)}</span><br><span style="font-size:15px;font-weight:600;color:#1d1d1f">${wrappable(value)}</span></td></tr>`;
  const photo = image ? `<img src="${escape(image)}" alt="${escape(input.imageAlt?.trim() || `${property.name} property photo`)}" width="360" style="display:block;width:100%;max-width:360px;height:auto;border-radius:8px;margin:0 auto 20px" />` : '';
  const html = `${staging ? `<p style="font-size:14px;line-height:1.6">${escape(stagingLine.trim())}</p>` : ''}
    ${photo}<h2 style="font-size:20px;line-height:1.4;margin:0 0 8px">${wrappable(property.name)}</h2>
    <p style="font-size:15px;line-height:1.6;color:#62626a;margin:0 0 20px">${escape(introduction)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f5f5f7" style="width:100%;table-layout:fixed;border-radius:12px"><tr><td style="padding:14px 18px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;table-layout:fixed">${details.map(([label, value]) => detail(label!, value!)).join('')}</table></td></tr></table>
    ${deadline ? `<p style="font-size:14px;line-height:1.6;margin:20px 0 0"><strong>Unpaid hold ends:</strong> ${escape(deadline)}</p>` : ''}`;
  return { text, html };
}
