import type { ProductVariant, StorefrontProduct } from './storefront-contract';

/* ------------------------------------------------------------------ grades */

const GRADE_PATTERN = /[\s\-–—,/(]*\b(?:grade|daraja)\s*([abc])\b\)?/i;

/** "Avocado/ Parachichi- Grade B" → "B"; null when the name carries no grade. */
export function gradeLabel(name: string): string | null {
  const match = name.match(GRADE_PATTERN);
  return match ? match[1].toUpperCase() : null;
}

/** The grade from the catalog when set, else from the name. */
export function productGrade(product: Pick<StorefrontProduct, 'name' | 'variant'>): string | null {
  return product.variant?.grade ?? gradeLabel(product.name);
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
    const key = product.variant?.family
      ? `family:${product.variant.family.id}`
      : gradeLabel(product.name) ? variantKey(product) : `id:${product.id}`;
    const members = families.get(key);
    if (members) members.push(product); else families.set(key, [product]);
  }
  return [...families.values()].map((members) => {
    const sorted = [...members].sort((a, b) => (productGrade(a) ?? 'Z').localeCompare(productGrade(b) ?? 'Z') || a.retail_price - b.retail_price);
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

/**
 * Every packaging detail and the level that first includes it. Choosing a level brings in
 * its details and those of the levels below it: Premium includes everything.
 */
export const PACKAGE_FEATURES = [
  { key: 'checked', level: 'essential', label: 'Quality checked before dispatch' },
  { key: 'standard', level: 'essential', label: 'Clean, food-safe packing' },
  { key: 'labelled', level: 'essential', label: 'Weighed and labelled with your order' },
  { key: 'carry', level: 'essential', label: 'Standard carry bag' },
  { key: 'sorted', level: 'classic', label: 'Hand-sorted for even size and ripeness' },
  { key: 'second_check', level: 'classic', label: 'Second quality check by a supervisor' },
  { key: 'crate', level: 'classic', label: 'Sturdy reusable crate or bag' },
  { key: 'separate', level: 'classic', label: 'Delicate items packed separately' },
  { key: 'washed', level: 'premium', label: 'Washed and trimmed, ready to use' },
  { key: 'cushioned', level: 'premium', label: 'Cushioned packing for delicate produce' },
  { key: 'harvest_label', level: 'premium', label: 'Harvest date on every label' },
  { key: 'branded', level: 'premium', label: 'Branded, gift-ready pack' },
  { key: 'priority', level: 'premium', label: 'Packed first for priority dispatch' },
] as const;

type FeatureKey = typeof PACKAGE_FEATURES[number]['key'];
const featuresUpTo = (levels: PackageId[]) => PACKAGE_FEATURES.filter((feature) => levels.includes(feature.level)).map((feature) => feature.key) as FeatureKey[];

export const PACKAGES: Record<PackageId, { label: string; tagline: string; features: FeatureKey[] }> = {
  essential: { label: 'Essential', tagline: 'Checked, clean and labelled', features: featuresUpTo(['essential']) },
  classic: { label: 'Classic', tagline: 'Hand-sorted in a sturdy crate', features: featuresUpTo(['essential', 'classic']) },
  premium: { label: 'Premium', tagline: 'Washed, gift-ready, packed first', features: featuresUpTo(['essential', 'classic', 'premium']) },
};

export const PACKAGE_LEVEL: Record<PackageId, number> = { essential: 0, classic: 1, premium: 2 };

export function isPackageId(value: unknown): value is PackageId {
  return value === 'essential' || value === 'classic' || value === 'premium';
}

/**
 * Unit price with packaging, from the package prices the API sends with each product.
 * A guide only: the checkout quote is what is charged.
 */
export function packagedPrice(
  product: Pick<StorefrontProduct, 'retail_price' | 'wholesale_price' | 'package_prices'>,
  basePrice: number,
  packageId: PackageId,
): number {
  if (packageId === 'essential') return basePrice;
  const prices = product.package_prices?.[packageId];
  if (!prices) return basePrice;
  if (basePrice === product.retail_price) return prices.retail;
  if (basePrice === product.wholesale_price) return prices.wholesale;
  return product.retail_price > 0 ? Math.round((basePrice * prices.retail) / product.retail_price) : basePrice;
}

/* ------------------------------------------------------------------- sizes */

/** Basket lines worth less than this are left out of an order (the server checks the same). */
export const MIN_LINE_TOTAL_TZS = 1000;

/** Whether a basket line is worth enough to be ordered; unpriced lines are left to the server. */
export function lineCounts(lineTotal: number | null) {
  return lineTotal === null || lineTotal >= MIN_LINE_TOTAL_TZS;
}

/** "3 pieces", "1 bunch", "2.5 kg": counted units take a plural, weights and volumes do not. */
export function quantityLabel(qty: number, unit: string) {
  const amount = Number.isInteger(qty) ? String(qty) : String(Math.round(qty * 1000) / 1000);
  const name = unit.trim();
  if (qty === 1 || isWeighed(name) || /s$/i.test(name)) return `${amount} ${name}`;
  return `${amount} ${/(ch|sh|x)$/i.test(name) ? `${name}es` : `${name}s`}`;
}

const WEIGHED_UNITS = new Set(['kg', 'kilogram', 'kilo', 'l', 'litre', 'liter', 'ltr']);
/** Sold by weight or volume, so halves and quarters can be bought. */
export function isWeighed(unit: string) {
  return WEIGHED_UNITS.has(unit.trim().toLocaleLowerCase());
}

/** Sizes offered on the product page, in the product's own unit. */
export function sizeOptions(unit: string): { qty: number; label: string }[] {
  const value = unit.trim().toLocaleLowerCase();
  if (value === 'kg' || value === 'kilogram' || value === 'kilo') {
    return [
      { qty: 0.1, label: '100 g' },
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
  const plural = (qty: number) => (qty === 1 || !value ? value || 'pc' : value.endsWith('s') ? value : value === 'bunch' ? 'bunches' : `${value}s`);
  return [1, 2, 3, 5, 10].map((qty) => ({ qty, label: `${qty} ${plural(qty)}` }));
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

/* -------------------------------------------------------- cabinet & drawers */

/** Smallest quantity per basket line: the drawer minimum, else no minimum (0). */
export function minimumQty(product: Pick<StorefrontProduct, 'variant'>): number {
  const value = product.variant?.min_order_qty;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** Pack sizes for the product page: the drawer's configured packs, else the defaults for its unit. */
export function packChoices(product: Pick<StorefrontProduct, 'unit' | 'variant'>): { qty: number; label: string }[] {
  const packs = product.variant?.packs ?? [];
  return packs.length ? packs.map((pack) => ({ qty: pack.qty, label: pack.label })) : sizeOptions(product.unit);
}

export type FixedDimension = 'variety' | 'color' | 'tier' | 'grade' | 'origin' | 'size_class' | 'cultivation' | 'condition' | 'ripeness';
/** A fixed option, or one admin added to the product ("custom:Cut"). */
export type DrawerDimension = FixedDimension | `custom:${string}`;
const CUSTOM_PREFIX = 'custom:';
const isCustom = (key: DrawerDimension): key is `custom:${string}` => key.startsWith(CUSTOM_PREFIX);

/** The drawers of a product's cabinet, in the order shoppers choose them. */
export const DRAWER_DIMENSIONS: { key: FixedDimension; label: string }[] = [
  { key: 'variety', label: 'Type' },
  { key: 'color', label: 'Colour' },
  { key: 'tier', label: 'Class' },
  { key: 'grade', label: 'Grade' },
  { key: 'origin', label: 'Origin' },
  { key: 'size_class', label: 'Size' },
  { key: 'cultivation', label: 'Cultivation' },
  { key: 'condition', label: 'Condition' },
  { key: 'ripeness', label: 'Ripeness' },
];

const VALUE_LABELS: Partial<Record<FixedDimension, Record<string, string>>> = {
  tier: { essential: 'Essential', classic: 'Classic', premium: 'Premium' },
  size_class: { small: 'Small', medium: 'Medium', large: 'Large' },
  cultivation: { organic: 'Organic', conventional: 'Conventional' },
  condition: { fresh: 'Fresh', dried: 'Dried' },
  ripeness: { ripe: 'Ripe, ready to eat', ready_soon: 'Ripens in 2-3 days', green: 'Green, for cooking' },
  color: { red: 'Red', green: 'Green', yellow: 'Yellow', orange: 'Orange', purple: 'Purple', white: 'White', black: 'Black', brown: 'Brown', mixed: 'Mixed colours' },
};

/** Stands for "not set" on a drawer when its siblings set that option. */
export const NOT_SET = '__standard';

/** Colour dot for colour options; "mixed" shows the colours together. */
export const COLOR_SWATCH: Record<string, string> = {
  red: '#C62828', green: '#2E7D32', yellow: '#FFD54F', orange: '#EF6C00', purple: '#6A1B9A', white: '#FFFFFF', black: '#212121', brown: '#6D4C41',
  mixed: 'conic-gradient(#C62828 0 33%, #2E7D32 0 66%, #FFD54F 0)',
};

/** The option in a few words, e.g. "Red · Grade A"; empty for a product without options. */
export function optionLabel(product: Pick<StorefrontProduct, 'variant'>): string {
  return product.variant?.label ?? '';
}

/** "Apple (Red · Grade A)" where one line has to say everything (assistant, lists, page titles). */
export function labeledName(product: Pick<StorefrontProduct, 'name' | 'variant'>): string {
  const label = optionLabel(product);
  return label ? `${product.name} (${label})` : product.name;
}

export function drawerValue(product: Pick<StorefrontProduct, 'name' | 'variant'>, key: DrawerDimension): string | null {
  if (key === 'grade') return productGrade(product);
  if (isCustom(key)) {
    const name = key.slice(CUSTOM_PREFIX.length).toLocaleLowerCase('en');
    return product.variant?.custom?.find((option) => option.name.toLocaleLowerCase('en') === name)?.value ?? null;
  }
  return (product.variant?.[key as keyof ProductVariant] as string | null | undefined) ?? null;
}

/** Every option these drawers use: the fixed ones in order, then the ones admin added. */
export function dimensionsOf(drawers: Pick<StorefrontProduct, 'variant'>[]): { key: DrawerDimension; label: string }[] {
  const custom = new Map<string, string>();
  for (const drawer of drawers) {
    for (const option of drawer.variant?.custom ?? []) {
      const id = option.name.toLocaleLowerCase('en');
      if (!custom.has(id)) custom.set(id, option.name);
    }
  }
  const extra = [...custom.values()].sort((a, b) => a.localeCompare(b, 'en'))
    .map((name) => ({ key: `${CUSTOM_PREFIX}${name}` as DrawerDimension, label: name }));
  return [...DRAWER_DIMENSIONS, ...extra];
}

/** The value as a choice, with "not set" as its own choice. */
export function optionValue(product: Pick<StorefrontProduct, 'name' | 'variant'>, key: DrawerDimension): string {
  return drawerValue(product, key) ?? NOT_SET;
}

/** A value with its meaning, for one-line titles: "Grade A", "Premium", "From Mtwara". */
export function drawerValueLabel(key: DrawerDimension, value: string) {
  if (value === NOT_SET) return choiceLabel(key, value);
  if (key === 'grade') return `Grade ${value}`;
  return isCustom(key) ? value : VALUE_LABELS[key]?.[value] ?? value;
}

/** A value under its own heading, so words are not repeated: "A" under Grade, "Mtwara" under Origin. */
export function choiceLabel(key: DrawerDimension, value: string) {
  if (value === NOT_SET) return key === 'color' ? 'Assorted' : 'Standard';
  if (key === 'grade') return value;
  return isCustom(key) ? value : VALUE_LABELS[key]?.[value] ?? value;
}

const ORDER: Partial<Record<FixedDimension, string[]>> = {
  tier: ['essential', 'classic', 'premium'], grade: ['A', 'B', 'C'], size_class: ['small', 'medium', 'large'],
  ripeness: ['ripe', 'ready_soon', 'green'],
};

/** Options on which the drawers differ, with their values in a stable order ("Standard" last). */
export function drawerDimensions(drawers: StorefrontProduct[]) {
  return dimensionsOf(drawers).flatMap(({ key, label }) => {
    const values = [...new Set(drawers.map((drawer) => optionValue(drawer, key)))];
    if (values.length < 2) return [];
    const rank = (value: string) => (value === NOT_SET ? 99 : isCustom(key) ? 50 : ORDER[key]?.indexOf(value) ?? 50);
    return [{ key, label, values: values.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)) }];
  });
}

/** Options every drawer shares, shown once as the product's details. */
export function sharedDetails(product: StorefrontProduct, drawers: StorefrontProduct[]) {
  const varying = new Set(drawerDimensions(drawers.length ? drawers : [product]).map((dimension) => dimension.key));
  return dimensionsOf([product, ...drawers]).flatMap(({ key, label }) => {
    const value = drawerValue(product, key);
    return value && !varying.has(key) ? [{ key, label, value, text: choiceLabel(key, value) }] : [];
  });
}

/**
 * The drawer to open when a shopper changes one option: it must have the new value and
 * keeps as many of the current drawer's other options as possible, then the lower price.
 */
export function drawerFor(drawers: StorefrontProduct[], current: StorefrontProduct, key: DrawerDimension, value: string) {
  const candidates = drawers.filter((drawer) => optionValue(drawer, key) === value);
  const all = dimensionsOf(drawers);
  const score = (drawer: StorefrontProduct) => all
    .filter((dimension) => dimension.key !== key && optionValue(drawer, dimension.key) === optionValue(current, dimension.key)).length;
  return candidates.sort((a, b) => score(b) - score(a) || a.retail_price - b.retail_price)[0] ?? null;
}

/** "Red · Grade A · Premium": the options that tell this drawer apart from its siblings. */
export function drawerTitle(product: StorefrontProduct, drawers: StorefrontProduct[]) {
  const pool = drawers.length ? drawers : [product];
  // Any option that is not the same on every drawer, including ones only some drawers have.
  const keys = dimensionsOf(pool).filter(({ key }) => new Set(pool.map((drawer) => drawerValue(drawer, key))).size > 1).map(({ key }) => key);
  return keys.map((key) => {
    const value = drawerValue(product, key);
    return value ? drawerValueLabel(key, value) : null;
  }).filter(Boolean).join(' · ');
}

/** True when the drawers differ on at least one option, so option choices can reach all of them. */
export function drawersComplete(drawers: StorefrontProduct[]) {
  return drawerDimensions(drawers).length > 0;
}
