/**
 * The Highlights page: Recommended, Special for you, Combos, Trending, Picked for you and
 * Budget basics. Pure functions here; the route in index.ts loads the data.
 */

/** Basket lines worth less than this are left out of an order (checkout checks the same). */
export const HIGHLIGHT_MIN_LINE_TZS = 500;

export type HighlightListing = {
  id: string;
  /** Listing name, e.g. "Bell pepper - Red". */
  name: string;
  familyId: string | null;
  familyName: string | null;
  category: string;
  unit: string;
  price: number;
  stock: number;
  grade: 'A' | 'B' | 'C' | null;
  tier: 'essential' | 'classic' | 'premium' | null;
  harvestedAt?: string | null;
};

export const normalizeName = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');

const GRADE_RANK: Record<string, number> = { C: 0, B: 1, A: 2 };
const TIER_RANK: Record<string, number> = { essential: 0, classic: 1, premium: 2 };

/**
 * The option that helps a budget most: Essential packaging first, then Grade C, then the lowest
 * price. Options without a grade or packaging count as Essential / ungraded.
 */
export function bestValue(listings: HighlightListing[]): HighlightListing | null {
  const inStock = listings.filter((listing) => listing.stock > 0 && listing.price > 0);
  if (!inStock.length) return null;
  return [...inStock].sort((a, b) =>
    (TIER_RANK[a.tier ?? 'essential'] - TIER_RANK[b.tier ?? 'essential'])
    || ((a.grade ? GRADE_RANK[a.grade] : 1) - (b.grade ? GRADE_RANK[b.grade] : 1))
    || a.price - b.price
    || a.name.localeCompare(b.name))[0];
}

/**
 * The listing a staff pick means: an exact listing name ("Bell pepper - Red", "Baby Spinach"), or
 * else a product family ("Tomato"), shown at its best-value option. Null when nothing is in stock.
 */
export function matchPick(match: string, listings: HighlightListing[]): HighlightListing | null {
  const wanted = normalizeName(match);
  if (!wanted) return null;
  const exact = listings.filter((listing) => listing.stock > 0 && normalizeName(listing.name) === wanted);
  if (exact.length) return bestValue(exact);
  const family = listings.filter((listing) => listing.familyName && normalizeName(listing.familyName) === wanted);
  return bestValue(family);
}

/** Picks in order, each listing once. */
export function resolvePicks(matches: string[], listings: HighlightListing[]) {
  const seen = new Set<string>();
  const out: HighlightListing[] = [];
  for (const match of matches) {
    const listing = matchPick(match, listings);
    if (listing && !seen.has(listing.id)) {
      seen.add(listing.id);
      out.push(listing);
    }
  }
  return out;
}

const WEIGHED = new Set(['kg', 'kilogram', 'kilo', 'l', 'litre', 'liter', 'ltr']);
export const isWeighedUnit = (unit: string) => WEIGHED.has(unit.trim().toLocaleLowerCase('en'));

/**
 * A wanted amount in the listing's own unit: quarters for kilos and litres, whole units otherwise,
 * raised until the line is worth the TZS 500 minimum and capped at the stock.
 */
export function fitQuantity(listing: Pick<HighlightListing, 'unit' | 'price' | 'stock'>, wanted: number) {
  const weighed = isWeighedUnit(listing.unit);
  const step = weighed ? 0.25 : 1;
  let qty = Math.max(step, Math.round((Number.isFinite(wanted) ? wanted : step) / step) * step);
  if (listing.price > 0 && qty * listing.price < HIGHLIGHT_MIN_LINE_TZS) {
    qty = Math.ceil(HIGHLIGHT_MIN_LINE_TZS / listing.price / step) * step;
  }
  qty = Math.round(qty * 100) / 100;
  return qty > listing.stock ? null : qty;
}

export type ComboItem = { match: string; qty: number };
export type ComboLine = { listing: HighlightListing; qty: number; total: number };

/**
 * A combo priced at today's prices. The first item is the main one (beans in a bean stew): without
 * it the combo is not shown. Other items not in stock are left out; a combo needs two lines.
 */
export function buildCombo(items: ComboItem[], listings: HighlightListing[]) {
  const lines: ComboLine[] = [];
  let missing = 0;
  for (const [index, item] of items.entries()) {
    const listing = matchPick(item.match, listings);
    const qty = listing ? fitQuantity(listing, Number(item.qty)) : null;
    if (!listing || qty === null || lines.some((line) => line.listing.id === listing.id)) {
      if (index === 0) return null;
      missing += 1;
      continue;
    }
    lines.push({ listing, qty, total: Math.round(listing.price * qty) });
  }
  return lines.length >= 2 ? { lines, total: lines.reduce((sum, line) => sum + line.total, 0), missing } : null;
}

/** Parses the stored combo items, dropping anything malformed. */
export function comboItems(raw: unknown): ComboItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const match = typeof item?.match === 'string' ? item.match.trim() : '';
    const qty = Number(item?.qty);
    return match && match.length <= 80 && Number.isFinite(qty) && qty > 0 && qty <= 1000 ? [{ match, qty }] : [];
  }).slice(0, 20);
}

export type OrderedLine = { order_id: string; product_id: string; qty: number };

/**
 * Families ranked by how many orders included them, then by amount. Keys are family ids, or
 * listing ids for products without a family.
 */
export function rankByOrders(lines: OrderedLine[], keyOf: (productId: string) => string | null) {
  const orders = new Map<string, Set<string>>();
  const amounts = new Map<string, number>();
  for (const line of lines) {
    const key = keyOf(line.product_id);
    if (!key) continue;
    if (!orders.has(key)) orders.set(key, new Set());
    orders.get(key)!.add(line.order_id);
    amounts.set(key, (amounts.get(key) ?? 0) + Number(line.qty || 0));
  }
  return [...orders.keys()].sort((a, b) => orders.get(b)!.size - orders.get(a)!.size || (amounts.get(b) ?? 0) - (amounts.get(a) ?? 0) || a.localeCompare(b));
}

/** The family key a listing belongs to, matching rankByOrders. */
export const groupKey = (listing: Pick<HighlightListing, 'id' | 'familyId'>) => listing.familyId ?? `id:${listing.id}`;

/** The best-value listing of each group, keyed like rankByOrders. */
export function bestByGroup(listings: HighlightListing[]) {
  const groups = new Map<string, HighlightListing[]>();
  for (const listing of listings) {
    const key = groupKey(listing);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(listing);
  }
  const best = new Map<string, HighlightListing>();
  for (const [key, list] of groups) {
    const pick = bestValue(list);
    if (pick) best.set(key, pick);
  }
  return best;
}

/** Fills a list up to `count` with extra listings, without repeats. */
export function topUp(list: HighlightListing[], extra: HighlightListing[], count: number) {
  const seen = new Set(list.map((listing) => listing.id));
  const out = [...list];
  for (const listing of extra) {
    if (out.length >= count) break;
    if (!seen.has(listing.id)) {
      seen.add(listing.id);
      out.push(listing);
    }
  }
  return out.slice(0, count);
}

/**
 * Budget basics: the best-value option of every product (Essential packaging, Grade C first),
 * the staples first, then the lowest prices.
 */
export function budgetBasics(listings: HighlightListing[], staples: string[], count = 24) {
  const best = [...bestByGroup(listings).values()];
  const stapleOrder = new Map(staples.map((name, index) => [normalizeName(name), index]));
  const rank = (listing: HighlightListing) => {
    const byFamily = listing.familyName ? stapleOrder.get(normalizeName(listing.familyName)) : undefined;
    return byFamily ?? stapleOrder.get(normalizeName(listing.name)) ?? Number.POSITIVE_INFINITY;
  };
  return best.sort((a, b) => rank(a) - rank(b) || a.price - b.price || a.name.localeCompare(b.name)).slice(0, count);
}
