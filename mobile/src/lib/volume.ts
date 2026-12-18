import { Mode, Product } from '../types';

export type VolumeTier = 'retail' | 'wholesale' | 'bulk' | 'mega_bulk';
/** How the shopper browses. Mixed shows retail and wholesale together; every line is priced by its own quantity. */
export type BaseMode = 'retail' | 'wholesale' | 'mixed';
export const BASE_MODES: { value: BaseMode; label: string }[] = [
  { value: 'retail', label: 'Retail' },
  { value: 'wholesale', label: 'Wholesale' },
  { value: 'mixed', label: 'Mixed' },
];
const TIER_ORDER: VolumeTier[] = ['retail', 'wholesale', 'bulk', 'mega_bulk'];
/** The tiers present in a basket, in order. More than one means a mixed basket. */
export function basketTiers(lines: { product: Product; qty: number }[]): VolumeTier[] {
  const found = new Set(lines.map(({ product, qty }) => volumeTier(product, qty, 'retail')));
  return TIER_ORDER.filter((tier) => found.has(tier));
}

export function quickAddQuantity(product: Pick<Product, 'stock' | 'wholesale_min_qty'>, currentQty: number, mode: BaseMode): number {
  const minimum = mode === 'wholesale' ? Math.max(1, product.wholesale_min_qty) : 1;
  const increment = currentQty < minimum ? minimum - currentQty : 1;
  return currentQty + increment <= Math.min(product.stock, 10000) ? increment : 0;
}

export function volumeTier(product: Product, qty: number, _mode: Mode | BaseMode): VolumeTier {
  const wholesaleMinimum = Math.max(1, product.wholesale_min_qty);
  if (qty >= wholesaleMinimum * 100) return 'mega_bulk';
  if (qty >= wholesaleMinimum * 10) return 'bulk';
  if (qty >= wholesaleMinimum) return 'wholesale';
  return 'retail';
}

export function volumePrice(product: Product, qty: number, mode: Mode | BaseMode): number | null {
  const tier = volumeTier(product, qty, mode);
  if (tier === 'mega_bulk') {
    return typeof product.mega_bulk_price === 'number' && Number.isFinite(product.mega_bulk_price)
      ? product.mega_bulk_price
      : null;
  }
  if (tier === 'bulk') {
    return typeof product.bulk_price === 'number' && Number.isFinite(product.bulk_price)
      ? product.bulk_price
      : null;
  }
  if (tier === 'wholesale') return product.wholesale_price;
  return product.retail_price;
}

export function volumeTierLabel(tier: VolumeTier): string {
  if (tier === 'mega_bulk') return 'Mega-bulk';
  if (tier === 'bulk') return 'Bulk';
  if (tier === 'wholesale') return 'Wholesale';
  return 'Retail';
}

export function unlockedVolumeTier(product: Product, previousQty: number, nextQty: number, mode: Mode | BaseMode): 'bulk' | 'mega_bulk' | null {
  if (nextQty <= previousQty) return null;
  const previous = volumeTier(product, previousQty, mode);
  const next = volumeTier(product, nextQty, mode);
  if (previous === next || (next !== 'bulk' && next !== 'mega_bulk')) return null;
  return next;
}

export function orderMode(lines: { product: Product; qty: number }[], _preferredMode: BaseMode): Mode {
  let mode: Mode = 'retail';
  for (const { product, qty } of lines) {
    const tier = volumeTier(product, qty, 'retail');
    if (tier === 'mega_bulk' || (tier === 'bulk' && mode !== 'mega_bulk')
      || (tier === 'wholesale' && mode === 'retail')) mode = tier;
  }
  return mode;
}
