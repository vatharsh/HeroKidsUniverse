import PDFDocument from 'pdfkit';

import { brandBadge } from './brand-badge';

/**
 * T-shirt print files, made from a story's character sheet (the full-body picture of a character on a
 * plain light background that every story keeps in storyVisualState.castSheets).
 *
 * 1. cutOutCharacter — makes the plain background transparent so the character sits on any shirt colour.
 * 2. buildShirtPrintPdf — the file a printer gets: the cut-out character at print size, with the name
 *    underneath in Helvetica Bold (a built-in PDF font, so no font files are needed on the server).
 */

type Sharp = typeof import('sharp');
function loadSharp(): Sharp {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('sharp') as Sharp;
}

/** Background is pale and grey: no brighter-than-this channel spread (colourfulness)… */
const BG_MAX_SATURATION = 26;
/** …and at least this light (the soft floor shadow under the feet still counts). */
const BG_MIN_LIGHTNESS = 120;
/** The fill moves to a neighbour only if it changes this little — studio backdrops fade very gently. */
const BG_STEP = 10;

/**
 * Removes the plain studio background (and the soft floor shadow) around the character: starting at the
 * picture's edges, the fill spreads over pale grey pixels that change only gently from their neighbour.
 * The character's outline is a sharp change, so the fill stops there — a cream shirt inside stays.
 */
export async function cutOutCharacter(image: Buffer): Promise<Buffer> {
  const sharp = loadSharp();
  const { data, info } = await sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const total = width * height;

  const isBackdrop = (n: number) => {
    const i = n * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    return Math.max(r, g, b) - Math.min(r, g, b) <= BG_MAX_SATURATION && (r + g + b) / 3 >= BG_MIN_LIGHTNESS;
  };
  const step = (a: number, b: number) => {
    const i = a * 4, j = b * 4;
    return Math.max(Math.abs(data[i] - data[j]), Math.abs(data[i + 1] - data[j + 1]), Math.abs(data[i + 2] - data[j + 2]));
  };

  const removed = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const visit = (n: number, from: number) => {
    if (removed[n] || !isBackdrop(n)) return;
    if (from >= 0 && step(n, from) > BG_STEP) return;
    removed[n] = 1;
    queue[tail++] = n;
  };
  for (let x = 0; x < width; x++) { visit(x, -1); visit((height - 1) * width + x, -1); }
  for (let y = 0; y < height; y++) { visit(y * width, -1); visit(y * width + width - 1, -1); }
  while (head < tail) {
    const n = queue[head++];
    const x = n % width;
    if (x > 0) visit(n - 1, n);
    if (x < width - 1) visit(n + 1, n);
    if (n >= width) visit(n - width, n);
    if (n + width < total) visit(n + width, n);
  }

  for (let n = 0; n < total; n++) {
    const i = n * 4;
    if (removed[n]) { data[i + 3] = 0; continue; }
    // Soft edge: an outline pixel touching the background that is itself pale grey goes half see-through.
    const x = n % width;
    const touches = (x > 0 && removed[n - 1]) || (x < width - 1 && removed[n + 1])
      || (n >= width && removed[n - width]) || (n + width < total && removed[n + width]);
    if (touches && isBackdrop(n)) data[i + 3] = 110;
  }

  // Soft, clean edge: the outermost ring of the figure goes part see-through (no pale fringe), then the
  // transparency is smoothed a little so the outline isn't jagged.
  for (let n = 0; n < total; n++) {
    if (removed[n]) continue;
    const x = n % width;
    const touches = (x > 0 && removed[n - 1]) || (x < width - 1 && removed[n + 1])
      || (n >= width && removed[n - width]) || (n + width < total && removed[n + width]);
    if (touches) data[n * 4 + 3] = Math.min(data[n * 4 + 3], 140);
  }
  const alpha = await sharp(data, { raw: { width, height, channels: 4 } }).extractChannel(3).blur(0.7).raw().toBuffer();
  // Background stays fully clear (blurring it back in would bring the pale fringe back).
  for (let n = 0; n < total; n++) data[n * 4 + 3] = removed[n] ? 0 : alpha[n];
  return sharp(data, { raw: { width, height, channels: 4 } }).png().trim({ threshold: 1 }).png().toBuffer();
}

/** Print area of a kids' T-shirt front, in PDF points (72 per inch): 10 × 12 inches. */
export const PRINT_AREA = { width: 720, height: 864 };

/**
 * The printer's file: one page the size of the print area, the character as large as it fits, and the
 * name (optional) underneath. Transparent around the art, so the shirt colour shows through.
 */
export async function buildShirtPrintPdf(art: Buffer, opts: { name?: string | null; textColor: string; badge?: boolean }): Promise<Buffer> {
  const sharp = loadSharp();
  const meta = await sharp(art).metadata();
  const artW = meta.width ?? 1;
  const artH = meta.height ?? 1;

  const name = opts.name?.trim().toUpperCase() || '';
  const nameSize = 64;
  const gap = name ? 20 : 0;
  // A text line is taller than the font size; pdfkit moves text that would cross the page bottom onto a
  // new page, so the line gets its full height plus a little room below.
  const nameBlock = name ? gap + Math.ceil(nameSize * 1.25) + 16 : 0;
  // The small HeroKids Universe badge under it all (about 1.4 in across).
  // The emblem artwork already carries the badge; a plain cut-out gets it here.
  const badge = opts.badge === false ? null : brandBadge();
  const badgeSize = 100;
  const badgeBlock = badge ? badgeSize + 14 : 0;

  const boxW = PRINT_AREA.width;
  const boxH = PRINT_AREA.height - nameBlock - badgeBlock;
  const scale = Math.min(boxW / artW, boxH / artH);
  const drawW = artW * scale;
  const drawH = artH * scale;
  const top = (PRINT_AREA.height - (drawH + nameBlock + badgeBlock)) / 2;

  const doc = new PDFDocument({ size: [PRINT_AREA.width, PRINT_AREA.height], margin: 0, info: { Title: name ? `${name} T-shirt print` : 'T-shirt print', Creator: 'HeroKids Universe' } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc.image(art, (PRINT_AREA.width - drawW) / 2, top, { width: drawW, height: drawH });
  if (name) {
    doc.font('Helvetica-Bold').fontSize(fitFontSize(doc, name, nameSize, PRINT_AREA.width - 40)).fillColor(opts.textColor);
    doc.text(name, 0, top + drawH + gap, { width: PRINT_AREA.width, align: 'center', lineBreak: false });
  }
  if (badge) {
    // A white ring keeps the (dark purple) badge visible on dark fabric too — navy, black, maroon.
    const bx = (PRINT_AREA.width - badgeSize) / 2;
    const by = top + drawH + nameBlock + 14;
    doc.circle(bx + badgeSize / 2, by + badgeSize / 2, badgeSize / 2 + 4).fill('#FFFFFF');
    doc.image(badge, bx, by, { width: badgeSize, height: badgeSize });
  }
  doc.end();
  return done;
}

/** Name text colour that reads on the shirt: dark on light shirts, white on dark ones. */
export function nameColorFor(shirtHex: string | null | undefined): string {
  const hex = (shirtHex ?? '#FFFFFF').replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#1F1147' : '#FFFFFF';
}

function fitFontSize(doc: PDFKit.PDFDocument, text: string, size: number, maxWidth: number): number {
  doc.font('Helvetica-Bold').fontSize(size);
  const w = doc.widthOfString(text);
  return w <= maxWidth ? size : Math.max(20, Math.floor((size * maxWidth) / w));
}


