import PDFDocument from 'pdfkit';

import { brandBadge } from './brand-badge';
import { cloudPath, pillowPath, shinePath, tailPath, thoughtTrail } from '../common/comic-bubble';
import { bangers, canLetter, type Glyph } from './merch-emblem';

/**
 * Print-ready PDFs for the store's other products, made from a story's own pictures:
 * posters (a page picture), certificates and labels (a cut-out character), sticker sheets (every
 * character of the story) and the printed storybook (cover + every page with its text).
 *
 * Only PDF's built-in fonts (Helvetica / Times) are used, so the server needs no font files.
 * Sizes are in PDF points (72 per inch).
 */

type Sharp = typeof import('sharp');
function sharp(): Sharp {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('sharp') as Sharp;
}

const BRAND = '#6D28D9';
const INK = '#1E1B4B';
const GOLD = '#D97706';

const A4 = { w: 595.28, h: 841.89 };
const A3 = { w: 841.89, h: 1190.55 };

/** A character cut-out with its name. */
export interface CastArt { name: string; png: Buffer }

function newDoc(size: [number, number], title: string): { doc: PDFKit.PDFDocument; done: Promise<Buffer> } {
  const doc = new PDFDocument({ size, margin: 0, autoFirstPage: true, info: { Title: title, Creator: 'HeroKids Universe' } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  return { doc, done };
}

/** A story picture as a print JPEG (smaller PDF than the raw PNG) — at most `maxPx` wide. */
export async function asPrintJpeg(image: Buffer, maxPx = 2400): Promise<Buffer> {
  return sharp()(image).resize({ width: maxPx, height: maxPx, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer();
}

/** A cut-out at a sensible size for small prints (stickers, labels), keeping its transparency. */
export async function asSmallPng(png: Buffer, maxPx = 900): Promise<Buffer> {
  return sharp()(png).resize({ width: maxPx, height: maxPx, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
}

async function size(img: Buffer) {
  const m = await sharp()(img).metadata();
  return { w: m.width ?? 1, h: m.height ?? 1 };
}

/** An image already stored in the PDF (pdfkit's openImage — missing from its type definitions). */
type Opened = { width: number; height: number };
function openImage(doc: PDFKit.PDFDocument, img: Buffer): Opened {
  return (doc as unknown as { openImage(b: Buffer): Opened }).openImage(img);
}

/**
 * Draws an image as large as fits in the box, centred. Pass an image from doc.openImage() when the same
 * picture is drawn many times (labels, stickers) — it is then stored in the PDF once, not every time.
 */
async function fitImage(doc: PDFKit.PDFDocument, img: Buffer | Opened, x: number, y: number, w: number, h: number) {
  const s = Buffer.isBuffer(img) ? await size(img) : { w: img.width, h: img.height };
  const scale = Math.min(w / s.w, h / s.h);
  const dw = s.w * scale;
  const dh = s.h * scale;
  doc.image(img as Buffer, x + (w - dw) / 2, y + (h - dh) / 2, { width: dw, height: dh });
}

/** Text that never spills onto a new page: shrinks to fit one line in the width, then clips. */
function line(doc: PDFKit.PDFDocument, text: string, x: number, y: number, w: number, opts: { font: string; size: number; color: string; min?: number; align?: 'left' | 'center' | 'right' }) {
  doc.font(opts.font);
  let fs = opts.size;
  doc.fontSize(fs);
  while (fs > (opts.min ?? 9) && doc.widthOfString(text) > w) doc.fontSize(--fs);
  doc.fillColor(opts.color).text(text, x, y, { width: w, align: opts.align ?? 'center', lineBreak: false, height: fs * 1.3, ellipsis: true });
}

// ── Poster ───────────────────────────────────────────────────────────────────

/**
 * A3 (or A4) poster: the chosen story picture filling the page, a deep band at the bottom with the
 * story title and "Starring {name}", and a thin frame.
 */
export async function buildPosterPdf(picture: Buffer, opts: { title: string; name?: string | null; size?: 'A3' | 'A4' }): Promise<Buffer> {
  const page = opts.size === 'A4' ? A4 : A3;
  const { doc, done } = newDoc([page.w, page.h], `${opts.title} — poster`);
  const k = page.w / A3.w;
  const band = 250 * k;
  const img = await asPrintJpeg(picture, 3000);
  const s = await size(img);
  // Cover the area above the band, cropping the picture's sides if needed.
  const areaH = page.h - band;
  const scale = Math.max(page.w / s.w, areaH / s.h);
  doc.save().rect(0, 0, page.w, areaH).clip();
  doc.image(img, (page.w - s.w * scale) / 2, (areaH - s.h * scale) / 2, { width: s.w * scale, height: s.h * scale });
  doc.restore();
  doc.rect(0, areaH, page.w, band).fill(INK);
  doc.rect(0, areaH, page.w, 6 * k).fill(GOLD);
  const badge = brandBadge();
  const badgeSize = 150 * k;
  const textW = page.w - 80 * k - (badge ? badgeSize + 20 * k : 0);
  line(doc, opts.title, 40 * k, areaH + 52 * k, textW, { font: 'Helvetica-Bold', size: 54 * k, min: 22 * k, color: '#FFFFFF' });
  if (opts.name) line(doc, `Starring ${opts.name}`, 40 * k, areaH + 130 * k, textW, { font: 'Helvetica', size: 30 * k, color: '#FDE68A' });
  if (badge) doc.image(badge, page.w - 40 * k - badgeSize, areaH + (band - badgeSize) / 2, { width: badgeSize, height: badgeSize });
  else line(doc, 'HEROKIDS UNIVERSE', 40 * k, areaH + 190 * k, textW, { font: 'Helvetica-Bold', size: 14 * k, color: '#A78BFA' });
  doc.lineWidth(3 * k).strokeColor('#FFFFFF').opacity(0.55).rect(18 * k, 18 * k, page.w - 36 * k, page.h - 36 * k).stroke().opacity(1);
  doc.end();
  return done;
}

// ── Certificate ──────────────────────────────────────────────────────────────

/** A4 landscape certificate: double gold border, title, "Proudly presented to {name}", the story, the character. */
export async function buildCertificatePdf(character: Buffer | null, opts: { name: string; title?: string | null; reason?: string | null; storyTitle?: string | null; date?: Date }): Promise<Buffer> {
  const W = A4.h, H = A4.w;
  const { doc, done } = newDoc([W, H], `${opts.name} — certificate`);
  doc.rect(0, 0, W, H).fill('#FFFDF7');
  doc.lineWidth(6).strokeColor(GOLD).rect(22, 22, W - 44, H - 44).stroke();
  doc.lineWidth(1.5).strokeColor('#FCD34D').rect(34, 34, W - 68, H - 68).stroke();

  const textW = character ? W * 0.62 : W - 160;
  const x = character ? 70 : 80;
  line(doc, 'HEROKIDS UNIVERSE', x, 70, textW, { font: 'Helvetica-Bold', size: 13, color: GOLD });
  line(doc, opts.title?.trim() || 'Certificate of Heroism', x, 104, textW, { font: 'Times-Bold', size: 40, min: 20, color: INK });
  doc.rect(x + textW / 2 - 60, 160, 120, 2).fill(GOLD);
  line(doc, 'PROUDLY PRESENTED TO', x, 184, textW, { font: 'Helvetica', size: 12, color: '#6B7280' });
  line(doc, opts.name, x, 212, textW, { font: 'Times-Bold', size: 52, min: 22, color: BRAND });
  const reason = opts.reason?.trim() || (opts.storyTitle ? `for extraordinary courage in “${opts.storyTitle}”` : 'for extraordinary courage, kindness and adventure');
  doc.font('Helvetica').fontSize(15).fillColor('#374151')
    .text(reason, x, 300, { width: textW, align: 'center', height: 60, ellipsis: true });
  const date = (opts.date ?? new Date()).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  doc.lineWidth(1).strokeColor('#9CA3AF').moveTo(x + 40, H - 120).lineTo(x + 220, H - 120).stroke();
  doc.moveTo(x + textW - 220, H - 120).lineTo(x + textW - 40, H - 120).stroke();
  line(doc, date, x + 40, H - 112, 180, { font: 'Helvetica', size: 11, color: '#6B7280' });
  line(doc, 'The HeroKids Universe team', x + textW - 220, H - 112, 180, { font: 'Helvetica', size: 11, color: '#6B7280' });
  const seal = brandBadge();
  if (seal) doc.image(seal, x + textW / 2 - 42, H - 170, { width: 84, height: 84 });
  if (character) await fitImage(doc, character, W * 0.66, 70, W * 0.28, H - 150);
  doc.end();
  return done;
}

// ── Sticker sheet ────────────────────────────────────────────────────────────

/**
 * A4 sheet of 12 round stickers (3 × 4): the story's characters, cut out, cycling through them, with
 * each name under. Dashed circles are the cut lines.
 */
export async function buildStickerSheetPdf(cast: CastArt[], opts: { title?: string | null } = {}): Promise<Buffer> {
  if (!cast.length) throw new Error('No characters to put on stickers');
  const { doc, done } = newDoc([A4.w, A4.h], `${opts.title ?? 'HeroKids'} — stickers`);
  const cols = 3, rows = 4, margin = 36, gap = 14;
  const top = 64;
  line(doc, opts.title ? `${opts.title} · stickers` : 'HeroKids stickers', margin, 26, A4.w - margin * 2, { font: 'Helvetica-Bold', size: 13, color: BRAND });
  const cell = Math.min((A4.w - margin * 2 - gap * (cols - 1)) / cols, (A4.h - top - margin - gap * (rows - 1)) / rows);
  const startX = (A4.w - (cell * cols + gap * (cols - 1))) / 2;
  const small = await Promise.all(cast.map(async (c) => ({ name: c.name, png: openImage(doc, await asSmallPng(c.png, 700)) })));
  const tints = ['#EDE9FE', '#FCE7F3', '#E0F2FE', '#FEF3C7', '#DCFCE7', '#FAE8FF'];
  const badge = brandBadge();
  const badgeImg = badge ? openImage(doc, badge) : null;
  for (let i = 0; i < cols * rows; i++) {
    if (badgeImg && i === cols * rows - 1) {
      // The last sticker is a HeroKids Universe badge.
      const x = startX + (i % cols) * (cell + gap);
      const y = top + Math.floor(i / cols) * (cell + gap);
      doc.image(badgeImg as unknown as Buffer, x + 4, y + 4, { width: cell - 8, height: cell - 8 });
      doc.lineWidth(0.8).dash(3, { space: 3 }).strokeColor('#9CA3AF').circle(x + cell / 2, y + cell / 2, cell / 2 - 1).stroke().undash();
      continue;
    }
    const c = small[i % small.length];
    const x = startX + (i % cols) * (cell + gap);
    const y = top + Math.floor(i / cols) * (cell + gap);
    const r = cell / 2;
    doc.circle(x + r, y + r, r - 4).fill(tints[i % tints.length]);
    doc.save().circle(x + r, y + r, r - 4).clip();
    await fitImage(doc, c.png, x + cell * 0.14, y + cell * 0.06, cell * 0.72, cell * 0.7);
    doc.restore();
    doc.roundedRect(x + cell * 0.12, y + cell * 0.74, cell * 0.76, cell * 0.15, cell * 0.07).fill('#FFFFFF');
    line(doc, c.name.toUpperCase(), x + cell * 0.14, y + cell * 0.765, cell * 0.72, { font: 'Helvetica-Bold', size: cell * 0.075, min: 6, color: INK });
    doc.lineWidth(0.8).dash(3, { space: 3 }).strokeColor('#9CA3AF').circle(x + r, y + r, r - 1).stroke().undash();
  }
  doc.end();
  return done;
}

// ── Name labels ──────────────────────────────────────────────────────────────

/** School label details: printed when given, else left as a line to write on. */
export interface SchoolLabelFields { className?: string | null; section?: string | null; rollNo?: string | null }

/**
 * A4 sheet of name labels with the character. Pencil labels are small (3 × 10): character + name.
 * School (notebook) labels are bigger (2 × 5): the name, then Class / Section / Roll No. lines — filled in
 * when the parent typed them, otherwise blank lines to write on. Dashed lines are the cut lines.
 */
export async function buildLabelsPdf(character: Buffer | null, opts: { name: string | null; kind: 'pencil' | 'school'; fields?: SchoolLabelFields }): Promise<Buffer> {
  const { doc, done } = newDoc([A4.w, A4.h], `${opts.name ?? 'HeroKids'} — ${opts.kind} labels`);
  const school = opts.kind === 'school';
  const [cols, rows] = school ? [2, 5] : [3, 10];
  const margin = 28, gap = school ? 12 : 8;
  const w = (A4.w - margin * 2 - gap * (cols - 1)) / cols;
  const h = (A4.h - margin * 2 - gap * (rows - 1)) / rows;
  const art = character ? openImage(doc, await asSmallPng(character, 500)) : null;
  const badge = brandBadge();
  const badgeImg = badge && school ? openImage(doc, badge) : null;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = margin + col * (w + gap);
      const y = margin + row * (h + gap);
      doc.roundedRect(x, y, w, h, 10).fill((row + col) % 2 ? '#F5F3FF' : '#FFFBEB');
      doc.lineWidth(0.6).dash(3, { space: 3 }).strokeColor('#A1A1AA').roundedRect(x, y, w, h, 10).stroke().undash();
      if (!school) {
        const artW = art ? h * 0.8 : 0;
        if (art) await fitImage(doc, art, x + 6, y + h * 0.1, artW, h * 0.8);
        line(doc, (opts.name ?? '').toUpperCase(), x + 10 + artW, y + h / 2 - h * 0.14, w - artW - 18, { font: 'Helvetica-Bold', size: h * 0.26, min: 7, color: INK, align: 'left' });
        continue;
      }

      // School label: character on the left, the name, then three write-in rows.
      const artW = art ? w * 0.26 : 0;
      if (art) await fitImage(doc, art, x + 8, y + 8, artW, h - 16);
      if (badgeImg) doc.image(badgeImg as unknown as Buffer, x + w - 30, y + 7, { width: 22, height: 22 });
      const tx = x + 14 + artW;
      const tw = x + w - 12 - tx - 30; // leave the badge corner free
      const f = opts.fields ?? {};
      const rowsY = [y + h * 0.27, y + h * 0.48, y + h * 0.69, y + h * 0.88];
      // Name ____ ; Class ____ Roll No. ____ ; Section ____ ; Subject ____ — typed values printed, else lines to write on.
      field(doc, 'Name', opts.name, tx, rowsY[0], tw + 26);
      field(doc, 'Class', f.className, tx, rowsY[1], (tw + 26) * 0.42);
      field(doc, 'Roll No.', f.rollNo, tx + (tw + 26) * 0.46, rowsY[1], (tw + 26) * 0.54);
      field(doc, 'Section', f.section, tx, rowsY[2], tw + 26);
      field(doc, 'Subject', null, tx, rowsY[3], tw + 26);
    }
  }
  doc.end();
  return done;
}

/** "Class ________" — a small grey label, a line to write on, and the value on it when there is one. */
function field(doc: PDFKit.PDFDocument, label: string, value: string | null | undefined, x: number, baseline: number, width: number) {
  doc.font('Helvetica').fontSize(8.5);
  const lw = doc.widthOfString(label) + 5;
  doc.fillColor('#6B7280').text(label, x, baseline - 9, { lineBreak: false, height: 12 });
  doc.lineWidth(0.7).strokeColor('#9CA3AF').moveTo(x + lw, baseline + 2).lineTo(x + width - 4, baseline + 2).stroke();
  const v = value?.trim();
  if (v) line(doc, v, x + lw + 3, baseline - 11, width - lw - 8, { font: 'Helvetica-Bold', size: 11, min: 7, color: INK, align: 'left' });
}

// ── Printed storybook ────────────────────────────────────────────────────────

/** A speech bubble as the story reader shows it (positions in % of the page picture). */
export interface BookBubble {
  text: string;
  speakerName?: string;
  bubbleStyle?: string;
  preferredPosition?: string;
  maxWidthPercent?: number;
  anchorPoint?: { x: number; y: number };
  bubbleRect?: { x: number; y: number; width: number; height: number };
}

/**
 * The printed book, 8 × 10 in: a cover, then each story page with its whole (square) picture — speech
 * bubbles drawn on it exactly where the story reader shows them — and the page's words below.
 */
export async function buildStorybookPdf(opts: { title: string; heroName?: string | null; cover: Buffer | null; pages: Array<{ picture: Buffer | null; text: string; bubbles?: BookBubble[] }> }): Promise<Buffer> {
  const W = 576, H = 720;
  const { doc, done } = newDoc([W, H], `${opts.title} — printed storybook`);

  // Cover
  doc.rect(0, 0, W, H).fill(INK);
  const coverH = H * 0.76;
  if (opts.cover) {
    const img = await asPrintJpeg(opts.cover, 2000);
    doc.save().rect(0, 0, W, coverH).clip();
    await coverFill(doc, img, 0, 0, W, coverH);
    doc.restore();
  }
  doc.rect(0, coverH, W, 4).fill(GOLD);
  line(doc, opts.title, 30, coverH + 30, W - 140, { font: 'Helvetica-Bold', size: 30, min: 14, color: '#FFFFFF' });
  if (opts.heroName) line(doc, `Starring ${opts.heroName}`, 30, coverH + 78, W - 140, { font: 'Helvetica', size: 16, color: '#FDE68A' });
  const badge = brandBadge();
  if (badge) doc.image(badge, W - 30 - 72, coverH + (H - coverH - 72) / 2, { width: 72, height: 72 });

  for (const [i, p] of opts.pages.entries()) {
    doc.addPage({ size: [W, H], margin: 0 });
    doc.rect(0, 0, W, H).fill('#FFFDF7');
    // The whole picture (square), so the bubbles' positions match the reader exactly.
    const pic = { x: 24, y: 24, w: W - 48, h: W - 48 };
    if (p.picture) {
      const img = await asPrintJpeg(p.picture, 1800);
      doc.save().roundedRect(pic.x, pic.y, pic.w, pic.h, 14).clip();
      await coverFill(doc, img, pic.x, pic.y, pic.w, pic.h);
      for (const [n, b] of (p.bubbles ?? []).entries()) drawBubble(doc, withRect(b, n), pic);
      doc.restore();
    }
    const textTop = pic.y + pic.h + 16;
    doc.font('Times-Roman').fontSize(14).fillColor(INK)
      .text(p.text.trim(), 40, textTop, { width: W - 80, height: H - textTop - 34, align: 'left', lineGap: 2.5, ellipsis: true });
    line(doc, String(i + 1), 0, H - 26, W, { font: 'Helvetica', size: 10, color: '#9CA3AF' });
  }
  doc.end();
  return done;
}

/**
 * Comic lettering (Bangers — the reader's bubble font) drawn as shapes from the font's outlines: pdfkit
 * can't embed this web font file, and shapes need no font support at all. Returns null when the font is
 * missing or the text has letters it doesn't have (another script) — the caller then uses plain text.
 */
function comicLines(text: string, size: number, width: number): Array<{ glyphs: Glyph[]; advances: number[]; width: number }> | null {
  const f = bangers();
  if (!f || !canLetter(text)) return null;
  const scale = size / f.unitsPerEm;
  const measure = (t: string) => f.layout(t).positions.reduce((sum, pos) => sum + pos.xAdvance, 0) * scale;
  const lines: string[] = [];
  let cur = '';
  for (const word of text.trim().split(/\s+/)) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && measure(next) > width) { lines.push(cur); cur = word; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.map((l) => {
    const run = f.layout(l);
    const advances = run.positions.map((pos) => pos.xAdvance * scale);
    return { glyphs: run.glyphs, advances, width: advances.reduce((a, b) => a + b, 0) };
  });
}

function drawComicLines(doc: PDFKit.PDFDocument, lines: NonNullable<ReturnType<typeof comicLines>>, x: number, y: number, size: number, color: string) {
  const f = bangers()!;
  const scale = size / f.unitsPerEm;
  lines.forEach((l, i) => {
    const baseline = y + size * 0.88 + i * size * 1.08;
    let gx = x;
    l.glyphs.forEach((g, k) => {
      const d = g.path.toSVG();
      if (d) doc.save().translate(gx, baseline).scale(scale, -scale).path(d).fill(color).restore();
      gx += l.advances[k];
    });
  });
}

/** A bubble with only an aim point gets a box the way the reader places it (above/below the face). */
function withRect(b: BookBubble, index: number): BookBubble {
  if (b.bubbleRect) return b;
  const w = Math.min(46, Math.max(30, b.maxWidthPercent ?? 40));
  const pos = b.preferredPosition ?? (index % 2 === 0 ? 'top-right' : 'top-left');
  const x = pos.endsWith('right') ? Math.max(4, 95 - w) : 5;
  if (!b.anchorPoint) return { ...b, bubbleRect: { x, y: pos.startsWith('bottom') ? 74 : 6, width: w, height: 14 } };
  const y = pos.startsWith('bottom') ? Math.min(80, b.anchorPoint.y + 10) : Math.max(4, b.anchorPoint.y - 18 - 10);
  return { ...b, bubbleRect: { x, y, width: w, height: 18 } };
}

const SPEAKER_COLORS = ['#7c3aed', '#dc2626', '#16a34a', '#2563eb', '#d97706', '#0891b2', '#9333ea', '#e11d48'];

/** One speech bubble on the page picture, in the reader's comic style: box, shadow, tail to the speaker. */
function drawBubble(doc: PDFKit.PDFDocument, b: BookBubble, pic: { x: number; y: number; w: number; h: number }) {
  const r = b.bubbleRect!;
  const style = b.bubbleStyle ?? 'normal';
  const fill = style === 'surprised' ? '#FFF9C4' : style === 'whisper' ? '#F0F0F0' : '#FFFFFF';
  const pad = style === 'thinking' ? { x: 24, y: 14 } : { x: 10, y: 7 };
  const nameSize = 8.5;
  const textSize = style === 'whisper' ? 11.5 : 13;

  let w = Math.min(Math.max(70, (r.width / 100) * pic.w), pic.w - 8);
  let x = pic.x + (r.x / 100) * pic.w;
  let y = pic.y + (r.y / 100) * pic.h;
  // Comic lettering where the font has the letters; plain bold text otherwise.
  let lettering = comicLines(b.text, textSize, w - pad.x * 2);
  // Snug: no wider than the words need (and the name), so the bubble covers less of the picture.
  if (lettering) {
    const nameW = b.speakerName ? (comicLines(b.speakerName, nameSize, 1e6)?.[0]?.width ?? 0) : 0;
    const need = Math.max(...lettering.map((l) => l.width), nameW) + pad.x * 2 + 2;
    if (need < w) { w = Math.max(70, need); lettering = comicLines(b.text, textSize, w - pad.x * 2); }
  }
  const textH = lettering
    ? lettering.length * textSize * 1.08
    : doc.font('Helvetica-Bold').fontSize(textSize - 1).heightOfString(b.text, { width: w - pad.x * 2, lineGap: 0.5 });
  const nameH = b.speakerName ? nameSize + 3 : 0;
  const h = pad.y * 2 + nameH + textH;
  // Keep the whole bubble on the picture.
  x = Math.min(Math.max(x, pic.x + 4), pic.x + pic.w - w - 4);
  y = Math.min(Math.max(y, pic.y + 4), pic.y + pic.h - h - 4);

  // The comic shapes shared with the reader and the videos (common/comic-bubble.ts), in the bubble's own
  // coordinates: shadow → outlines → fills (so the tail joins the body in one outline) → shine marks.
  const tip = b.anchorPoint
    ? { x: pic.x + (b.anchorPoint.x / 100) * pic.w - x, y: pic.y + (b.anchorPoint.y / 100) * pic.h - y }
    : null;
  doc.save().translate(x, y);
  if (style === 'thinking') {
    const body = cloudPath(w, h);
    const dots = tip ? thoughtTrail(w, h, tip) : [];
    const shapes = (paint: (d?: string, e?: readonly [number, number, number, number]) => void) => {
      paint(body);
      dots.forEach((e) => paint(undefined, e));
    };
    doc.save().translate(3, 4);
    shapes((d, e) => (d ? doc.path(d) : doc.ellipse(e![0], e![1], e![2], e![3])).fill('#6b6b6b'));
    doc.restore();
    doc.lineWidth(2.4).lineJoin('round');
    shapes((d, e) => (d ? doc.path(d) : doc.ellipse(e![0], e![1], e![2], e![3])).fillAndStroke('#FFFFFF', '#000000'));
  } else {
    const body = pillowPath(w, h);
    const tail = tip ? tailPath(w, h, tip) : null;
    if (style !== 'whisper') {
      doc.save().translate(2.5, 3.5).fillOpacity(0.9);
      doc.path(body).fill('#000');
      if (tail) doc.path(tail).fill('#000');
      doc.restore();
    }
    doc.lineWidth(style === 'excited' || style === 'surprised' ? 4.2 : 3.6).lineJoin('round').strokeColor(style === 'whisper' ? '#555' : '#000');
    if (style === 'whisper') doc.dash(4, { space: 3 });
    doc.path(body).stroke();
    if (tail) doc.path(tail).stroke();
    doc.undash();
    doc.path(body).fill(fill);
    if (tail) doc.path(tail).fill(fill);
    if (style !== 'whisper') doc.lineWidth(1.1).lineCap('round').path(shinePath(w, h)).stroke('#000');
  }
  doc.restore();

  let ty = y + pad.y;
  if (b.speakerName) {
    const hash = [...b.speakerName].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) & 0xffff, 0);
    const color = style === 'surprised' ? '#B45309' : SPEAKER_COLORS[hash % SPEAKER_COLORS.length];
    const name = style === 'excited' ? b.speakerName.toUpperCase() : b.speakerName;
    const nameLines = comicLines(name, nameSize, w - pad.x * 2);
    if (nameLines) drawComicLines(doc, nameLines.slice(0, 1), x + pad.x, ty, nameSize, color);
    else doc.font('Helvetica-Bold').fontSize(nameSize - 0.5).fillColor(color).text(name, x + pad.x, ty, { width: w - pad.x * 2, lineBreak: false, height: nameSize + 2, ellipsis: true });
    ty += nameH;
  }
  if (lettering) drawComicLines(doc, lettering, x + pad.x, ty, textSize, '#000');
  else doc.font('Helvetica-Bold').fontSize(textSize - 1).fillColor('#000').text(b.text, x + pad.x, ty, { width: w - pad.x * 2, lineGap: 0.5 });
}

/** Fills the box with the picture, cropping what doesn't fit (like CSS object-fit: cover). Clip first. */
async function coverFill(doc: PDFKit.PDFDocument, img: Buffer, x: number, y: number, w: number, h: number) {
  const s = await size(img);
  const scale = Math.max(w / s.w, h / s.h);
  doc.image(img, x + (w - s.w * scale) / 2, y + (h - s.h * scale) / 2, { width: s.w * scale, height: s.h * scale });
}
