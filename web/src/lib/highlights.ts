import { smallestWorthwhile } from './product-card';
import { isWeighed, packagedPrice } from './product-variants';
import { isStorefrontProduct, withoutProtectedPrices, type StorefrontProduct } from './storefront-contract';
import { volumePrice, type ShopMode } from './volume';

export type HighlightSectionId = 'recommended' | 'special' | 'trending' | 'picked' | 'budget';
export type HighlightSection = { id: HighlightSectionId; title: string; subtitle: string; items: StorefrontProduct[] };
export type HighlightCombo = {
  id: string;
  name: string;
  description: string | null;
  total: number;
  lines: { qty: number; total: number; product: StorefrontProduct }[];
};
/** drawers: every option of each family shown, by family id, so cards can switch options. */
export type HighlightsData = { sections: HighlightSection[]; combos: HighlightCombo[]; drawers: Record<string, StorefrontProduct[]> };

const SECTION_IDS = new Set<HighlightSectionId>(['recommended', 'special', 'trending', 'picked', 'budget']);

/** Keeps only well-formed sections, products and combos from an API response. */
export function parseHighlights(raw: unknown): HighlightsData | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const body = raw as { sections?: unknown; combos?: unknown };
  if (!Array.isArray(body.sections)) return null;
  const sections = body.sections.flatMap((section): HighlightSection[] => {
    if (!section || typeof section !== 'object') return [];
    const value = section as Record<string, unknown>;
    if (!SECTION_IDS.has(value.id as HighlightSectionId) || typeof value.title !== 'string' || !Array.isArray(value.items)) return [];
    return [{
      id: value.id as HighlightSectionId,
      title: value.title,
      subtitle: typeof value.subtitle === 'string' ? value.subtitle : '',
      items: value.items.filter(isStorefrontProduct).map(withoutProtectedPrices),
    }];
  });
  const combos = (Array.isArray(body.combos) ? body.combos : []).flatMap((combo): HighlightCombo[] => {
    if (!combo || typeof combo !== 'object') return [];
    const value = combo as Record<string, unknown>;
    if (typeof value.id !== 'string' || typeof value.name !== 'string' || typeof value.total !== 'number' || !Array.isArray(value.lines)) return [];
    const lines = value.lines.flatMap((line) => {
      const entry = line as { qty?: unknown; total?: unknown; product?: unknown };
      return typeof entry?.qty === 'number' && entry.qty > 0 && typeof entry.total === 'number' && isStorefrontProduct(entry.product)
        ? [{ qty: entry.qty, total: entry.total, product: withoutProtectedPrices(entry.product) }]
        : [];
    });
    return lines.length >= 2 ? [{ id: value.id, name: value.name, description: typeof value.description === 'string' ? value.description : null, total: value.total, lines }] : [];
  });
  const drawers: Record<string, StorefrontProduct[]> = {};
  const rawDrawers = (raw as { drawers?: unknown }).drawers;
  if (rawDrawers && typeof rawDrawers === 'object') {
    for (const [key, list] of Object.entries(rawDrawers as Record<string, unknown>)) {
      if (Array.isArray(list)) drawers[key] = list.filter(isStorefrontProduct).map(withoutProtectedPrices);
    }
  }
  return { sections, combos, drawers };
}

type PricedLine = { product: StorefrontProduct; qty: number; pkg?: 'essential' | 'classic' | 'premium' };

/** The basket total at today's guide prices, priced like checkout (delivery is added at checkout). */
export function basketTotal(lines: PricedLine[], preferredMode: ShopMode) {
  return Math.round(lines.reduce((sum, line) => {
    const base = volumePrice(line.product, line.qty, preferredMode);
    return base === null ? sum : sum + packagedPrice(line.product, base, line.pkg ?? 'essential') * line.qty;
  }, 0));
}

/**
 * Budget basics that fit what is left of a budget: the smallest worthwhile amount (TZS 500 or more)
 * of each product not already in the basket, in the order given, skipping what does not fit.
 */
export function fillToBudget(items: StorefrontProduct[], remaining: number, inBasket: Set<string>) {
  const lines: { product: StorefrontProduct; qty: number }[] = [];
  let left = Math.floor(remaining);
  for (const product of items) {
    if (inBasket.has(product.id) || product.stock <= 0 || !(product.retail_price > 0)) continue;
    const minimum = product.variant?.min_order_qty ?? 0;
    const qty = Math.max(smallestWorthwhile(product), minimum);
    const cost = Math.round(qty * product.retail_price);
    if (qty > product.stock || cost > left) continue;
    lines.push({ product, qty });
    left -= cost;
  }
  // A bigger budget: keep topping up each line in turn (a quarter kilo, or one more) until the money is used.
  for (let round = 0; round < 400 && lines.length; round += 1) {
    let added = false;
    for (const line of lines) {
      const step = isWeighed(line.product.unit) ? 0.25 : 1;
      const cost = Math.round(step * line.product.retail_price);
      if (cost > left || line.qty + step > line.product.stock) continue;
      line.qty = Math.round((line.qty + step) * 100) / 100;
      left -= cost;
      added = true;
    }
    if (!added) break;
  }
  return { lines, spent: Math.floor(remaining) - left };
}

/** How far through a budget the basket is: under, close (90% or more) or over. */
export function budgetState(total: number, budget: number) {
  if (!(budget > 0)) return { percent: 0, tone: 'none' as const, left: 0 };
  const percent = Math.min(100, Math.round((total / budget) * 100));
  return { percent, tone: total > budget ? 'over' as const : total >= budget * 0.9 ? 'close' as const : 'under' as const, left: budget - total };
}
