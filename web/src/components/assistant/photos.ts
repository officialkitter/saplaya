'use client';

export type ChatPhoto = {
  mime: 'image/jpeg';
  /** Base64 without the data: prefix, as the API expects. */
  data: string;
  /** A small preview for the chat. */
  preview: string;
};

/** Up to this many photos in one message. */
export const PHOTOS_PER_MESSAGE = 3;

/**
 * Makes a photo small enough to send quickly (longest side 1024 px, JPEG): enough for the model to
 * read a shopping list or recognise produce, and usually under 200 KB on a slow connection.
 */
export async function shrinkPhoto(file: File, longest = 1024): Promise<ChatPhoto> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo.');
  const bitmap = await loadBitmap(file);
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This photo could not be read.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  if ('close' in bitmap && typeof bitmap.close === 'function') bitmap.close();
  const url = canvas.toDataURL('image/jpeg', 0.82);
  const thumb = document.createElement('canvas');
  const thumbScale = Math.min(1, 160 / Math.max(width, height));
  thumb.width = Math.round(width * thumbScale);
  thumb.height = Math.round(height * thumbScale);
  thumb.getContext('2d')?.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  return { mime: 'image/jpeg', data: url.slice(url.indexOf(',') + 1), preview: thumb.toDataURL('image/jpeg', 0.7) };
}

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions); } catch { /* fall back below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } catch {
    throw new Error('This photo could not be read. Try a JPEG or PNG.');
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
