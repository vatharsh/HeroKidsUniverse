import { BadRequestException } from '@nestjs/common';

import { pickShirtArt } from './merchandise.service';
import { buildShirtPrintPdf, cutOutCharacter, nameColorFor } from './merch-print';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const sharp = require('sharp') as typeof import('sharp');

/** A fake character sheet: a pale grey backdrop that fades lighter at the bottom, a cream "kurta" box with a dark outline. */
async function fakeSheet(): Promise<Buffer> {
  const w = 120, h = 160;
  const data = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const bg = 214 + Math.round((y / h) * 30); // gentle gradient, like the studio floor
      let c = [bg, bg, bg + 2];
      const inBody = x >= 40 && x < 80 && y >= 30 && y < 130;
      const outline = inBody && (x < 42 || x >= 78 || y < 32 || y >= 128);
      if (outline) c = [40, 30, 30];
      else if (inBody) c = [240, 232, 214]; // cream, close to the backdrop colour
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2];
    }
  }
  return sharp(data, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

describe('T-shirt print files', () => {
  it('cuts away the backdrop (including the lighter floor) but keeps a cream shirt inside the outline', async () => {
    const cut = await cutOutCharacter(await fakeSheet());
    const { data, info } = await sharp(cut).raw().toBuffer({ resolveWithObject: true });
    // Trimmed down to the character: 40 × 100 (outline included).
    expect([info.width, info.height]).toEqual([40, 100]);
    const alphaAt = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
    expect(alphaAt(20, 50)).toBe(255);      // cream middle stays solid
    expect(alphaAt(1, 50)).toBeGreaterThan(200); // the outline stays…
    expect(alphaAt(0, 50)).toBeGreaterThan(0);   // …with a soft (not jagged) outer edge
  });

  it('makes a one-page PDF with the name', async () => {
    const pdf = await buildShirtPrintPdf(await cutOutCharacter(await fakeSheet()), { name: 'Siddhant', textColor: '#FFFFFF' });
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF')).toBe(true);
    expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
  });

  it('picks a name colour that reads on the shirt', () => {
    expect(nameColorFor('#FFFFFF')).not.toBe('#FFFFFF');
    expect(nameColorFor('#F59E0B')).not.toBe('#FFFFFF');
    expect(nameColorFor('#111111')).toBe('#FFFFFF');
    expect(nameColorFor('#7C3AED')).toBe('#FFFFFF');
  });
});

describe('pickShirtArt', () => {
  const story = (castSheets?: Record<string, string>) => ({ storyVisualState: castSheets ? { castSheets } : null });
  const ctx = (s: unknown, extra: Record<string, unknown> = {}) => ({ universe: null, hero: null, character: null, story: s, ...extra }) as never;

  it("uses the named character's sheet from the story", () => {
    const art = pickShirtArt(ctx(story({ Siddhant: '/a.png', Marzuk: '/b.png' })), 'marzuk');
    expect(art).toEqual({ kind: 'sheet', castName: 'Marzuk', sourceUrl: '/b.png' });
  });

  it('refuses a character that is not in the story', () => {
    expect(() => pickShirtArt(ctx(story({ Siddhant: '/a.png' })), 'Aladdin')).toThrow(BadRequestException);
  });

  it('falls back to the avatar for older stories without sheets', () => {
    const art = pickShirtArt(ctx(story(), { hero: { name: 'Siddhant', avatarUrl: '/hero.png' } }));
    expect(art).toEqual({ kind: 'avatar', castName: 'Siddhant', sourceUrl: '/hero.png' });
  });
});
