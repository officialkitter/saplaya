/** Cleaned photos end in -w1200.webp and also exist at 400 and 800 pixels wide. */
const CLEAN_PHOTO = /-w(400|800|1200)\.webp$/;

/** The photo at the width a screen needs; photos not yet cleaned are used as they are. */
export function photoSizeUrl(url: string, size: 400 | 800 | 1200): string {
  return CLEAN_PHOTO.test(url) ? url.replace(CLEAN_PHOTO, `-w${size}.webp`) : url;
}

/** A white tile with the product's name, for a product without a photo. */
export function generatedProductPhotoUri(name: string): string {
  const safeName = name.trim().slice(0, 28).replace(/[&<>"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800"><rect width="800" height="800" fill="#ffffff"/><circle cx="400" cy="336" r="184" fill="#eef7ef"/><text x="400" y="624" text-anchor="middle" font-family="Arial" font-size="44" font-weight="700" fill="#203528">${safeName || 'Fresh product'}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
