/**
 * Tweeble contact-form integration.
 *
 * The form *definition* is fetched once at build time and baked into the page,
 * which keeps the contact page static and instant. The *submission* happens at
 * runtime straight from the browser to Tweeble.
 *
 * Because the definition is baked in, editing the form in Tweeble needs a
 * redeploy to show up. Point a Tweeble webhook at a Netlify build hook if that
 * should be automatic.
 *
 * If the fetch fails (Tweeble down, network blip on the build runner) we fall
 * back to the committed snapshot in src/data/tweeble-contact-form.json rather
 * than failing the build and taking the contact page offline.
 */
import contactSnapshot from '../data/tweeble-contact-form.json';
import pressSnapshot from '../data/tweeble-press-form.json';
import bookingSnapshot from '../data/tweeble-booking-form.json';

export type TweebleField = {
  id: string;
  preset?: string;
  type: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  helpText?: string;
  options?: string[];
};

export type TweebleForm = {
  id: string;
  name: string;
  description: string | null;
  submitLabel: string;
  successMessage: string;
  fields: TweebleField[];
  submitUrl: string;
  embedScriptUrl?: string;
};

const FORMS_BASE =
  'https://www.tweeble.com/api/public/422a013f-a1d9-4563-aeb1-e8dd85e1774b/contact-forms';

export const CONTACT_FORM_URL = `${FORMS_BASE}/c1b65c99-dd16-44a4-b6d2-ff3061798c01`;
export const PRESS_FORM_URL = `${FORMS_BASE}/bfb79c49-e573-4bbb-9d1d-93fdcf0d4af2`;
export const BOOKING_FORM_URL = `${FORMS_BASE}/0cf4880a-3220-48ab-be0c-14833ab23328`;

/** Types that carry no input and are rendered as copy rather than a control. */
export const STATIC_FIELD_TYPES = new Set(['heading', 'paragraph']);

/**
 * Fetch a form definition at build time, falling back to the snapshot
 * committed beside it.
 *
 * A build must never fail, or render an empty form, because Tweeble happened
 * to be unreachable from the build runner. The cost is that editing a form in
 * Tweeble needs a redeploy to show up — point a Tweeble webhook at a Netlify
 * build hook if that should be automatic.
 */
async function getForm(
  label: string,
  url: string,
  fallback: unknown,
): Promise<{ form: TweebleForm; live: boolean }> {
  try {
    const res = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const form = (await res.json()) as TweebleForm;
    if (!form?.submitUrl || !Array.isArray(form.fields)) throw new Error('unexpected payload shape');

    return { form, live: true };
  } catch (err) {
    console.warn(
      `[tweeble] ${label} fetch failed (${(err as Error).message}) — using the committed snapshot.`,
    );
    return { form: fallback as TweebleForm, live: false };
  }
}

export const getContactForm = () => getForm('contact form', CONTACT_FORM_URL, contactSnapshot);
export const getPressForm = () => getForm('press form', PRESS_FORM_URL, pressSnapshot);
export const getBookingForm = () => getForm('booking form', BOOKING_FORM_URL, bookingSnapshot);

/* ───────────────────────────────────────────────────────────────── events ── */

import eventsSnapshot from '../data/tweeble-events.json';

export type SponsorPackage = {
  id: string;
  name: string;
  priceCents: number;
  description?: string | null;
  includes?: string[];
  affiliateRatePercent?: number | null;
  includedTickets?: number | null;
  seatsShort?: boolean;
  /** Tweeble supplies the exact endpoint — prefer it over building one. */
  purchaseUrl?: string;
  embedUrl?: string;
};

export type TweebleTicket = {
  id: string;
  tier: 'general' | 'vip' | string;
  name: string;
  description?: string | null;
  includes?: string[];
  priceCents: number;
  quantityRemaining?: number | null;
  soldOut?: boolean;
  affiliateRatePercent?: number | null;
};

export type TweebleEvent = {
  tickets?: TweebleTicket[];
  capacity?: number | null;
  ticketsRemaining?: number | null;
  soldOut?: boolean;
  id: string;
  slug: string;
  title: string;
  description: string;
  descriptionHtml: string;
  eventDate: string;
  endAt: string | null;
  dateLabel: string;
  isPast: boolean;
  isOngoing: boolean;
  city: string | null;
  state: string | null;
  country: string | null;
  locationLabel: string;
  coverImageUrl: string | null;
  coverKey: string | null;
  ticketPriceCents: number;
  gaIncludes: string[];
  vipEnabled: boolean;
  vipPriceCents: number | null;
  vipIncludes: string[];
  url: string;
  purchaseUrl: string;
  sponsorPackages: SponsorPackage[];
  /** Null when the seller has set no affiliate rate for the event. */
  affiliateRatePercent?: number | null;
};

/**
 * Events come from the snapshot written by scripts/sync-events.mjs during the
 * prebuild, never from a live fetch inside Astro — that keeps `astro build`
 * free of network calls and the pages fully static.
 */
export const tweebleEvents = eventsSnapshot as unknown as TweebleEvent[];

/** `isPast` is computed by Tweeble at fetch time, so re-derive from the date. */
export const isEventPast = (ev: TweebleEvent): boolean =>
  ev.isPast || (ev.endAt ? new Date(ev.endAt) : new Date(ev.eventDate)).getTime() < Date.now();

export const upcomingTweebleEvents = () => tweebleEvents.filter((e) => !isEventPast(e));

/**
 * Where a site-wide "become a sponsor" or "apply for press" button should go.
 *
 * These used to be hard-coded at the February event, which meant they kept
 * pointing at a past event after it happened — and at its stubbed forms. They
 * follow the current event instead, and fall back to the events index when
 * there is no upcoming one rather than linking to an anchor that is not there.
 */
export const nextEventPath = (hash: '#sponsor' | '#tickets' | '#press' | '' = '') => {
  const next = upcomingTweebleEvents()[0];
  return next ? `/events/${next.slug}${hash}` : '/events';
};
export const pastTweebleEvents = () => tweebleEvents.filter((e) => isEventPast(e));

export const money = (cents: number | null | undefined, currency = 'USD') =>
  cents == null
    ? null
    : new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: cents % 100 === 0 ? 0 : 2 })
        .format(cents / 100);

/**
 * Ticket types for an event.
 *
 * Tweeble now publishes a full `tickets` array (an event can have several VIP
 * rows, not just one GA and one VIP), so use that when present. The GA/VIP
 * flattening below is the fallback for events that predate it.
 */
export function ticketTiers(ev: TweebleEvent): TweebleTicket[] {
  if (Array.isArray(ev.tickets) && ev.tickets.length > 0) return ev.tickets;

  const tiers: TweebleTicket[] = [
    {
      id: 'general',
      tier: 'general',
      name: 'General Admission',
      priceCents: ev.ticketPriceCents,
      includes: ev.gaIncludes ?? [],
      affiliateRatePercent: ev.affiliateRatePercent ?? null,
    },
  ];
  if (ev.vipEnabled && ev.vipPriceCents != null) {
    tiers.push({
      id: 'vip',
      tier: 'vip',
      name: 'VIP',
      priceCents: ev.vipPriceCents,
      includes: ev.vipIncludes ?? [],
      affiliateRatePercent: ev.affiliateRatePercent ?? null,
    });
  }
  return tiers;
}

export const purchaseUrlFor = (ev: TweebleEvent) => ev.purchaseUrl;
export const sponsorPurchaseUrl = (ev: TweebleEvent, packageId: string) =>
  `https://www.tweeble.com/api/public/422a013f-a1d9-4563-aeb1-e8dd85e1774b/events/${ev.id}/sponsorships/${packageId}/purchase`;
