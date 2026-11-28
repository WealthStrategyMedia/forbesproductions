/**
 * Processes the brand/film artwork supplied in Context/ plus the Substack
 * article cover, and appends them to src/data/media-manifest.json so they can
 * be referenced by `asset('key')` like any other image.
 *
 * Run: node scripts/add-assets.mjs
 *
 * Two of the inputs need real work rather than a straight resize:
 *
 * 1. The Forbes wordmark ships as a JPEG — gold lettering and BLACK subtitle
 *    on a WHITE background. Dropped onto the dark shell as-is it would be a
 *    white box. We key the white out by combining saturation and darkness
 *    (white scores zero on both; gold is saturated; the subtitle is dark), then
 *    recolour the near-neutral dark pixels to ivory so the subtitle, rule and
 *    URL read against the dark background while the gold stays gold.
 *
 * 2. Both Natasha files were captured from a phone and have the OS "scan text"
 *    button composited into the bottom-right corner, overlapping a festival
 *    laurel. Inpainting it leaves a visible scar, so instead we crop off the
 *    bottom strip that contains it. Nothing is lost that the page does not
 *    already say: the laurels are rendered as text from `natasha.awards`, and
 *    the cropped-out URL is this site's own address. Replace these two inputs
 *    with clean exports and the crops can go away.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_THUMB = path.join(ROOT, 'public', 'media', 'thumb');
const OUT_FULL = path.join(ROOT, 'public', 'media', 'full');
const MANIFEST = path.join(ROOT, 'src', 'data', 'media-manifest.json');

const THUMB_W = 820;
const FULL_W = 1920;

await Promise.all([OUT_THUMB, OUT_FULL].map((d) => fsp.mkdir(d, { recursive: true })));

/** Knock a white studio background out of a JPEG logo and relight dark text. */
async function keyWhiteBackground(src, { relightDark = true } = {}) {
  const img = sharp(src).ensureAlpha();
  const { width, height } = await img.metadata();
  const raw = await img.raw().toBuffer();

  for (let i = 0; i < raw.length; i += 4) {
    const r = raw[i], g = raw[i + 1], b = raw[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max - min;          // white and grey score 0
    const dark = 255 - max;         // white scores 0, black scores 255

    // Either signal is enough to call a pixel "ink".
    let a = Math.max(sat * 3.2, dark * 1.35);
    a = a > 255 ? 255 : a < 0 ? 0 : a;
    raw[i + 3] = a;

    // Near-neutral dark ink (subtitle, rule, URL) becomes ivory so it reads on
    // the dark shell; saturated gold is left alone.
    if (relightDark && sat < 38 && dark > 70) {
      raw[i] = 245;
      raw[i + 1] = 242;
      raw[i + 2] = 235;
    }
  }

  return sharp(raw, { raw: { width, height, channels: 4 } });
}

/**
 * Partner marks ship as near-black wordmarks on transparent, which all but
 * disappear on this site's dark shell. Recolour the neutral dark ink to ivory
 * and leave saturated pixels alone, so e.g. Relief Alliance keeps its green
 * leaf while its wordmark becomes legible.
 */
/**
 * Sets a mark on an ivory plate.
 *
 * Partner logos that are a single saturated colour cannot be relit the way a
 * neutral wordmark can — recolouring them to ivory would throw away the brand
 * colour, and for a mark with knocked-out lettering it would erase the
 * lettering too. Keying the white out and leaving them on the dark shell is
 * worse still: Global Development Foundation's navy sits at roughly 2:1
 * against the background and its arc text disappears. A plate keeps the brand
 * colour and guarantees contrast, and baking it into the asset means no
 * per-logo CSS.
 */
async function onIvoryPlate(src, { threshold = 6 } = {}) {
  const trimmed = await sharp(src).trim({ threshold }).png().toBuffer();
  const { width, height } = await sharp(trimmed).metadata();

  // Knock out the white page the logo was supplied on, so the plate's rounded
  // corners are not squared off by a white rectangle sitting on top of them.
  const { data } = await sharp(trimmed).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const min = Math.min(data[i], data[i + 1], data[i + 2]);
    data[i + 3] = Math.max(0, Math.min(255, (255 - min) * 1.5));
  }
  const keyed = await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();

  const pad = Math.round(height * 0.12);
  const r = Math.round(height * 0.14);
  const W = width + pad * 2;
  const H = height + pad * 2;
  const plate = Buffer.from(
    `<svg width="${W}" height="${H}"><rect width="${W}" height="${H}" rx="${r}" ry="${r}" fill="#f5f2eb"/></svg>`,
  );
  return sharp(plate).composite([{ input: keyed, left: pad, top: pad }]);
}

async function relightDarkInk(src) {
  const img = sharp(src).ensureAlpha();
  const { width, height } = await img.metadata();
  const raw = await img.raw().toBuffer();

  for (let i = 0; i < raw.length; i += 4) {
    if (raw[i + 3] < 8) continue;
    const r = raw[i], g = raw[i + 1], b = raw[i + 2];
    const max = Math.max(r, g, b);
    const sat = max - Math.min(r, g, b);
    if (sat < 42 && max < 165) {
      // Preserve relative shading so antialiased edges stay smooth.
      const t = 1 - max / 165;
      raw[i] = Math.round(235 + 20 * t);
      raw[i + 1] = Math.round(232 + 20 * t);
      raw[i + 2] = Math.round(225 + 20 * t);
    }
  }

  return sharp(raw, { raw: { width, height, channels: 4 } });
}

/** Keep the top `height` px of an image, dropping the bottom strip. */
async function cropTop(src, height) {
  const { width } = await sharp(src).metadata();
  return sharp(src).extract({ left: 0, top: 0, width, height });
}

async function emit(key, pipeline, { lossless = false, maxWidth = FULL_W } = {}) {
  const buf = await pipeline.png().toBuffer();
  const meta = await sharp(buf).metadata();
  const w = meta.width, h = meta.height;

  const full = await sharp(buf)
    .resize({ width: Math.min(maxWidth, w), withoutEnlargement: true })
    .webp(lossless ? { quality: 95, alphaQuality: 100, effort: 6 } : { quality: 82, effort: 5 })
    .toBuffer();
  const thumb = await sharp(buf)
    .resize({ width: Math.min(THUMB_W, maxWidth, w), withoutEnlargement: true })
    .webp(lossless ? { quality: 92, alphaQuality: 100, effort: 6 } : { quality: 76, effort: 5 })
    .toBuffer();

  await fsp.writeFile(path.join(OUT_FULL, `${key}.webp`), full);
  await fsp.writeFile(path.join(OUT_THUMB, `${key}.webp`), thumb);

  // Record the dimensions actually emitted, so srcset widths and the
  // width/height attributes describe the real file.
  const out = await sharp(full).metadata();

  return {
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
    sources: ['supplied in Context/'],
  };
}

const C = path.join(ROOT, 'Context');
const SCRATCH = process.argv[2];

const records = [];

/*
 * 1. The BROOKE FORBES logo — one asset, header and footer both.
 *
 * Supplied as a 2400x560 PNG with real 8-bit alpha, so there is nothing to
 * key: it composites straight onto the dark shell. (An earlier export had the
 * editor's transparency checkerboard flattened into it — 21% of its opaque
 * pixels were pure white in a grid, which speckled on dark and also defeated
 * trim, since the checkerboard was opaque. Check a new export for that before
 * shipping it.)
 *
 * Content bands measured in the source:
 *      36-382   BROOKE FORBES          62% of the canvas
 *     397-546   tagline + URL rule     27%
 *
 * The single-line wordmark is what makes the whole lockup usable in the
 * header: the earlier stacked art put the tagline at 8% of its height, which
 * is under 5px at header scale. Here the lower block is 27%, so both lines
 * still read once trimmed.
 *
 * Trimmed, not cropped — the canvas carries ~250px of margin each side, and
 * trimming lets the art fill the height the CSS asks for.
 */
records.push(await emit(
  'forbes-lockup',
  sharp(path.join(C, 'Logo', 'Brooke_Forbes_Transparent_2400x560_FINAL.png')).trim({ threshold: 2 }),
  { lossless: true, maxWidth: 1200 },
));

/*
 * 2. Global Development Foundation — a charity mark, shown beside Relief
 *    Alliance in the footer and on the about page. Navy on white, so it goes
 *    on a plate; see onIvoryPlate above for why.
 */
records.push(await emit(
  'gdf-logo',
  await onIvoryPlate(path.join(C, 'Global Development foundation  (1).png')),
  { lossless: true, maxWidth: 420 },
));

/*
 * NOT SHIPPED: natasha_logo.jpeg.
 *
 * The scan-button artifact sits directly across the "Escape to America" stamp
 * rather than beside it. Cropping above it clips the stamp, cropping to the
 * left of it severs the heart from "NATASHA" and cuts "BRIDE"/"AMERICA", and
 * patching it over leaves a visible blob. There is no crop of this file that
 * is both complete and clean, so the poster below is used for the film's
 * branding instead. Supply a clean export of the banner and it can go back in.
 */

// 2. Natasha key art. Cropped to 1222px tall, dropping the laurel row, the URL
//    and the scan-button artifact that overlaps them.
records.push(await emit(
  'natasha-poster-2026',
  await cropTop(path.join(C, 'Photos', 'natasha_movie', 'natasha_poster.jpeg'), 1222),
));

/*
 * 2b. Poster frame for the Natasha video embed.
 *
 * The embed is a click-to-play facade, so its poster is the only thing a
 * visitor sees until they click. It used to show the film's key art, which
 * meant swapping the video underneath changed nothing visible and read as if
 * the swap had not happened. This is the opening frame of the video itself,
 * pulled from YouTube, so the thumbnail matches what plays.
 */
records.push(await emit(
  'natasha-trailer-still',
  sharp(path.join(C, 'Photos', 'natasha_movie', 'natasha_trailer_still.jpg')),
));

/*
 * 3b. Spotlight replacements — magazine covers, award art and red carpet
 * press shots supplied Nov 2026, swapped into the home page rail in place of
 * six candid event photos.
 */
const SPOTLIGHT = [
  ['spotlight-comedy-magazine', 'IMG_6536.PNG'],
  ['spotlight-nsma-award', 'IMG_6245.PNG'],
  ['spotlight-medium-cover', 'IMG_5200.JPG'],
  ['spotlight-talent-voice-legacy', 'IMG_4981.PNG'],
  ['spotlight-indie-night', 'IMG_4866.JPG'],
  ['spotlight-natasha-award', 'Golden_Hollywood_Award_Instagram_1080x1350.jpg'],
];

for (const [key, file] of SPOTLIGHT) {
  const src = path.join(C, 'Photos', file);
  if (!fs.existsSync(src)) {
    console.warn(`skipped ${key}: ${file} not found`);
    continue;
  }
  records.push(await emit(key, sharp(src).rotate()));
}

// 4. Partner marks, pulled from tweeble.com/branding (their own canonical
//    files) and relit for the dark shell.
const BRANDING = SCRATCH ? path.join(SCRATCH, 'tweeble') : null;
if (BRANDING && fs.existsSync(path.join(BRANDING, 'tweeble-logo.png'))) {
  records.push(await emit('tweeble-logo', await relightDarkInk(path.join(BRANDING, 'tweeble-logo.png')), { lossless: true, maxWidth: 480 }));
}
if (BRANDING && fs.existsSync(path.join(BRANDING, 'relief-alliance-logo.png'))) {
  records.push(await emit('relief-alliance-logo', await relightDarkInk(path.join(BRANDING, 'relief-alliance-logo.png')), { lossless: true, maxWidth: 700 }));
}

// 5. Substack article cover.
if (SCRATCH && fs.existsSync(path.join(SCRATCH, 'article', 'cover.png'))) {
  records.push(await emit('brooke-close-up-substack', sharp(path.join(SCRATCH, 'article', 'cover.png'))));
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
for (const rec of records) manifest.assets[rec.key] = rec;
manifest.generated = new Date().toISOString();
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1));

for (const r of records) {
  console.log(`${r.key}  ${r.width}x${r.height}  thumb ${(r.thumbBytes / 1024).toFixed(0)}KB  full ${(r.fullBytes / 1024).toFixed(0)}KB`);
}
