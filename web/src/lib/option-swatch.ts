import { COLOR_SWATCH, drawerDimensions, drawerTitle, drawerValue, optionLabel, type DrawerDimension } from '@/lib/product-variants';
import type { StorefrontProduct } from '@/lib/storefront';

/**
 * How each option of a product shows on a card, as small as it can be while still clear:
 * a colour dot for colours, "A B C" for grades, "S M L" for sizes, a short word otherwise.
 * The full words stay in `full` (tooltip and screen readers).
 */
export type OptionSwatch = { id: string; short: string; full: string; color: string | null; soldOut: boolean };

const SHORT: Partial<Record<DrawerDimension, Record<string, string>>> = {
  size_class: { small: 'S', medium: 'M', large: 'L' },
  tier: { essential: 'Ess', classic: 'Cls', premium: 'Prm' },
  ripeness: { ripe: 'Ripe', ready_soon: 'Soon', green: 'Green' },
  cultivation: { organic: 'Org', conventional: 'Std' },
  condition: { fresh: 'Fresh', dried: 'Dried' },
};

function shortValue(key: DrawerDimension, value: string | null) {
  if (!value) return 'Std';
  if (key === 'grade') return value.toUpperCase();
  const mapped = SHORT[key]?.[value];
  if (mapped) return mapped;
  const word = value.replace(/_/g, ' ').trim().split(/\s+/)[0] ?? value;
  const nice = word.charAt(0).toUpperCase() + word.slice(1);
  return nice.length > 6 ? `${nice.slice(0, 5)}.` : nice;
}

export function optionSwatches(options: StorefrontProduct[]): { swatches: OptionSwatch[]; byColor: boolean; heading: string } {
  const dimensions = drawerDimensions(options);
  const keys = dimensions.map((dimension) => dimension.key);
  const byColor = keys.includes('color');
  // Colour is shown by the dot; the next option that differs (grade, size...) adds a short code.
  const textKeys = keys.filter((key) => key !== 'color').slice(0, byColor ? 1 : 2);
  const heading = dimensions.map((dimension) => dimension.label).slice(0, 2).join(' and ') || 'Option';
  const swatches = options.map((option) => {
    const colorValue = byColor ? drawerValue(option, 'color') : null;
    const short = textKeys.map((key) => shortValue(key, drawerValue(option, key))).join(' ');
    const full = drawerTitle(option, options) || optionLabel(option) || 'Standard';
    return {
      id: option.id,
      short,
      full,
      color: colorValue ? COLOR_SWATCH[colorValue] ?? null : byColor ? 'conic-gradient(#C62828 0 33%, #2E7D32 0 66%, #FFD54F 0)' : null,
      soldOut: option.stock < 1,
    };
  });
  return { swatches, byColor, heading };
}
