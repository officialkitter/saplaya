import type { PackageId, Product } from '../types';

/** Smallest quantity per basket line for this listing; 0 when there is no minimum. */
export function minimumQty(product: Pick<Product, 'variant'>): number {
  const value = product.variant?.min_order_qty;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

type Dimension = 'variety' | 'color' | 'tier' | 'grade' | 'origin' | 'size_class' | 'cultivation' | 'condition' | 'ripeness';
const DIMENSIONS: Dimension[] = ['variety', 'color', 'tier', 'grade', 'origin', 'size_class', 'cultivation', 'condition', 'ripeness'];
const RIPENESS: Record<string, string> = { ripe: 'Ripe, ready to eat', ready_soon: 'Ripens in 2-3 days', green: 'Green, for cooking' };
const LABELS: Record<string, string> = {
  essential: 'Essential', classic: 'Classic', premium: 'Premium', small: 'Small', medium: 'Medium', large: 'Large',
  organic: 'Organic', conventional: 'Conventional', fresh: 'Fresh', dried: 'Dried',
  red: 'Red', green: 'Green', yellow: 'Yellow', orange: 'Orange', purple: 'Purple', white: 'White', black: 'Black', brown: 'Brown', mixed: 'Mixed colours',
};

/** Colour dot for a colour option; "mixed" is drawn as three dots. */
export const COLOR_SWATCH: Record<string, string[]> = {
  red: ['#C62828'], green: ['#2E7D32'], yellow: ['#FFD54F'], orange: ['#EF6C00'], purple: ['#6A1B9A'], white: ['#FFFFFF'], black: ['#212121'], brown: ['#6D4C41'],
  mixed: ['#C62828', '#2E7D32', '#FFD54F'],
};

/** The option in a few words, e.g. "Red · Grade A"; empty for a product without options. */
export function optionLabel(product: Pick<Product, 'variant'>): string {
  return product.variant?.label ?? '';
}

/** "Apple (Red · Grade A)" where one line has to say everything. */
export function labeledName(product: Pick<Product, 'name' | 'variant'>): string {
  const text = optionLabel(product);
  return text ? `${product.name} (${text})` : product.name;
}

type DrawerDimension = Dimension | `custom:${string}`;
const CUSTOM = 'custom:';
const isCustom = (key: DrawerDimension): key is `custom:${string}` => key.startsWith(CUSTOM);
const HEADINGS: Record<Dimension, string> = {
  variety: 'Type', color: 'Colour', tier: 'Class', grade: 'Grade', origin: 'Origin', size_class: 'Size',
  cultivation: 'Cultivation', condition: 'Condition', ripeness: 'Ripeness',
};

/** Stands for "not set" on a drawer when its siblings set that option. */
export const NOT_SET = '__standard';

function valueOf(product: Product, key: DrawerDimension): string | null {
  if (isCustom(key)) {
    const name = key.slice(CUSTOM.length).toLowerCase();
    return product.variant?.custom?.find((option) => option.name.toLowerCase() === name)?.value ?? null;
  }
  return (product.variant?.[key] as string | null | undefined) ?? null;
}

/** Every option these drawers use: the fixed ones in order, then the ones admin added. */
function dimensionsOf(drawers: Product[]): { key: DrawerDimension; label: string }[] {
  const custom = new Map<string, string>();
  for (const drawer of drawers) {
    for (const option of drawer.variant?.custom ?? []) {
      const id = option.name.toLowerCase();
      if (!custom.has(id)) custom.set(id, option.name);
    }
  }
  const extra = [...custom.values()].sort((a, b) => a.localeCompare(b)).map((name) => ({ key: `${CUSTOM}${name}` as DrawerDimension, label: name }));
  return [...DIMENSIONS.map((key) => ({ key: key as DrawerDimension, label: HEADINGS[key] })), ...extra];
}

function label(key: DrawerDimension, value: string) {
  if (value === NOT_SET) return key === 'color' ? 'Assorted' : 'Standard';
  if (isCustom(key)) return value;
  if (key === 'grade') return `Grade ${value}`;
  if (key === 'ripeness') return RIPENESS[value] ?? value;
  if (key === 'origin') return `From ${value}`;
  return LABELS[value] ?? value;
}

/** A value under its own heading, so words are not repeated: "A" under Grade, "Mtwara" under Origin. */
export function choiceLabel(key: DrawerDimension, value: string) {
  if (value === NOT_SET) return key === 'color' ? 'Assorted' : 'Standard';
  if (key === 'grade' || key === 'origin' || isCustom(key)) return value;
  if (key === 'ripeness') return RIPENESS[value] ?? value;
  return LABELS[value] ?? value;
}

export function optionValue(product: Product, key: DrawerDimension): string {
  return valueOf(product, key) ?? NOT_SET;
}

const ORDER: Partial<Record<Dimension, string[]>> = {
  tier: ['essential', 'classic', 'premium'], grade: ['A', 'B', 'C'], size_class: ['small', 'medium', 'large'], ripeness: ['ripe', 'ready_soon', 'green'],
};

/** Options on which the drawers differ, with their values in a stable order ("Standard" last). */
export function drawerDimensions(drawers: Product[]): { key: DrawerDimension; label: string; values: string[] }[] {
  return dimensionsOf(drawers).flatMap(({ key, label: heading }) => {
    const values = [...new Set(drawers.map((drawer) => optionValue(drawer, key)))];
    if (values.length < 2) return [];
    const rank = (value: string) => (value === NOT_SET ? 99 : isCustom(key) ? 50 : ORDER[key]?.indexOf(value) ?? 50);
    return [{ key, label: heading, values: values.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)) }];
  });
}

/**
 * The drawer to open when a shopper changes one option: it must have the new value and keeps
 * as many of the current drawer's other options as possible, then the lower price.
 */
export function drawerFor(drawers: Product[], current: Product, key: DrawerDimension, value: string): Product | null {
  const all = dimensionsOf(drawers);
  const score = (drawer: Product) => all.filter((d) => d.key !== key && optionValue(drawer, d.key) === optionValue(current, d.key)).length;
  return drawers.filter((drawer) => optionValue(drawer, key) === value)
    .sort((a, b) => score(b) - score(a) || a.retail_price - b.retail_price)[0] ?? null;
}

/** "Red · Grade A": the options that tell this listing apart from the others in its family. */
export function drawerTitle(product: Product, drawers: Product[]): string {
  const keys = dimensionsOf(drawers).map((d) => d.key).filter((key) => new Set(drawers.map((drawer) => valueOf(drawer, key))).size > 1);
  const parts = keys.map((key) => { const value = valueOf(product, key); return value ? label(key, value) : null; }).filter(Boolean);
  return parts.length ? parts.join(' · ') : optionLabel(product) || `per ${product.unit}`;
}

/** Each distinct option photo once, in drawer order, with the drawer it opens. */
export function optionPhotos(drawers: Product[]): { uri: string; drawer: Product }[] {
  const seen = new Set<string>();
  return drawers.flatMap((drawer) => {
    if (!drawer.image_url || seen.has(drawer.image_url)) return [];
    seen.add(drawer.image_url);
    return [{ uri: drawer.image_url, drawer }];
  });
}

/* ---------------------------------------------------------------- packaging */

export const PACKAGE_IDS: PackageId[] = ['essential', 'classic', 'premium'];

/** Every packaging detail and the level that first includes it; Premium includes everything. */
export const PACKAGE_FEATURES: { key: string; level: PackageId; label: string }[] = [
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
];

export const PACKAGE_LEVEL: Record<PackageId, number> = { essential: 0, classic: 1, premium: 2 };

/** Name, one-line promise and colours (platform green, yellow and white) for each level. */
export const PACKAGES: Record<PackageId, { label: string; tagline: string; color: string; ink: string; soft: string }> = {
  essential: { label: 'Essential', tagline: 'Checked, clean and labelled', color: '#FFFFFF', ink: '#2E7D32', soft: '#F1F8E9' },
  classic: { label: 'Classic', tagline: 'Hand-sorted in a sturdy crate', color: '#2E7D32', ink: '#FFFFFF', soft: '#E8F5E9' },
  premium: { label: 'Premium', tagline: 'Washed, gift-ready, packed first', color: '#FFD54F', ink: '#1B1B1B', soft: '#FFF8E1' },
};

/** The details a level includes: its own and those of the levels below it. */
export function packageFeatures(id: PackageId) {
  return PACKAGE_FEATURES.filter((feature) => PACKAGE_LEVEL[feature.level] <= PACKAGE_LEVEL[id]);
}

export function isPackageId(value: unknown): value is PackageId {
  return value === 'essential' || value === 'classic' || value === 'premium';
}

/** Unit price with packaging, from the prices the API sends with each product. A guide: the checkout quote is charged. */
export function packagedPrice(product: Pick<Product, 'retail_price' | 'wholesale_price' | 'package_prices'>, basePrice: number, pkg: PackageId | undefined): number {
  if (!pkg || pkg === 'essential') return basePrice;
  const prices = product.package_prices?.[pkg];
  if (!prices) return basePrice;
  if (basePrice === product.retail_price) return prices.retail;
  if (basePrice === product.wholesale_price) return prices.wholesale;
  return product.retail_price > 0 ? Math.round((basePrice * prices.retail) / product.retail_price) : basePrice;
}

/** Origin, farming and state, e.g. "From South Africa · Organic · Fresh". */
export function drawerFacts(product: Product): string {
  const variant = product.variant;
  if (!variant) return '';
  return [
    variant.cultivation ? LABELS[variant.cultivation] : null,
    variant.condition ? LABELS[variant.condition] : null,
  ].filter(Boolean).join(' · ');
}

/** Basket lines worth less than this are left out of an order (the server checks the same). */
export const MIN_LINE_TOTAL_TZS = 500;

export function lineCounts(lineTotal: number | null) {
  return lineTotal === null || lineTotal >= MIN_LINE_TOTAL_TZS;
}

const WEIGHED = new Set(['kg', 'kilogram', 'kilo', 'l', 'litre', 'liter', 'ltr']);
/** The smallest amount worth TZS 500: whole units, or quarter kilos and litres. */
export function smallestWorthwhile(product: Pick<Product, 'retail_price' | 'unit'>): number {
  if (!(product.retail_price > 0)) return 1;
  const exact = MIN_LINE_TOTAL_TZS / product.retail_price;
  return WEIGHED.has(product.unit.trim().toLowerCase()) ? Math.max(0.25, Math.ceil(exact * 4) / 4) : Math.max(1, Math.ceil(exact));
}

/* ---------------------------------------------------------------- option chips */

/**
 * How each option of a family shows on a product card, as small as it can be while still clear:
 * a colour dot for colours, "A B C" for grades, "S M L" for sizes, a short word otherwise.
 * `full` keeps the whole words for screen readers.
 */
export type OptionSwatch = { id: string; short: string; full: string; colors: string[] | null; soldOut: boolean };

const SHORT: Partial<Record<Dimension, Record<string, string>>> = {
  size_class: { small: 'S', medium: 'M', large: 'L' },
  tier: { essential: 'Ess', classic: 'Cls', premium: 'Prm' },
  ripeness: { ripe: 'Ripe', ready_soon: 'Soon', green: 'Green' },
  cultivation: { organic: 'Org', conventional: 'Std' },
  condition: { fresh: 'Fresh', dried: 'Dried' },
};

function shortValue(key: DrawerDimension, value: string | null) {
  if (!value) return 'Std';
  if (key === 'grade') return value.toUpperCase();
  const mapped = isCustom(key) ? undefined : SHORT[key]?.[value];
  if (mapped) return mapped;
  const word = value.replace(/_/g, ' ').trim().split(/\s+/)[0] ?? value;
  const nice = word.charAt(0).toUpperCase() + word.slice(1);
  return nice.length > 6 ? `${nice.slice(0, 5)}.` : nice;
}

export function optionSwatches(options: Product[]): { swatches: OptionSwatch[]; byColor: boolean; heading: string } {
  const dimensions = drawerDimensions(options);
  const keys = dimensions.map((dimension) => dimension.key);
  const byColor = keys.includes('color');
  // Colour is shown by the dot; the next option that differs (grade, size...) adds a short code.
  const textKeys = keys.filter((key) => key !== 'color').slice(0, byColor ? 1 : 2);
  const heading = dimensions.map((dimension) => dimension.label).slice(0, 2).join(' and ') || 'Option';
  const swatches = options.map((option) => {
    const colorValue = byColor ? valueOf(option, 'color') : null;
    return {
      id: option.id,
      short: textKeys.map((key) => shortValue(key, valueOf(option, key))).join(' '),
      full: drawerTitle(option, options) || optionLabel(option) || 'Standard',
      colors: byColor ? COLOR_SWATCH[colorValue ?? 'mixed'] ?? COLOR_SWATCH.mixed : null,
      soldOut: option.stock < 1,
    };
  });
  return { swatches, byColor, heading };
}

/**
 * One card per family, as on the website: the first listing of each family leads, and all of
 * its options (from the whole catalog, in stock first, then cheapest) ride along on the card.
 */
export function groupFamilies(products: Product[], catalog: Product[] = products): { lead: Product; options: Product[] }[] {
  const byFamily = new Map<string, Product[]>();
  for (const item of catalog) {
    const id = item.variant?.family?.id;
    if (!id) continue;
    const list = byFamily.get(id);
    if (list) list.push(item); else byFamily.set(id, [item]);
  }
  const seen = new Set<string>();
  return products.flatMap((product) => {
    const id = product.variant?.family?.id;
    if (!id) return [{ lead: product, options: [product] }];
    if (seen.has(id)) return [];
    seen.add(id);
    const options = [...(byFamily.get(id) ?? [product])]
      .sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0) || a.retail_price - b.retail_price);
    const lead = options.includes(product) ? product : options[0];
    return [{ lead, options }];
  });
}
