import sharp from 'sharp';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * Product photos: checks, white-background clean-up, sized copies for low data, and safe
 * downloads from open photo libraries. Pure image work lives here; routes are in photo-routes.ts.
 */

/** Widths stored for every cleaned photo: 400 for lists and low data, 800 for phones, 1200 for large screens. */
export const PHOTO_SIZES = [400, 800, 1200] as const;
export type PhotoSize = (typeof PHOTO_SIZES)[number];

/** A cleaned photo's address ends in -w1200.webp; its other sizes swap the number. */
export const CLEAN_PHOTO_PATTERN = /-w(400|800|1200)\.webp$/;

export function photoSizeUrl(url: string, size: PhotoSize): string {
  return CLEAN_PHOTO_PATTERN.test(url) ? url.replace(CLEAN_PHOTO_PATTERN, `-w${size}.webp`) : url;
}

export class PhotoError extends Error {}

export type PhotoCheck = {
  width: number;
  height: number;
  /** Share of the outer edge that is white, 0 to 100. */
  white_border: number;
  /** Share of the outer edge close to its typical colour, 0 to 100: a plain background scores high. */
  uniform_border: number;
  /**
   * Where the picture sits inside any white padding, as shares of the width and height (0 to 1),
   * and how white the picture's own edge is (0 to 100). A rectangle photo padded onto a white
   * square has a small box and a dark edge; a cut-out on white has a mostly white edge.
   */
  content?: PhotoBox | null;
};

export type PhotoBox = { x: number; y: number; w: number; h: number; white: number };

export type PhotoFitChoice = 'auto' | 'fill' | 'white';
export type PhotoFit = 'fill' | 'white';

/** White edge below this share means the photo carries its own background (as in the audit). */
const WHITE_PHOTO_BORDER = 85;
/** A picture whose own edge is less white than this is a photo with a background, not a cut-out. */
const WHITE_CONTENT_EDGE = 50;

/**
 * How a photo sits on the shop card. A staff choice wins. Otherwise a photo with its own
 * background fills the card (no small box floating on white); a photo on white stays whole.
 * Unmeasured photos stay on white, as before.
 */
export function photoFit(check: Pick<PhotoCheck, 'white_border' | 'content'> | null | undefined, choice: PhotoFitChoice = 'auto'): PhotoFit {
  if (choice !== 'auto') return choice;
  const box = check?.content;
  if (box) {
    // A photo padded into a band (edge to edge one way, not the other) is a photo, not a cut-out.
    const band = (box.w >= 0.99 || box.h >= 0.99) && Math.min(box.w, box.h) < 0.95;
    return box.white < WHITE_CONTENT_EDGE || (band && box.white < 80) ? 'fill' : 'white';
  }
  return check && check.white_border < WHITE_PHOTO_BORDER ? 'fill' : 'white';
}

/** The picture inside white padding (shares of the photo) and the photo's width / height, for filling cards. */
export type PhotoFrame = { x: number; y: number; w: number; h: number; ratio: number };

/**
 * The box to zoom into: for a padded photo that fills the card, the picture without its padding;
 * for a small cut-out on white, the product, so it fills the photo area. None when not needed.
 */
export function photoFrame(row: { width?: number; height?: number; content?: PhotoBox | null }, fit: PhotoFit): PhotoFrame | null {
  const box = row.content;
  if (!box || !row.width || !row.height) return null;
  if (fit === 'fill' ? box.w >= 0.97 && box.h >= 0.97 : Math.max(box.w, box.h) >= 0.85) return null;
  return { x: box.x, y: box.y, w: box.w, h: box.h, ratio: Math.round((row.width / row.height) * 1000) / 1000 };
}

type Rgb = [number, number, number];

const dist2 = (data: Uint8Array | Buffer, i: number, c: Rgb) => {
  const r = data[i] - c[0], g = data[i + 1] - c[1], b = data[i + 2] - c[2];
  return r * r + g * g + b * b;
};
const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const pixelLuminance = (data: Uint8Array | Buffer, i: number) => 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

/** Pixels of the outer band (depth in pixels) of an RGB raster, as byte offsets. */
function borderOffsets(width: number, height: number, depth: number): number[] {
  const offsets: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= depth && x < width - depth && y >= depth && y < height - depth) continue;
      offsets.push((y * width + x) * 3);
    }
  }
  return offsets;
}

function borderStats(data: Uint8Array | Buffer, width: number, height: number) {
  const depth = Math.max(1, Math.round(Math.min(width, height) * 0.02));
  const offsets = borderOffsets(width, height, depth);
  const channel = (k: number) => offsets.map((i) => data[i + k]).sort((a, b) => a - b)[offsets.length >> 1];
  const median: Rgb = [channel(0), channel(1), channel(2)];
  let white = 0, uniform = 0;
  for (const i of offsets) {
    if (data[i] > 235 && data[i + 1] > 235 && data[i + 2] > 235) white++;
    if (dist2(data, i, median) <= 36 * 36) uniform++;
  }
  // The backdrop's brightest tone (95th percentile of the edge), plus a little for noise.
  const lights = offsets.map((i) => pixelLuminance(data, i)).sort((a, b) => a - b);
  const ceiling = lights[Math.floor(lights.length * 0.95)] + 8;
  return { median, white: white / offsets.length, uniform: uniform / offsets.length, ceiling };
}

/**
 * The box holding the picture inside plain white padding (rows and columns with almost no
 * non-white pixels are padding), and how white the picture's own edge is.
 */
export function contentBox(data: Uint8Array | Buffer, width: number, height: number): PhotoBox | null {
  const ink = (p: number) => data[p * 3] <= 230 || data[p * 3 + 1] <= 230 || data[p * 3 + 2] <= 230;
  const rows = new Array<number>(height).fill(0);
  const cols = new Array<number>(width).fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (ink(y * width + x)) { rows[y]++; cols[x]++; }
    }
  }
  const rowMin = Math.max(2, Math.round(width * 0.01));
  const colMin = Math.max(2, Math.round(height * 0.01));
  const top = rows.findIndex((count) => count >= rowMin);
  const left = cols.findIndex((count) => count >= colMin);
  if (top < 0 || left < 0) return null;
  let bottom = height - 1; while (bottom > top && rows[bottom] < rowMin) bottom--;
  let right = width - 1; while (right > left && cols[right] < colMin) right--;
  let white = 0, total = 0;
  const count = (x: number, y: number) => { total++; if (!ink(y * width + x)) white++; };
  for (let x = left; x <= right; x++) { count(x, top); count(x, bottom); }
  for (let y = top + 1; y < bottom; y++) { count(left, y); count(right, y); }
  const share = (value: number) => Math.round(value * 1000) / 1000;
  return {
    x: share(left / width), y: share(top / height),
    w: share((right - left + 1) / width), h: share((bottom - top + 1) / height),
    white: Math.round((white / Math.max(1, total)) * 100),
  };
}

async function orientedSize(input: Buffer) {
  const meta = await sharp(input, { failOn: 'error' }).metadata();
  if (!meta.width || !meta.height) throw new PhotoError('This file is not a readable photo.');
  const swap = (meta.orientation ?? 1) >= 5;
  return { width: swap ? meta.height : meta.width, height: swap ? meta.width : meta.height };
}

/** Size and background of a photo, from a small copy. */
export async function checkPhoto(input: Buffer): Promise<PhotoCheck> {
  const { width, height } = await orientedSize(input);
  const { data, info } = await sharp(input, { failOn: 'error' }).rotate().flatten({ background: '#ffffff' })
    .resize(240, 240, { fit: 'inside' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const stats = borderStats(data, info.width, info.height);
  return {
    width, height, white_border: Math.round(stats.white * 100), uniform_border: Math.round(stats.uniform * 100),
    content: contentBox(data, info.width, info.height),
  };
}

/**
 * The plain background around the product, found by growing from the edges through pixels
 * close to the background colour and to their neighbour. Stops at the product's outline.
 */
export function backgroundMask(data: Uint8Array | Buffer, width: number, height: number, background: Rgb, ceiling = 255): Uint8Array {
  const mask = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  let top = 0;
  // Background is close to its typical colour, or light and nearly grey (studio gradients).
  // Never lighter than the backdrop itself, so white products (cauliflower, a bowl) stay whole.
  // Gradient backdrops are not painted: they cannot be told from pale produce reliably.
  const nearBackground = (p: number) => pixelLuminance(data, p * 3) <= ceiling && dist2(data, p * 3, background) <= 58 * 58;
  const push = (p: number) => { mask[p] = 1; stack[top++] = p; };
  for (let x = 0; x < width; x++) {
    for (const p of [x, (height - 1) * width + x]) if (!mask[p] && nearBackground(p)) push(p);
  }
  for (let y = 0; y < height; y++) {
    for (const p of [y * width, y * width + width - 1]) if (!mask[p] && nearBackground(p)) push(p);
  }
  while (top > 0) {
    const p = stack[--top];
    const x = p % width;
    const neighbours = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width];
    for (const q of neighbours) {
      if (q < 0 || q >= width * height || mask[q] || !nearBackground(q)) continue;
      const step = dist2(data, q * 3, [data[p * 3], data[p * 3 + 1], data[p * 3 + 2]]);
      if (step <= 14 * 14) push(q);
    }
  }
  return mask;
}

export type CleanReport = {
  source_width: number;
  source_height: number;
  /** The plain background was painted white. */
  whitened: boolean;
  /** The finished photo sits on white. */
  white_background: boolean;
  /** Smaller than 600 pixels on its short side: worth replacing with a sharper photo. */
  low_resolution: boolean;
  size: number;
};

/**
 * A clean product photo: plain light backgrounds turned white, empty edges trimmed, centred
 * on a white square, and saved as WebP at each of PHOTO_SIZES (never enlarged past its own size).
 * Busy backgrounds (a market stall, a tree) are left as they are and reported.
 */
export async function cleanPhoto(input: Buffer): Promise<{ files: Record<PhotoSize, Buffer>; report: CleanReport }> {
  const source = await orientedSize(input);
  const { data, info } = await sharp(input, { failOn: 'error' }).rotate().flatten({ background: '#ffffff' })
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const stats = borderStats(data, width, height);
  let raster: Buffer = data;
  let whitened = false;
  // Only a plain, light background is painted: a white product on white stays untouched,
  // and nothing is painted when it would swallow most of the picture.
  if (stats.uniform >= 0.85 && stats.white < 0.97 && luminance(stats.median) >= 150) {
    const mask = backgroundMask(data, width, height, stats.median, stats.ceiling);
    let covered = 0;
    for (let p = 0; p < mask.length; p++) covered += mask[p];
    const share = covered / mask.length;
    if (share > 0.04 && share < 0.85) {
      raster = Buffer.from(data);
      for (let p = 0; p < mask.length; p++) {
        if (mask[p]) {
          raster[p * 3] = raster[p * 3 + 1] = raster[p * 3 + 2] = 255;
        } else {
          // Soften the outline so no grey fringe is left from the old background.
          const x = p % width;
          const edge = (x > 0 && mask[p - 1]) || (x < width - 1 && mask[p + 1]) || (p >= width && mask[p - width]) || (p + width < mask.length && mask[p + width]);
          if (edge) for (let k = 0; k < 3; k++) raster[p * 3 + k] = Math.round(raster[p * 3 + k] * 0.6 + 255 * 0.4);
        }
      }
      whitened = true;
    }
  }

  const raw = { raw: { width, height, channels: 3 as const } };
  let trimmed: { data: Buffer; info: sharp.OutputInfo };
  try {
    trimmed = await sharp(raster, raw).trim({ background: '#ffffff', threshold: 14 }).png().toBuffer({ resolveWithObject: true });
  } catch {
    trimmed = await sharp(raster, raw).png().toBuffer({ resolveWithObject: true });
  }
  const side = Math.round(Math.max(trimmed.info.width, trimmed.info.height) * (whitened || stats.white >= 0.9 ? 1.12 : 1));
  // Even white space on every side, so products sit in the middle of the square.
  const { width: trimmedWidth, height: trimmedHeight } = trimmed.info;
  const padX = side - trimmedWidth, padY = side - trimmedHeight;
  const square = await sharp(trimmed.data)
    .extend({ left: padX >> 1, right: padX - (padX >> 1), top: padY >> 1, bottom: padY - (padY >> 1), background: '#ffffff' })
    .flatten({ background: '#ffffff' }).png().toBuffer();

  const files = {} as Record<PhotoSize, Buffer>;
  for (const size of PHOTO_SIZES) {
    files[size] = await sharp(square).resize(Math.min(size, side), Math.min(size, side), { kernel: 'lanczos3' })
      .sharpen({ sigma: 0.5 }).webp({ quality: size === 400 ? 74 : 80, effort: 5 }).toBuffer();
  }
  const after = await checkPhoto(files[400]);
  return {
    files,
    report: {
      source_width: source.width,
      source_height: source.height,
      whitened,
      white_background: after.white_border >= 85,
      low_resolution: Math.min(source.width, source.height) < 600,
      size: side,
    },
  };
}

/* ----------------------------------------------------------- safe download */

const USER_AGENT = 'SaplayaPhotoFinder/1.0';

function privateAddress(address: string): boolean {
  const v4 = address.startsWith('::ffff:') ? address.slice(7) : address;
  if (isIP(v4) === 4) {
    const [a, b] = v4.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const lower = address.toLowerCase();
  return lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
}

async function assertPublicHost(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((entry) => entry.address);
  if (!addresses.length || addresses.some(privateAddress)) throw new PhotoError('This photo address cannot be used.');
}

/** Downloads a photo from a public https address, following at most three redirects. */
export async function downloadPhoto(url: string, maxBytes = 15 * 1024 * 1024): Promise<Buffer> {
  let current: URL;
  try {
    current = new URL(url);
  } catch {
    throw new PhotoError('Enter a valid photo address.');
  }
  for (let hop = 0; hop < 4; hop++) {
    if (current.protocol !== 'https:') throw new PhotoError('Only https photo addresses can be used.');
    await assertPublicHost(current.hostname);
    const request = () => fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
    });
    let response = await request();
    // Photo libraries slow down bursts: wait a moment and try once more.
    if (response.status === 429 || response.status === 503) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      response = await request();
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) break;
      current = new URL(location, current);
      continue;
    }
    if (!response.ok || !response.body) throw new PhotoError(`The photo could not be downloaded (HTTP ${response.status}).`);
    if (!(response.headers.get('content-type') ?? '').startsWith('image/')) throw new PhotoError('That address is not a photo.');
    if (Number(response.headers.get('content-length') ?? 0) > maxBytes) throw new PhotoError('That photo is too large.');
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new PhotoError('That photo is too large.');
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  }
  throw new PhotoError('The photo address redirects too many times.');
}

/* ------------------------------------------------------------ photo finder */

export type PhotoCandidate = {
  id: string;
  source: 'Wikimedia Commons' | 'Openverse';
  title: string;
  author: string | null;
  /** Short licence name, e.g. "CC BY-SA 4.0" or "CC0". Only licences that allow business use and edits are kept. */
  license: string;
  license_url: string | null;
  page_url: string;
  image_url: string;
  thumb_url: string;
  width: number | null;
  height: number | null;
};

const ALLOWED_LICENSE = /^(cc0|pdm|public domain|pd\b|cc[ -]by(-sa)?([ -]\d(\.\d)?)?$)/i;
const stripHtml = (value: string) => value.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();

export function licenseAllowed(license: string) {
  const name = license.trim();
  return ALLOWED_LICENSE.test(name) && !/\b(nc|nd)\b/i.test(name);
}

export async function searchWikimedia(query: string, limit = 12): Promise<PhotoCandidate[]> {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  for (const [key, value] of Object.entries({
    action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrnamespace: '6',
    gsrsearch: `${query} filetype:bitmap`, gsrlimit: String(limit), prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1600',
  })) url.searchParams.set(key, value);
  type WikimediaBody = { error?: { code?: string }; query?: { pages?: Array<{ pageid: number; title: string; imageinfo?: Array<Record<string, any>> }> } };
  let body: WikimediaBody = {};
  // Commons often answers 429 or "search too busy" for a moment; one retry after a pause usually works.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 1500));
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': USER_AGENT } });
    const busy = response.status === 429 || response.status === 503;
    if (!response.ok && !busy) return [];
    body = busy ? {} : await response.json() as WikimediaBody;
    if (!busy && body.error?.code !== 'cirrussearch-too-busy-error') break;
  }
  return (body.query?.pages ?? []).flatMap((page) => {
    const info = page.imageinfo?.[0];
    const meta = info?.extmetadata ?? {};
    const license = String(meta.LicenseShortName?.value ?? '').trim();
    if (!info?.thumburl || !/^image\/(jpeg|png|webp)$/.test(info.mime ?? '') || !licenseAllowed(license)) return [];
    const thumb = String(info.thumburl).replace(/\/1600px-/, '/640px-');
    return [{
      id: `wikimedia-${page.pageid}`,
      source: 'Wikimedia Commons' as const,
      title: stripHtml(String(meta.ObjectName?.value ?? page.title.replace(/^File:/, ''))).slice(0, 140),
      author: meta.Artist?.value ? stripHtml(String(meta.Artist.value)).slice(0, 120) || null : null,
      license,
      license_url: meta.LicenseUrl?.value ? String(meta.LicenseUrl.value) : null,
      page_url: String(info.descriptionurl),
      image_url: String(info.thumburl),
      thumb_url: thumb,
      width: typeof info.width === 'number' ? info.width : null,
      height: typeof info.height === 'number' ? info.height : null,
    }];
  });
}

export async function searchOpenverse(query: string, limit = 12): Promise<PhotoCandidate[]> {
  const url = new URL('https://api.openverse.org/v1/images/');
  url.searchParams.set('q', query);
  url.searchParams.set('license_type', 'commercial,modification');
  url.searchParams.set('page_size', String(limit));
  url.searchParams.set('mature', 'false');
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': USER_AGENT } });
  if (!response.ok) return [];
  const body = await response.json() as { results?: Array<Record<string, any>> };
  return (body.results ?? []).flatMap((item) => {
    const code = String(item.license ?? '').toLowerCase();
    const license = code === 'cc0' ? 'CC0' : code === 'pdm' ? 'Public domain' : `CC ${code.toUpperCase()}${item.license_version ? ` ${item.license_version}` : ''}`;
    if (!item.url || !item.foreign_landing_url || !licenseAllowed(license)) return [];
    return [{
      id: `openverse-${item.id}`,
      source: 'Openverse' as const,
      title: String(item.title ?? 'Untitled').slice(0, 140),
      author: item.creator ? String(item.creator).slice(0, 120) : null,
      license,
      license_url: item.license_url ? String(item.license_url) : null,
      page_url: String(item.foreign_landing_url),
      image_url: String(item.url),
      thumb_url: String(item.thumbnail ?? item.url),
      width: typeof item.width === 'number' ? item.width : null,
      height: typeof item.height === 'number' ? item.height : null,
    }];
  });
}

/** Titles that point to drawings, old book plates, dishes or merchandise rather than the product itself. */
const NOT_A_PRODUCT_PHOTO = /illustrat|drawing|sticker|vector|clip ?art|cartoon|icon|logo|diagram|painting|engraving|lithograph|\(1[5-9]\d\d\)|recipe|\bpie\b|soap|cocktail|t-?shirt|poster/i;

export function titleLooksOff(title: string) {
  return NOT_A_PRODUCT_PHOTO.test(title);
}

/** Score from the pixels alone: white plain background first, then sharpness (size). */
export function heuristicScore(check: PhotoCheck) {
  const resolution = Math.min(1, Math.min(check.width, check.height) / 1000);
  return Math.round(55 * (check.white_border / 100) + 15 * (check.uniform_border / 100) + 30 * resolution);
}
