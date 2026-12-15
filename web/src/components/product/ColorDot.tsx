import { COLOR_SWATCH } from '@/lib/product-variants';

/** A small colour sample beside a colour option. Decorative: the colour is always named in text too. */
export function ColorDot({ color }: { color: string | null | undefined }) {
  const swatch = color ? COLOR_SWATCH[color] : undefined;
  if (!swatch) return null;
  return <span aria-hidden className="mr-1.5 inline-block h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-black/15" style={{ background: swatch }} />;
}
