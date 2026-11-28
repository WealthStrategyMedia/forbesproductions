# Payment & form flows — Tweeble integration points

Every payment and form flow on the site is **built and visible but deliberately not wired up**.
Each one renders a `PendingNotice` telling the visitor it is a preview, and each intercepts its own
submit so nothing is sent or stored.

This document lists every place that needs to change when Tweeble is switched on.

---

## Summary

> **Contact form, event listings and ticket/sponsor checkout are live.** It fetches its field definition from Tweeble at build
> time and posts to Tweeble from the browser. Eight stubs remain.

| # | Flow | Page | Component | Currently does |
| --- | --- | --- | --- | --- |
| 1 | Ticket checkout | `/events/stained-red-carpet#tickets` | `TicketPicker.astro` | Calculates a real total, then shows a notice instead of redirecting |
| 2 | Event sponsorship | `/events/stained-red-carpet#sponsor` | `SponsorTiers.astro` | "Sponsor Now" names the package, then shows a notice |
| 3 | Film sponsorship | `/natasha#sponsor` | `SponsorTiers.astro` | Same as above |
| 4 | Sponsor enquiry form | `/events/stained-red-carpet#sponsor-form` | `StubForm.astro` | Validates, then reports "not connected" |
| ~~5~~ | ~~Media accreditation form~~ | `/events/stained-red-carpet#press` | **live** — `TweebleForm.astro` | Posts to Tweeble form `bfb79c49` |
| ~~6~~ | ~~Contact form~~ | `/contact` | `TweebleForm.astro` | **LIVE** — really submits to Tweeble |
| ~~7~~ | ~~Training enquiry form~~ | `/training#enquire` | **live** — `TweebleForm.astro` | Posts to Tweeble form `0cf4880a` |
| 8 | Event gallery access code | `/event-gallery` | inline script in the page | Always shows the preview gallery |
| 9 | Event gallery uploads | `/event-gallery` | disabled buttons | Buttons are `disabled` |

---

## 1–3 · Payments

### Ticket checkout

`src/components/TicketPicker.astro`, bottom `<script>`. The handler on `[data-checkout]` already
builds the line items:

```js
const lines = rows
  .map((r) => ({ name: …, qty: … }))
  .filter((l) => l.qty > 0);
```

Replace the notice with a Tweeble checkout session created from `lines` plus each row's
`data-price`, and redirect to the returned URL. Ticket definitions (id, name, price) live in
`src/data/event.ts` → `tickets`; use the `id` field as the Tweeble SKU so the two stay in sync.

### Sponsorship

`src/components/SponsorTiers.astro`, bottom `<script>`. Each button carries `data-sponsor` (package
name) and `data-sponsor-price`. Package definitions live in `src/data/event.ts` → `sponsorTiers`,
again keyed by `id` for use as the SKU.

Note the film tiers are rendered on two pages (`/natasha` and the event page), so the handler is
delegated at the document level — keep it that way or both copies will need wiring.

### Prices

All prices are in `src/data/event.ts` and are the single source of truth for the on-page maths.
Once Tweeble holds the catalogue, decide whether prices are still authored here (and pushed to
Tweeble) or read from Tweeble at build time — do not let the two drift.

---

## 4–7 · Forms

All four use `src/components/StubForm.astro`. There is one handler for every form:

```js
document.querySelectorAll('form[data-form]').forEach((form) => { … });
```

Replace the body with a `POST` of the `FormData` to the Tweeble form endpoint, keyed by the form's
`data-form` id (`contact`, `sponsor-enquiry`, `media-application`, `training-enquiry`). Field
`name` attributes are already set and stable; the field lists are declared in each page's
frontmatter.

Add real success and error states in place of the single `[data-form-result]` paragraph, and remove
the `<PendingNotice>` from the form footer.

**Spam:** no honeypot or captcha is in place yet. Add whatever Tweeble provides before going live.

---

## 8–9 · Event gallery

`src/pages/event-gallery.astro`. The gate is a placeholder: any code shows the preview. Real
gating must happen server-side — a static build cannot keep a secret, so the unlocked assets must
live behind a Tweeble (or Netlify Function) endpoint rather than in `public/`.

The page is `noindex` and excluded from `robots.txt` and the sitemap, but treat everything in
`public/media/` as public regardless.

The Videos / Files / Links tabs and both upload buttons are rendered `disabled` and need the same
backend.

---

## When removing the stubs

1. Delete the `<PendingNotice>` usage from whichever flow is now live (the component itself stays
   until all flows are done).
2. Remove the `[data-form-result]` / `[data-checkout-result]` placeholder text.
3. Re-run `npm run build && node scripts/audit.mjs`.
4. Search the repo for `Tweeble` — every stub mentions it by name, so the search should come back
   empty once the work is finished.

---

## Content feeds (added later)

Events, blog posts and sale items will also be served from Tweeble. The data
layer is already shaped for that swap:

| Feed | Replace | Read by |
| --- | --- | --- |
| Events | `events` array in `src/data/event.ts` | `upcomingEvents`, `pastEvents` — pages never read a single hard-coded event |
| Blog / press | `press` array in `src/data/content.ts` | `/news`, home, `/about` |
| Sale items | not yet modelled | — |

Each event carries `status: 'upcoming' | 'past'`. A past event renders its
listing card in black and white, swaps the "Upcoming" badge for "Past event",
drops the ticket CTAs, and shows its ticket tiers as a read-only price list
(`<TicketPicker readonly />`). Set `status` from the Tweeble payload and that
behaviour follows automatically.


---

## Contact form — how the live one works

Wired Nov 2026. The pattern to copy for the remaining forms.

**Definition** is fetched at *build* time by `src/lib/tweeble.ts` and baked into
the page, so the contact page stays static and renders instantly. Editing the
form in Tweeble therefore needs a redeploy — point a Tweeble webhook at a
Netlify build hook to automate that.

If the fetch fails the build does **not** break: it falls back to the committed
snapshot at `src/data/tweeble-contact-form.json` and logs a warning. Refresh
that snapshot whenever the form changes materially.

**Submission** goes straight from the browser to the `submitUrl` returned in
the definition. Note this is *not* the URL used to read the form — Tweeble
appends `/submit`. Read it from the payload rather than hard-coding it.

Payload is flat, keyed by Tweeble's own field ids, matching their embed script:

```json
{
  "f_b1041050": "Jane Smith",
  "f_a8afa8ac": "jane@example.com",
  "website_url": "",
  "sourceUrl": "https://forbesproductions.us/contact"
}
```

`website_url` is Tweeble's spam honeypot and must be present and empty. It is
rendered off-screen with `aria-hidden` and `tabindex="-1"`.

Responses: `res.ok` → `data.message` or the definition's `successMessage`;
otherwise `data.error`.


---

## Events & checkout — live (Nov 2026)

**Events** come from `GET /events` on the Tweeble public API.
`scripts/sync-events.mjs` runs as a *prebuild* (`npm run build`), so every
Netlify deploy ships current events with no manual step. It also downloads and
optimises each `coverImageUrl` into `public/media` and registers it in the
media manifest, so covers are served from our own domain at the right size.

A failed fetch does not break the build — it keeps the committed snapshot at
`src/data/tweeble-events.json`.

Detail pages are generated per event by `src/pages/events/[slug].astro` via
`getStaticPaths`. Slugs come from the title, capped at 62 characters.

**Checkout** (`TweebleCheckout.astro`) completes on this site:

1. Visitor picks tier + quantity, enters name/email (guest mode, no signup).
2. `POST` to the event's `purchaseUrl` (tickets) or
   `…/sponsorships/<packageId>/purchase` (sponsorships).
3. Tweeble returns `clientSecret` + `publishableKey`.
4. We load Stripe.js lazily and mount **Stripe Embedded Checkout** in a dialog
   on the page — no redirect to Tweeble, no Stripe-hosted page.

Card details are entered inside Stripe's iframe, so they never touch this site
or Tweeble's API. Stripe.js is only fetched once someone opens checkout.

### Live refresh — Tweeble edits appear without a deploy

Pages are static, so everything about an event is baked in at build time by
`scripts/sync-events.mjs`. `TweebleLive.astro`, mounted once in `Base.astro`,
re-fetches the same feed in the browser on **every page view** and patches what
changed, so an edit made in Tweeble shows on the next page load.

The baked-in values are what paints first — no spinner, no layout shift — and a
failed fetch just leaves them in place. Pages with no event data never fetch at
all. A returning visitor also refreshes on tab focus, at most once a minute.

What is live: title, date, location, "From $X", the description, every ticket
type (name, price, inclusions, affiliate rate, sold-out) **including types
added or withdrawn since the last deploy**, every sponsor package, and the
affiliate rate with its colour band.

How a block opts in:

- Plain text fields carry `data-live="<field>" data-live-event="<id>"`.
- Blocks with their own markup — the ticket list, sponsor packages, the
  affiliate callout — listen for the `tweeble:events` event that
  `TweebleLive` dispatches and patch themselves, so no markup is duplicated in
  a script. New rows are **cloned from an existing one** for the same reason.
  A refresh is skipped while the checkout dialog is open, so the page cannot
  shift under someone on Stripe's form.

**The one thing this cannot do** is add a *new event*: its detail page does not
exist as a route until the site is built. A new event in Tweeble still needs a
deploy. Point a Tweeble webhook at a Netlify build hook to make that automatic.

### Mixed baskets (GA + VIP in one go)

Every ticket type has its own quantity stepper, and the card shows a running
total across all of them. What happens on submit depends on how many types
carry a quantity:

- **One type** — one `POST`, one Stripe session. Exactly the flow above.
- **Two or more** — Tweeble's purchase endpoint takes a single `ticketTypeId`
  and `quantity` per call, and there is no cart or `items` array, so the
  basket becomes **one order per type, paid one after another**. The buyer is
  told this up front, before they reach a card form.

The queue cannot live in memory: Tweeble creates each Stripe session with a
return URL, so Stripe **redirects** back here rather than calling an
`onComplete` handler, and the page reloads between payments. The remaining
lines and the buyer's details are therefore held in `sessionStorage` under
`fp-basket:<eventId>`, and `fp-checkout-last` records which event started the
payment so a `?status=complete` landing only wakes the right checkout (an
events index page mounts one per event). On return the queue advances by one
and opens the next payment; when it empties, the buyer gets a confirmation and
the keys are cleared. Starting any new checkout clears a stale basket first.

If Tweeble ever adds a multi-line purchase call, collapse this back to a single
`POST`: build the `items` array from `lines()` in `TweebleCheckout.astro` and
delete `advanceBasket`, `startLine` and the `sessionStorage` plumbing.

### Still to confirm

- **No live purchase has been tested.** Doing so would charge a real card and
  create a real order. Run one end to end before promoting the event —
  including a two-type basket, to see the second payment resume after the
  first one redirects back.
- Each order in a mixed basket is charged separately, so the buyer sees one
  card charge and one confirmation email **per ticket type**.
