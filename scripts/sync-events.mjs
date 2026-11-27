/**
 * Pulls the Tweeble events feed and the cover image for each event.
 *
 * Runs as a prebuild step (see package.json), so a Netlify deploy always ships
 * current events without anyone running anything by hand. Point a Tweeble
 * webhook at a Netlify build hook and publishing an event becomes self-serve.
 *
 * Writes:
 *   src/data/tweeble-events.json   the feed, committed as a fallback
 *   public/media/{thumb,full}/…    optimised cover art
 *   src/data/media-manifest.json   cover entries, so asset() can find them
 *
 * If Tweeble is unreachable this exits 0 and leaves the committed snapshot in
 * place. A build must never fail because a third party is down.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const TENANT = '422a013f-a1d9-4563-aeb1-e8dd85e1774b';
const API = `https://www.tweeble.com/api/public/${TENANT}`;
const SNAPSHOT = path.join(ROOT, 'src/data/tweeble-events.json');
const MANIFEST = path.join(ROOT, 'src/data/media-manifest.json');
const OUT_THUMB = path.join(ROOT, 'public/media/thumb');
const OUT_FULL = path.join(ROOT, 'public/media/full');

/** Stable, readable URL slug. Capped so routes stay sane. */
export function slugForEvent(ev) {
  const base = String(ev.title || 'event')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 62)
    .replace(/-+$/, '');
  return base || `event-${String(ev.id).slice(0, 8)}`;
}

async function main() {
  let events;
  try {
    const res = await fetch(`${API}/events`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    events = await res.json();
    if (!Array.isArray(events)) throw new Error('expected an array');
  } catch (err) {
    console.warn(`[sync-events] fetch failed (${err.message}) — keeping the committed snapshot.`);
    return;
  }

  await Promise.all([OUT_THUMB, OUT_FULL].map((d) => fsp.mkdir(d, { recursive: true })));
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));

  for (const ev of events) {
    ev.slug = slugForEvent(ev);
    ev.coverKey = null;
    if (!ev.coverImageUrl) continue;

    const key = `event-cover-${String(ev.id).slice(0, 8)}`;
    try {
      const img = await fetch(ev.coverImageUrl, { signal: AbortSignal.timeout(20_000) });
      if (!img.ok) throw new Error(`HTTP ${img.status}`);
      const buf = Buffer.from(await img.arrayBuffer());
      const meta = await sharp(buf).metadata();

      const full = await sharp(buf).resize({ width: Math.min(1920, meta.width), withoutEnlargement: true })
        .webp({ quality: 80, effort: 5 }).toBuffer();
      const thumb = await sharp(buf).resize({ width: Math.min(820, meta.width), withoutEnlargement: true })
        .webp({ quality: 76, effort: 5 }).toBuffer();

      await fsp.writeFile(path.join(OUT_FULL, `${key}.webp`), full);
      await fsp.writeFile(path.join(OUT_THUMB, `${key}.webp`), thumb);

      const out = await sharp(full).metadata();
      manifest.assets[key] = {
        key,
        kind: 'image',
        animated: false,
        width: out.width,
        height: out.height,
        aspect: +(out.width / out.height).toFixed(4),
        thumb: `/media/thumb/${key}.webp`,
        full: `/media/full/${key}.webp`,
        thumbBytes: thumb.length,
        fullBytes: full.length,
        sources: [ev.coverImageUrl],
      };
      ev.coverKey = key;
      console.log(`[sync-events] ${ev.slug} — cover ${out.width}x${out.height} (${(full.length / 1024).toFixed(0)}KB)`);
    } catch (err) {
      console.warn(`[sync-events] cover for "${ev.title}" failed (${err.message}); card falls back to a stock image.`);
    }
  }

  fs.writeFileSync(SNAPSHOT, JSON.stringify(events, null, 1));
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1));
  console.log(`[sync-events] ${events.length} event(s) synced.`);
}

await main();
