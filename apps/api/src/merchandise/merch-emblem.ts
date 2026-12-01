import { readFileSync } from 'fs';
import { join } from 'path';

import { brandBadge } from './brand-badge';

/**
 * The garment artwork, as one transparent PNG — what the parent sees on the preview and exactly what is
 * printed: a round starry emblem with a gold rim, the story character standing in it with head and
 * shoulders breaking out over the top, the name on a gold ribbon (in Bangers, the site's comic font),
 * and the small HeroKids Universe badge below.
 *
 * Text is drawn as shapes (glyph outlines from the font file), so the server needs no installed fonts.
 */

type Sharp = typeof import('sharp');
function sharp(): Sharp {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('sharp') as Sharp;
}

export interface Glyph { advanceWidth: number; path: { toSVG(): string } }
export interface Font { unitsPerEm: number; layout(text: string): { glyphs: Glyph[]; positions: Array<{ xAdvance: number }> }; hasGlyphForCodePoint(cp: number): boolean }

let font: Font | null | undefined;
/** The Bangers comic font (outlines), or null if it can't be loaded. */
export function bangers(): Font | null {
  if (font !== undefined) return font;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fontkit = require('fontkit') as { create(buf: Buffer): Font };
    font = fontkit.create(readFileSync(join(__dirname, '..', 'assets', 'fonts', 'Bangers-Regular-latin.woff2')));
  } catch {
    font = null;
  }
  return font;
}

/** True when the font has every letter of the name (a name in another script falls back to the plain layout). */
export function canLetter(text: string): boolean {
  const f = bangers();
  return !!f && [...text].every((c) => c === ' ' || f.hasGlyphForCodePoint(c.codePointAt(0)!));
}

/** SVG path data for a line of text, centred on (cx, baseline), fitted to maxWidth. */
function textPath(text: string, cx: number, baseline: number, size: number, maxWidth: number): { d: string; width: number } {
  const f = bangers()!;
  const run = f.layout(text);
  const units = run.positions.reduce((w, p) => w + p.xAdvance, 0);
  const scale = Math.min(size / f.unitsPerEm, maxWidth / units);
  const width = units * scale;
  let x = cx - width / 2;
  const parts: string[] = [];
  run.glyphs.forEach((g, i) => {
    const d = g.path.toSVG();
    if (d) parts.push(`<path transform="translate(${x.toFixed(2)} ${baseline.toFixed(2)}) scale(${scale.toFixed(5)} ${(-scale).toFixed(5)})" d="${d}"/>`);
    x += run.positions[i].xAdvance * scale;
  });
  return { d: parts.join(''), width };
}

const W = 1800;

/**
 * Builds the emblem artwork. `character` is the cut-out (transparent PNG). Returns a transparent PNG,
 * 1800 px wide (≈ 10 in at 180 dpi).
 */
export async function buildEmblemArtwork(character: Buffer, opts: { name?: string | null; portrait?: boolean }): Promise<Buffer> {
  const name = opts.name?.trim().toUpperCase() || '';
  const lettered = !!name && canLetter(name);
  const badge = brandBadge();

  const cx = W / 2;
  const r = 720;
  // Disc centre. The space above is for the head breaking out — enough for a tall figure (cape, raised
  // arm, turban) so nothing is clipped; any spare room is trimmed off at the end.
  const cy = 1240;
  const ribbonY = cy + r * 0.56;
  const badgeSize = 220;
  const H = cy + r + 60 + (badge ? badgeSize + 40 : 0);

  // Character: tall enough that head and shoulders rise above the disc; feet stay inside it.
  const meta = await sharp()(character).metadata();
  const charH = Math.round(r * 2 + 180);
  const charW = Math.round(((meta.width ?? 1) / (meta.height ?? 1)) * charH);
  const fitW = Math.min(charW, Math.round(r * 1.9));
  const fitH = Math.round((fitW / charW) * charH);
  const charImg = await sharp()(character).resize({ width: fitW, height: fitH, fit: 'inside' }).png().toBuffer();
  // With a name, the legs tuck behind the ribbon so the figure ends cleanly there; without one, the feet
  // stand just inside the rim.
  const charBottom = lettered ? ribbonY + 70 : cy + r - 60;
  const charTop = Math.max(20, charBottom - fitH);
  const charLeft = Math.round(cx - fitW / 2);
  const charHref = `data:image/png;base64,${charImg.toString('base64')}`;
  // An avatar (older stories) is a square portrait, not a cut-out — it fills the disc instead.
  const portraitImg = opts.portrait
    ? `<image href="data:image/png;base64,${(await sharp()(character).resize(r * 2, r * 2, { fit: 'cover' }).png().toBuffer()).toString('base64')}" x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" clip-path="url(#inDisc)"/>`
    : '';

  // A few stars inside the disc, in fixed places (the same design every time).
  const stars = [[-0.55, -0.35, 26], [0.6, -0.42, 20], [-0.7, 0.15, 16], [0.72, 0.1, 24], [-0.35, -0.7, 14], [0.4, -0.72, 18], [-0.62, 0.45, 12], [0.58, 0.42, 14]]
    .map(([dx, dy, s]) => star(cx + dx * r, cy + dy * r, s)).join('');

  let ribbon = '';
  if (name && lettered) {
    const rw = r * 1.75;
    const rh = 210;
    const x0 = cx - rw / 2;
    const y0 = ribbonY - rh / 2;
    const tail = 120;
    ribbon = `
      <path d="M${x0 - tail} ${y0 + 50} L${x0 + 40} ${y0 + 50} L${x0 + 40} ${y0 + rh + 50} L${x0 - tail} ${y0 + rh + 50} L${x0 - tail + 60} ${y0 + rh / 2 + 50} Z" fill="#B45309"/>
      <path d="M${x0 + rw + tail} ${y0 + 50} L${x0 + rw - 40} ${y0 + 50} L${x0 + rw - 40} ${y0 + rh + 50} L${x0 + rw + tail} ${y0 + rh + 50} L${x0 + rw + tail - 60} ${y0 + rh / 2 + 50} Z" fill="#B45309"/>
      <path d="M${x0} ${y0} L${x0 + 40} ${y0 + 50} L${x0} ${y0 + 50} Z M${x0 + rw} ${y0} L${x0 + rw - 40} ${y0 + 50} L${x0 + rw} ${y0 + 50} Z" fill="#78350F"/>
      <rect x="${x0}" y="${y0}" width="${rw}" height="${rh}" rx="18" fill="url(#gold)" stroke="#FDE68A" stroke-width="6"/>
      <g fill="#1E1B4B">${textPath(name, cx, y0 + rh * 0.78, 175, rw - 120).d}</g>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="disc" cx="50%" cy="38%" r="70%">
      <stop offset="0%" stop-color="#7C3AED"/><stop offset="55%" stop-color="#4C1D95"/><stop offset="100%" stop-color="#1E1B4B"/>
    </radialGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FCD34D"/><stop offset="100%" stop-color="#F59E0B"/>
    </linearGradient>
    <clipPath id="inDisc"><circle cx="${cx}" cy="${cy}" r="${r - 6}"/></clipPath>
    <clipPath id="aboveMiddle"><rect x="0" y="0" width="${W}" height="${cy}"/></clipPath>
  </defs>
  <circle cx="${cx}" cy="${cy}" r="${r + 26}" fill="#FDE68A"/>
  <circle cx="${cx}" cy="${cy}" r="${r + 14}" fill="#D97706"/>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#disc)"/>
  <circle cx="${cx}" cy="${cy}" r="${r - 34}" fill="none" stroke="#FDE68A" stroke-opacity="0.35" stroke-width="5" stroke-dasharray="4 22" stroke-linecap="round"/>
  <g fill="#FDE68A">${stars}</g>
  ${opts.portrait ? portraitImg : `
  <image href="${charHref}" x="${charLeft}" y="${charTop}" width="${fitW}" height="${fitH}" clip-path="url(#inDisc)"/>
  <image href="${charHref}" x="${charLeft}" y="${charTop}" width="${fitW}" height="${fitH}" clip-path="url(#aboveMiddle)"/>`}
  ${ribbon}
</svg>`;

  let art = await sharp()(Buffer.from(svg)).png().toBuffer();
  if (badge) {
    const b = await sharp()(badge).resize(badgeSize, badgeSize).png().toBuffer();
    const ring = Buffer.from(`<svg width="${badgeSize + 20}" height="${badgeSize + 20}"><circle cx="${(badgeSize + 20) / 2}" cy="${(badgeSize + 20) / 2}" r="${(badgeSize + 20) / 2}" fill="#fff"/></svg>`);
    art = await sharp()(art).composite([
      { input: ring, left: Math.round(cx - (badgeSize + 20) / 2), top: H - badgeSize - 30 },
      { input: b, left: Math.round(cx - badgeSize / 2), top: H - badgeSize - 20 },
    ]).png().toBuffer();
  }
  return sharp()(art).trim({ threshold: 1 }).png().toBuffer();
}

/** A four-point sparkle star. */
function star(x: number, y: number, s: number): string {
  return `<path d="M${x} ${y - s} Q${x + s * 0.18} ${y - s * 0.18} ${x + s} ${y} Q${x + s * 0.18} ${y + s * 0.18} ${x} ${y + s} Q${x - s * 0.18} ${y + s * 0.18} ${x - s} ${y} Q${x - s * 0.18} ${y - s * 0.18} ${x} ${y - s} Z" opacity="0.85"/>`;
}
