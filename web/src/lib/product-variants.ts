import type { StorefrontProduct } from './storefront-contract';

/* ------------------------------------------------------------------ grades */

const GRADE_PATTERN = /[\s\-–—,/(]*\b(?:grade|daraja)\s*([abc])\b\)?/i;

/** "Avocado/ Parachichi- Grade B" → "B"; null when the name carries no grade. */
export function gradeLabel(name: string): string | null {
  const match = name.match(GRADE_PATTERN);
  return match ? match[1].toUpperCase() : null;
}

/** The product name without its grade, used as the shared title of merged listings. */
export function baseProductName(name: string): string {
  return name.replace(GRADE_PATTERN, '').replace(/[\s\-–—,/]+$/, '').trim() || name.trim();
}

function variantKey(product: Pick<StorefrontProduct, 'name' | 'category' | 'unit'>) {
  return `${product.category.toLocaleLowerCase()}|${product.unit.toLocaleLowerCase()}|${baseProductName(product.name).toLocaleLowerCase().replace(/\s+/g, ' ')}`;
}

export type ProductFamily = { lead: StorefrontProduct; variants: StorefrontProduct[] };

/**
 * Merges listings that are the same product in different grades (A, B, C) into one family.
 * The lead is the best grade available; the order of first appearance is kept.
 */
export function groupProductFamilies(products: StorefrontProduct[]): ProductFamily[] {
  const families = new Map<string, StorefrontProduct[]>();
  for (const product of products) {
    const key = gradeLabel(product.name) ? variantKey(product) : `id:${product.id}`;
    const members = families.get(key);
    if (members) members.push(product); else families.set(key, [product]);
  }
  return [...families.values()].map((members) => {
    const sorted = [...members].sort((a, b) => (gradeLabel(a.name) ?? 'Z').localeCompare(gradeLabel(b.name) ?? 'Z'));
    return { lead: sorted[0], variants: sorted.slice(1) };
  });
}

/** Listings in `candidates` that are other grades of `product` (same base name, category and unit). */
export function siblingGrades(product: StorefrontProduct, candidates: StorefrontProduct[]) {
  if (!gradeLabel(product.name)) return [];
  const key = variantKey(product);
  return candidates.filter((candidate) => candidate.id !== product.id && gradeLabel(candidate.name) && variantKey(candidate) === key);
}

/* ---------------------------------------------------------------- packages */

export type PackageId = 'essential' | 'classic' | 'premium';
export const PACKAGE_IDS: PackageId[] = ['essential', 'classic', 'premium'];

/** Every packaging feature; Premium includes all of them. */
export const PACKAGE_FEATURES = [
  { key: 'checked', label: 'Quality checked before dispatch' },
  { key: 'standard', label: 'Clean standard packing' },
  { key: 'sorted', label: 'Hand-sorted for even size' },
  { key: 'crate', label: 'Sturdy reusable bag or crate' },
  { key: 'washed', label: 'Washed and trimmed, ready to use' },
  { key: 'branded', label: 'Branded gift-ready pack' },
  { key: 'priority', label: 'Packed first for priority delivery' },
] as const;

type FeatureKey = typeof PACKAGE_FEATURES[number]['key'];

export const PACKAGES: Record<PackageId, { label: string; tagline: string; features: FeatureKey[] }> = {
  essential: { label: 'Essential', tagline: 'Everyday value', features: ['checked', 'standard'] },
  classic: { label: 'Classic', tagline: 'Sorted and sturdy', features: ['checked', 'standard', 'sorted', 'crate'] },
  premium: { label: 'Premium', tagline: 'Everything included', features: PACKAGE_FEATURES.map((feature) => feature.key) },
};

export type PackagePercentages = Record<PackageId, number>;
export const DEFAULT_PACKAGE_PERCENTAGES: PackagePercentages = { essential: 0, classic: 5, premium: 12 };

export function isPackageId(value: unknown): value is PackageId {
  return value === 'essential' || value === 'classic' || value === 'premium';
}

/** Unit price with the package add-on, rounded to whole TZS like the server. */
export function packagedUnitPrice(unitPrice: number, packageId: PackageId, percentages: PackagePercentages) {
  if (packageId === 'essential') return unitPrice;
  return Math.round((unitPrice * (100 + (percentages[packageId] ?? 0))) / 100);
}

/* ------------------------------------------------------------------- sizes */

export const MIN_LINE_TOTAL_TZS = 1000;

/** Sizes offered on the product page, in the product's own unit. */
export function sizeOptions(unit: string): { qty: number; label: string }[] {
  const value = unit.trim().toLocaleLowerCase();
  if (value === 'kg' || value === 'kilogram' || value === 'kilo') {
    return [
      { qty: 0.25, label: '250 g' },
      { qty: 0.5, label: '500 g' },
      { qty: 1, label: '1 kg' },
      { qty: 2, label: '2 kg' },
      { qty: 5, label: '5 kg' },
      { qty: 10, label: '10 kg' },
    ];
  }
  if (value === 'l' || value === 'litre' || value === 'liter' || value === 'ltr') {
    return [
      { qty: 0.5, label: '500 ml' },
      { qty: 1, label: '1 litre' },
      { qty: 2, label: '2 litres' },
      { qty: 5, label: '5 litres' },
    ];
  }
  return [1, 2, 3, 5, 10].map((qty) => ({ qty, label: `${qty} ${value || 'pc'}` }));
}

/** A size is offered only when one pack costs at least MIN_LINE_TOTAL_TZS. */
export function sizeAllowed(sizeQty: number, unitPriceTzs: number | null) {
  if (unitPriceTzs === null) return sizeQty >= 1;
  return sizeQty * unitPriceTzs >= MIN_LINE_TOTAL_TZS;
}

/** Featured products: the best wholesale savings first, then the freshest. */
export function pickFeatured(products: StorefrontProduct[], count = 5, excludeId?: string) {
  return [...products]
    .filter((product) => product.id !== excludeId && product.stock > 0)
    .sort((a, b) => {
      const saving = (product: StorefrontProduct) => (product.retail_price > 0 ? (product.retail_price - product.wholesale_price) / product.retail_price : 0);
      return saving(b) - saving(a) || Date.parse(b.harvested_at) - Date.parse(a.harvested_at);
    })
    .slice(0, count);
}
