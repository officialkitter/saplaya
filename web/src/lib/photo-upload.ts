import { fetchAdmin, getSupabase } from '@/lib/supabase';
import { UserFacingError } from '@/lib/user-facing-error';

/** Longest side sent to the server. Phone photos (4000 px, 5–12 MB) become about 300–700 KB. */
export const MAX_UPLOAD_SIDE = 2000;

/** Width and height that fit inside `max` on both sides, keeping the shape. Never enlarges. */
export function fitWithin(width: number, height: number, max = MAX_UPLOAD_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export class PhotoReadError extends UserFacingError {}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Some browsers (older Safari) only decode through <img>; try that below.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new PhotoReadError('This phone saved the photo in a format the browser cannot open. Choose another photo, or on iPhone set Settings > Camera > Formats to Most Compatible.');
  }
}

/**
 * Turns any photo the browser can show (JPG, PNG, WebP, and HEIC on iPhone) into a JPEG of at most
 * 2000 px, upright, so large phone photos upload quickly and the server can always read them.
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  if (file.type && !file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) {
    throw new PhotoReadError('Choose a photo (an image file).');
  }
  const image = await decode(file);
  try {
    const size = fitWithin(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new PhotoReadError('This browser could not prepare the photo. Try another browser.');
    // Transparent PNGs get white behind them instead of black.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(image.source, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new PhotoReadError('This browser could not prepare the photo. Try another browser.');
    return blob;
  } finally {
    image.close();
  }
}

/**
 * Uploads a photo from the device to the catalog photo store, then cleans it on the server
 * (white background when plain, trimmed, small/medium/large copies). Keeps the upload if cleaning fails.
 */
export async function uploadProductPhoto(file: File): Promise<{ url: string; cleaned: boolean }> {
  const photo = await shrinkPhoto(file);
  const signed = await fetchAdmin<{ path: string; token: string; public_url: string }>('/admin/catalog-photo-upload', {
    method: 'POST',
    body: JSON.stringify({ content_type: 'image/jpeg' }),
  });
  const { error } = await getSupabase().storage.from('catalog-product-images')
    .uploadToSignedUrl(signed.path, signed.token, photo, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  try {
    const prepared = await fetchAdmin<{ image_url: string }>('/admin/photos/prepare', { method: 'POST', body: JSON.stringify({ image_url: signed.public_url }) });
    return { url: prepared.image_url, cleaned: true };
  } catch {
    return { url: signed.public_url, cleaned: false };
  }
}
