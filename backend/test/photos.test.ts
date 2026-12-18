import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import sharp from 'sharp';
import { checkPhoto, cleanPhoto, photoFit, licenseAllowed, photoSizeUrl, heuristicScore, titleLooksOff } from '../src/photos.js';
import { combineScores, rankWithClaude, type RankedCandidate } from '../src/photo-routes.js';

/** A red "tomato" on a plain grey studio background. */
async function studioPhoto(background: string, width = 900, height = 700) {
  const circle = Buffer.from(`<svg width="${width}" height="${height}"><circle cx="${width / 2}" cy="${height / 2}" r="220" fill="#C62828"/></svg>`);
  return sharp({ create: { width, height, channels: 3, background } }).composite([{ input: circle }]).jpeg().toBuffer();
}

test('a plain grey background becomes white, trimmed and square, in three sizes', async () => {
  const { files, report } = await cleanPhoto(await studioPhoto('#d9d9d9'));
  assert.equal(report.whitened, true);
  assert.equal(report.white_background, true);
  assert.equal(report.low_resolution, false);
  for (const size of [400, 800, 1200] as const) {
    const meta = await sharp(files[size]).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, meta.height);
    assert.ok(meta.width! <= size);
  }
  const check = await checkPhoto(files[800]);
  assert.ok(check.white_border >= 95);
  // The product itself is untouched: the centre is still red.
  const { data } = await sharp(files[400]).extract({ left: 195, top: 195, width: 10, height: 10 }).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] > 150 && data[1] < 80);
});

test('a busy background is left alone and reported', async () => {
  const noise = await sharp(Buffer.from(Array.from({ length: 300 * 200 * 3 }, (_, i) => (i * 7919) % 256)), { raw: { width: 300, height: 200, channels: 3 } }).png().toBuffer();
  const { report } = await cleanPhoto(noise);
  assert.equal(report.whitened, false);
  assert.equal(report.white_background, false);
  assert.equal(report.low_resolution, true);
});

test('only licences that allow business use and edits are accepted', () => {
  for (const ok of ['CC0', 'Public domain', 'CC BY 2.0', 'CC BY-SA 4.0', 'CC BY 4.0']) assert.equal(licenseAllowed(ok), true, ok);
  for (const no of ['CC BY-NC 2.0', 'CC BY-ND 4.0', 'CC BY-NC-SA 3.0', 'GFDL', 'All rights reserved', '']) assert.equal(licenseAllowed(no), false, no);
});

test('cleaned photos have smaller sizes for low data; other addresses are kept', () => {
  assert.equal(photoSizeUrl('https://x.co/storage/v1/object/public/b/catalog/clean/abc-w1200.webp', 400), 'https://x.co/storage/v1/object/public/b/catalog/clean/abc-w400.webp');
  assert.equal(photoSizeUrl('https://x.co/a.jpg', 400), 'https://x.co/a.jpg');
});

const candidate = (id: string, white: number, size: number, same: boolean | null, ai: number | null): RankedCandidate => ({
  id, source: 'Openverse', title: id, author: null, license: 'CC0', license_url: null, page_url: 'https://example.org', image_url: `https://example.org/${id}.jpg`,
  thumb_url: `https://example.org/${id}-t.jpg`, width: size, height: size,
  check: { width: size, height: size, white_border: white, uniform_border: white }, same_product: same, ai_score: ai, ai_note: null, score: 0,
});

test('the right product always ranks above a cleaner photo of something else', () => {
  const ranked = combineScores([candidate('baseball', 100, 2000, false, 9), candidate('apple', 60, 800, true, 6)]);
  assert.equal(ranked[0].id, 'apple');
  assert.ok(heuristicScore(ranked[1].check!) > heuristicScore(ranked[0].check!));
});

test('without Claude, drawings and dishes do not outrank a real photo', () => {
  for (const title of ['Lemon fruit hand drawn illustration', 'Lime, fruit illustration', 'Key Lime Pie', 'The acid lime fruit in Hawaii (1923)']) assert.equal(titleLooksOff(title), true, title);
  for (const title of ['Lemons', 'Mango on a white background', 'Lime-Whole-Split.jpg', 'Bottle Gourd.png']) assert.equal(titleLooksOff(title), false, title);
  const drawing = { ...candidate('drawing', 100, 4000, null, null), title: 'Lemon fruit hand drawn illustration' };
  const ranked = combineScores([drawing, candidate('lemons', 100, 1024, null, null)]);
  assert.equal(ranked[0].id, 'lemons');
});

test('Claude verdicts are read from the JSON answer, and a bad answer is ignored', async () => {
  const answer = (text: string) => ({ messages: { create: async (params: any) => {
    assert.equal(params.output_config.format.type, 'json_schema');
    assert.equal(params.messages[0].content.filter((block: any) => block.type === 'image').length, 2);
    return { stop_reason: 'end_turn', content: [{ type: 'text', text }] };
  } } }) as any;
  const photos = [{ index: 0, jpeg: Buffer.from('a') }, { index: 1, jpeg: Buffer.from('b') }];
  const verdicts = await rankWithClaude(answer(JSON.stringify({ photos: [
    { index: 0, same_product: false, score: 12, white_background: true, note: 'Baseball' },
    { index: 1, same_product: true, score: 8, white_background: true, note: 'Good' },
  ] })), 'model', 'Apple, red', photos);
  assert.equal(verdicts?.get(1)?.same_product, true);
  assert.equal(verdicts?.get(0)?.score, 10);
  assert.equal(await rankWithClaude(answer('not json'), 'model', 'Apple', photos), null);
});

test('photos with their own background fill the card; photos on white stay whole; staff choice wins', () => {
  assert.equal(photoFit({ white_border: 20 }), 'fill');
  assert.equal(photoFit({ white_border: 96 }), 'white');
  assert.equal(photoFit(null), 'white');
  assert.equal(photoFit({ white_border: 96 }, 'fill'), 'fill');
  assert.equal(photoFit({ white_border: 20 }, 'white'), 'white');
});

test('a rectangle photo padded onto white is found and fills the card; a cut-out on white stays whole', async () => {
  // A 900 x 500 green-backed photo centred on a white 1000 x 1000 square.
  const inner = await sharp({ create: { width: 900, height: 500, channels: 3, background: '#4E7D3A' } }).png().toBuffer();
  const padded = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: '#ffffff' } })
    .composite([{ input: inner, left: 50, top: 250 }]).jpeg().toBuffer();
  const boxed = await checkPhoto(padded);
  assert.equal(boxed.white_border, 100);
  assert.ok(boxed.content && Math.abs(boxed.content.x - 0.05) < 0.02 && Math.abs(boxed.content.y - 0.25) < 0.02);
  assert.ok(boxed.content && Math.abs(boxed.content.w - 0.9) < 0.02 && Math.abs(boxed.content.h - 0.5) < 0.02);
  assert.equal(photoFit(boxed), 'fill');

  const cutout = await checkPhoto(await studioPhoto('#ffffff'));
  assert.ok(cutout.content && cutout.content.white > 50);
  assert.equal(photoFit(cutout), 'white');
});

test('a light photo band padded top and bottom still fills; a small cut-out stays on white', () => {
  assert.equal(photoFit({ white_border: 79, content: { x: 0, y: 0.1, w: 1, h: 0.8, white: 75 } }), 'fill');
  assert.equal(photoFit({ white_border: 100, content: { x: 0.3, y: 0.4, w: 0.38, h: 0.17, white: 88 } }), 'white');
});
