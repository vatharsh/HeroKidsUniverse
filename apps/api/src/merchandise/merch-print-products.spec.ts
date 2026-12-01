import { BadRequestException } from '@nestjs/common';

import { pickStoryPicture } from './merchandise.service';
import { buildCertificatePdf, buildLabelsPdf, buildPosterPdf, buildStickerSheetPdf, buildStorybookPdf } from './merch-print-products';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const sharp = require('sharp') as typeof import('sharp');

const png = (w: number, h: number, color: string) => sharp({ create: { width: w, height: h, channels: 4, background: color } }).png().toBuffer();
const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('store product PDFs', () => {
  it('poster, certificate and label sheets are one page each', async () => {
    const pic = await png(600, 800, '#7c3aed');
    const char = await png(300, 600, '#f59e0b');
    expect(pageCount(await buildPosterPdf(pic, { title: 'A very long story title that has to shrink to fit on one line', name: 'Siddhant' }))).toBe(1);
    expect(pageCount(await buildCertificatePdf(char, { name: 'Siddhant', storyTitle: 'The Golden Lamp' }))).toBe(1);
    expect(pageCount(await buildLabelsPdf(char, { name: 'Siddhant', kind: 'pencil' }))).toBe(1);
    expect(pageCount(await buildLabelsPdf(char, { name: 'Siddhant Vats', kind: 'school', fields: { className: '2', section: 'B' } }))).toBe(1);
  });

  it('a label sheet stores the picture once, not once per label', async () => {
    const char = await png(400, 800, '#10b981');
    const pdf = await buildLabelsPdf(char, { name: 'Kayra', kind: 'pencil' });
    expect((pdf.toString('latin1').match(/\/Subtype \/Image/g) ?? []).length).toBeLessThanOrEqual(2); // image (+ its transparency mask)
  });

  it('sticker sheet needs characters; the book has a cover plus a page per story page', async () => {
    await expect(buildStickerSheetPdf([])).rejects.toThrow();
    expect(pageCount(await buildStickerSheetPdf([{ name: 'Siddhant', png: await png(200, 400, '#0ea5e9') }]))).toBe(1);
    const pages = await Promise.all([1, 2, 3].map(async (n) => ({ picture: await png(400, 300, '#ec4899'), text: `Page ${n} text.` })));
    expect(pageCount(await buildStorybookPdf({ title: 'Book', heroName: 'Siddhant', cover: await png(400, 400, '#111'), pages }))).toBe(4);
  });
});

describe('pickStoryPicture', () => {
  const story = { coverImageUrl: '/cover.png', pages: [{ pageNumber: 2, imageUrl: '/p2.png' }, { pageNumber: 1, imageUrl: '/p1.png' }] } as never;
  it('defaults to the cover and finds a page by number', () => {
    expect(pickStoryPicture(story)).toEqual({ pageNumber: 0, sourceUrl: '/cover.png' });
    expect(pickStoryPicture(story, 2)).toEqual({ pageNumber: 2, sourceUrl: '/p2.png' });
  });
  it('refuses a page that is not in the story', () => {
    expect(() => pickStoryPicture(story, 9)).toThrow(BadRequestException);
  });
});
