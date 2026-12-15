import type { Product } from '../types';

/** Smallest quantity per basket line for this listing; 0 when there is no minimum. */
export function minimumQty(product: Pick<Product, 'variant'>): number {
  const value = product.variant?.min_order_qty;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

type Dimension = 'variety' | 'tier' | 'grade' | 'size_class' | 'origin' | 'cultivation' | 'condition';
const DIMENSIONS: Dimension[] = ['variety', 'tier', 'grade', 'size_class', 'origin', 'cultivation', 'condition'];
const LABELS: Record<string, string> = {
  essential: 'Essential', classic: 'Classic', premium: 'Premium', small: 'Small', medium: 'Medium', large: 'Large',
  organic: 'Organic', conventional: 'Conventional', fresh: 'Fresh', dried: 'Dried',
};

function valueOf(product: Product, key: Dimension): string | null {
  return (product.variant?.[key] as string | null | undefined) ?? null;
}

function label(key: Dimension, value: string) {
  return key === 'grade' ? `Grade ${value}` : LABELS[value] ?? value;
}

/** "Red · Grade A": the options that tell this listing apart from the others in its family. */
export function drawerTitle(product: Product, drawers: Product[]): string {
  const keys = DIMENSIONS.filter((key) => new Set(drawers.map((drawer) => valueOf(drawer, key))).size > 1);
  const parts = keys.map((key) => valueOf(product, key)).map((value, index) => (value ? label(keys[index], value) : null)).filter(Boolean);
  return parts.length ? parts.join(' · ') : product.name;
}

/** Origin, farming and state, e.g. "From South Africa · Organic · Fresh". */
export function drawerFacts(product: Product): string {
  const variant = product.variant;
  if (!variant) return '';
  return [
    variant.origin ? `From ${variant.origin}` : null,
    variant.cultivation ? LABELS[variant.cultivation] : null,
    variant.condition ? LABELS[variant.condition] : null,
  ].filter(Boolean).join(' · ');
}
