import type { ShopMode } from './volume';
import { MIN_LINE_TOTAL_TZS, isWeighed } from './product-variants';
import type { StorefrontProduct } from './storefront-contract';

export type ProductGroup = 'horticulture' | 'grains' | 'essentials';

/** Storefront groups. "Horticulture" was previously labelled "Holisticare". */
export const PRODUCT_GROUPS: { key: ProductGroup; title: string; description: string }[] = [
  { key: 'horticulture', title: 'Horticulture', description: 'Vegetables, fruits, herbs and other garden produce.' },
  { key: 'grains', title: 'Grains & pulses', description: 'Everyday grains, cereals, beans and pulses.' },
  { key: 'essentials', title: 'Cooking essentials', description: 'Pantry staples including oils, sauces, spices and more.' },
];

const HORTICULTURE = /fruit|veget|produce|leaf|herb|flower/;
const GRAINS = /grain|pulse|legume|bean|rice|maize|millet|cereal/;

export function productGroup(category: string): ProductGroup {
  const value = category.toLocaleLowerCase();
  if (GRAINS.test(value)) return 'grains';
  if (HORTICULTURE.test(value)) return 'horticulture';
  return 'essentials';
}

/** Made or packed goods (cooking oil, flour, sugar, salt…) are not grown, so they have no harvest. */
const MADE_GOODS = /oil|cooking|essential|pantry|flour|sugar|salt|sauce|condiment|snack|drink|beverage|match|soap/;

/**
 * Whether harvest wording fits a listing: only produce that grows, and only from farms.
 * Market vendors buy and resell, so their goods are never described as harvested.
 */
export function isGrown(product: { category?: string | null; name?: string | null; seller?: { channel?: string } | null }) {
  if (product.seller?.channel === 'market') return false;
  return !MADE_GOODS.test(`${product.category ?? ''} ${product.name ?? ''}`.toLocaleLowerCase());
}

export function isHorticulture(category: string) {
  return HORTICULTURE.test(category.toLocaleLowerCase());
}

export function harvestedWithinDay(product: Pick<StorefrontProduct, 'harvested_at' | 'category'> & Partial<Pick<StorefrontProduct, 'name' | 'seller'>>, now: number) {
  const harvested = Date.parse(product.harvested_at);
  const age = now - harvested;
  return isHorticulture(product.category) && isGrown(product) && now > 0 && Number.isFinite(harvested) && age >= 0 && age < 24 * 60 * 60 * 1000;
}

/** The smallest amount worth TZS 500: whole units, or quarter kilos and litres. */
export function smallestWorthwhile(product: Pick<StorefrontProduct, 'retail_price' | 'unit'>) {
  if (!(product.retail_price > 0)) return 1;
  const exact = MIN_LINE_TOTAL_TZS / product.retail_price;
  return isWeighed(product.unit) ? Math.max(0.25, Math.ceil(exact * 4) / 4) : Math.max(1, Math.ceil(exact));
}

/**
 * The quantity the basket button should set. Retail adds one (the first tap starts at an amount
 * worth at least TZS 500); in wholesale mode the first tap jumps straight to the wholesale minimum
 * so the wholesale price applies. Never exceeds stock.
 */
export function basketTarget(product: Pick<StorefrontProduct, 'stock' | 'wholesale_min_qty' | 'variant' | 'retail_price' | 'unit'>, currentQty: number, preferredMode: ShopMode) {
  const cap = Math.min(product.stock, 10000);
  if (cap <= 0) return 0;
  const first = currentQty <= 0 ? Math.max(1, smallestWorthwhile(product)) : 0;
  const next = preferredMode === 'wholesale'
    ? Math.max(currentQty + 1, Math.max(1, product.wholesale_min_qty), first)
    : Math.max(currentQty + 1, first);
  // A drawer with a minimum order starts at that minimum.
  const minimum = product.variant?.min_order_qty ?? 0;
  const target = Math.max(next, minimum);
  return target > cap ? (currentQty >= cap ? cap : cap >= minimum ? cap : currentQty) : target;
}

/** Short description until the catalog carries written ones. */
export function cardDescription(product: Pick<StorefrontProduct, 'name' | 'category' | 'unit' | 'farm_distance_km'>, fresh: boolean) {
  const parts = [`${product.category} sold per ${product.unit}`];
  if (fresh) parts.push('harvested within the last 24 hours');
  if (typeof product.farm_distance_km === 'number') parts.push(`from a farm ${product.farm_distance_km.toFixed(1)} km away`);
  const sentence = parts.join(', ');
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}
