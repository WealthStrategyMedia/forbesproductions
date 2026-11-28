# CLAUDE.md

Guidance for Claude Code working in this repo.

## What this is

A static Astro site replacing the WordPress site at forbesproductions.us. Deployed to Netlify's
free plan. Read [README.md](README.md) for the stack and [CONTENT-PARITY.md](CONTENT-PARITY.md)
for what came from where.

## Commands

```bash
npm run dev                  # dev server on :4321
npm run build                # static build into dist/
npm run check                # Astro/TS diagnostics
node scripts/audit.mjs       # post-build audit — run after every build
```

There is no test suite. `scripts/audit.mjs` is the safety net: it fails on dead links, missing
anchor targets, 404'd assets, images without `alt` or without `width`/`height`, pages without a
title/description/canonical, and pages without exactly one `<h1>`. Run it before calling work done.

## Conventions that matter here

- **No client framework.** Astro ships zero JS by default and that is the point. The handful of
  interactive pieces are plain `<script>` blocks inside their components. Do not add React, Vue,
  Alpine or a CSS framework without being asked.
- **Design tokens only.** Colours, spacing, fonts and easing come from the custom properties in
  `src/styles/global.css`. Do not hard-code a hex value in a component.
- **Copy lives in `src/data/`**, not in templates: `site.ts` (chrome), `content.ts` (editorial),
  `event.ts` (event, tickets, sponsor tiers), `legal.ts`. Edit copy there.
- **Images are referenced by manifest key**, never by path. Use `asset('key')` from
  `src/lib/media.ts` — it throws at build time on a typo, which is how missing images get caught.
  `src/data/media-manifest.json` and `src/data/galleries.json` are generated; do not hand-edit them
  except when adding a one-off image (see README).
- **Images are pre-optimised and committed.** `astro build` must stay free of image processing so
  Netlify builds stay inside the free tier. Do not switch to `astro:assets` for the photo library.
- **Every `<img>` needs explicit `width` and `height`.** The audit enforces it.

## Payment and form flows are intentionally broken

The sponsor enquiry form is rendered but inert, pending Tweeble. It shows a `PendingNotice`.
**Do not "fix" it into a working submission.**

**Live, not stubbed:** the contact form, the press accreditation form, the Book Brooke / training
form, the events feed, and ticket/sponsor checkout.

**Live forms use `TweebleForm.astro`, not `StubForm.astro`.** The field definition is fetched from
Tweeble at build time by `getForm()` in `src/lib/tweeble.ts`, with a committed snapshot beside it as
a fallback so a Tweeble outage cannot empty the form or fail the build; submissions post straight to
Tweeble from the browser. Adding another form is three steps: commit a snapshot of its GET, add a
`getXForm()` one-liner, and render `<TweebleForm form={…} />`. Element ids are namespaced per form,
so several can sit on one page. Note the labels and the submit button text come from Tweeble — to
change them, edit the form there, not here.
[PAYMENTS.md](PAYMENTS.md) lists the remaining stubs and exactly what to change when Tweeble lands.

## Gotchas discovered the hard way

- The logo file is named `FORBES-Blk-Transparent` but the artwork is **white** on transparent. It
  needs no `invert()` filter on the dark shell.
- `aspect-ratio` combined with `min-height` makes the element derive its *width* from the height,
  which silently over-sizes images inside cards. Clear `min-height: 0` when adding `aspect-ratio`
  at a breakpoint.
- `PhotoGrid` has two variants. Use `variant="masonry"` for posters and flyers so the artwork is
  not cropped; the default `mosaic` crops to a uniform rhythm and is right for photographs.
- Astro frontmatter cannot host a multi-line `export type` union — put shared types in `src/lib/`.

- Partner and brand logos arrive as dark artwork on white or transparent, which
  disappears on the dark shell. `scripts/add-assets.mjs` has `keyWhiteBackground`
  (knocks out a white studio background) and `relightDarkInk` (recolours neutral
  dark ink to ivory while leaving saturated colour alone, so e.g. Relief
  Alliance keeps its green leaf). Run new logos through one of them.
- Events carry `status: 'upcoming' | 'past'`. Past events are greyscale listing
  cards with no ticket CTAs — see PAYMENTS.md. Do not hard-code a single event;
  pages read `upcomingEvents` / `pastEvents`.

- Events are pulled from Tweeble by `scripts/sync-events.mjs` as a prebuild step, not fetched inside
  Astro. Pages read `tweebleEvents` / `upcomingTweebleEvents()` from `src/lib/tweeble.ts`. The
  legacy February event still lives in `src/data/event.ts` with its own bespoke page.
- **That snapshot is the floor, not the ceiling.** `TweebleLive.astro` (mounted in `Base.astro`)
  re-fetches the feed in the browser on every page view and patches what changed, so Tweeble edits
  do not wait for a deploy. Anything rendered from event data needs a hook or it will go stale:
  plain text gets `data-live="<field>" data-live-event={event.id}`; a block with its own markup
  listens for the `tweeble:events` event and patches itself. A **new event** still needs a build,
  because its detail page is a route.
- **Any new brand or partner mark must be added to `CHROME` in `scripts/build-galleries.mjs`.**
  Anything in the manifest that is not listed there falls through to `redcarpet`, so a logo
  silently turns up as a photograph in the gallery. Regenerate with `node scripts/build-galleries.mjs`
  and check the diff — the file only changes when the script is run, so it drifts out of date quietly.
- Ticket rows and sponsor cards are deliberately uniform — the quantity stepper is always rendered
  and merely disabled when sold out — so a live refresh can patch a row instead of rebuilding it,
  and can clone one to add a ticket type that did not exist at build time.
- Checkout mounts Stripe Embedded Checkout on our page from Tweeble's `clientSecret`. Never build a
  card input by hand — card data must stay inside Stripe's iframe.
