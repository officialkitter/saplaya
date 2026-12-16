import type { Product } from '../types';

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

function valueOf(product: Product, key: Dimension): string | null {
  return (product.variant?.[key] as string | null | undefined) ?? null;
}

function label(key: Dimension, value: string) {
  if (key === 'grade') return `Grade ${value}`;
  if (key === 'ripeness') return RIPENESS[value] ?? value;
  if (key === 'origin') return `From ${value}`;
  return LABELS[value] ?? value;
}

/** "Red · Grade A": the options that tell this listing apart from the others in its family. */
export function drawerTitle(product: Product, drawers: Product[]): string {
  const keys = DIMENSIONS.filter((key) => new Set(drawers.map((drawer) => valueOf(drawer, key))).size > 1);
  const parts = keys.map((key) => valueOf(product, key)).map((value, index) => (value ? label(keys[index], value) : null)).filter(Boolean);
  return parts.length ? parts.join(' · ') : optionLabel(product) || `per ${product.unit}`;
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
export const MIN_LINE_TOTAL_TZS = 1000;

export function lineCounts(lineTotal: number | null) {
  return lineTotal === null || lineTotal >= MIN_LINE_TOTAL_TZS;
}

const WEIGHED = new Set(['kg', 'kilogram', 'kilo', 'l', 'litre', 'liter', 'ltr']);
/** The smallest amount worth TZS 1,000: whole units, or half kilos and litres. */
export function smallestWorthwhile(product: Pick<Product, 'retail_price' | 'unit'>): number {
  if (!(product.retail_price > 0)) return 1;
  const exact = MIN_LINE_TOTAL_TZS / product.retail_price;
  return WEIGHED.has(product.unit.trim().toLowerCase()) ? Math.max(0.5, Math.ceil(exact * 2) / 2) : Math.max(1, Math.ceil(exact));
}
