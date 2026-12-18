/** Pure list logic shared by the local store, the server sync and tests. */
import type { ShopMode } from './volume';

export type ListRole = 'owner' | 'editor' | 'viewer';

export type ListItem = {
  id: string;
  product_id: string | null;
  name: string;
  qty: number;
  unit: string;
  note: string;
  checked: boolean;
};

export type ShoppingList = {
  id: string;
  name: string;
  kind: 'wishlist' | 'list';
  items: ListItem[];
  role: ListRole;
  updated_at: string;
  /** Set when the list exists on the server. */
  synced?: boolean;
};

export const WISHLIST_ID = 'wishlist';

export function newId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function emptyWishlist(now = new Date().toISOString()): ShoppingList {
  return { id: WISHLIST_ID, name: 'Wishlist', kind: 'wishlist', items: [], role: 'owner', updated_at: now };
}

/** Always keep exactly one wishlist, first. */
export function normalizeLists(lists: ShoppingList[]): ShoppingList[] {
  const wishlist = lists.find((list) => list.kind === 'wishlist') ?? emptyWishlist();
  return [wishlist, ...lists.filter((list) => list.kind !== 'wishlist')];
}

/** Adding a product that is already on the list bumps its quantity instead of duplicating it. */
export function addProductToList(list: ShoppingList, product: { id: string; name: string; unit: string }, qty = 1, now = new Date().toISOString()): ShoppingList {
  const existing = list.items.find((item) => item.product_id === product.id);
  const items = existing
    ? list.items.map((item) => (item.product_id === product.id ? { ...item, qty: item.qty + qty, checked: false } : item))
    : [...list.items, { id: newId(), product_id: product.id, name: product.name, qty, unit: product.unit, note: '', checked: false }];
  return { ...list, items, updated_at: now };
}

export function listContainsProduct(list: ShoppingList, productId: string) {
  return list.items.some((item) => item.product_id === productId);
}

export type BasketConversion<P> = {
  add: { product: P; qty: number }[];
  problems: { name: string; reason: 'unavailable' | 'free_text' | 'below_minimum' | 'stock_limited'; detail?: string }[];
};

/**
 * Turn list items into basket lines at today's catalog data. Items without a product, out of stock,
 * or limited by stock are reported; wholesale minimums are flagged but not forced.
 */
export function convertListToBasket<P extends { id: string; stock: number; wholesale_min_qty: number; unit: string }>(
  items: ListItem[],
  catalog: Map<string, P>,
  preferredMode: ShopMode,
): BasketConversion<P> {
  const result: BasketConversion<P> = { add: [], problems: [] };
  for (const item of items) {
    if (item.checked) continue;
    if (!item.product_id) {
      result.problems.push({ name: item.name, reason: 'free_text' });
      continue;
    }
    const product = catalog.get(item.product_id);
    if (!product || product.stock <= 0) {
      result.problems.push({ name: item.name, reason: 'unavailable' });
      continue;
    }
    const qty = Math.min(item.qty, product.stock, 10000);
    if (qty < item.qty) result.problems.push({ name: item.name, reason: 'stock_limited', detail: `${qty} ${product.unit} available` });
    if (preferredMode === 'wholesale' && qty < product.wholesale_min_qty) {
      result.problems.push({ name: item.name, reason: 'below_minimum', detail: `wholesale minimum is ${product.wholesale_min_qty} ${product.unit}` });
    }
    result.add.push({ product, qty });
  }
  return result;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (value: string) => UUID.test(value);

/** Body for PUT /me/lists/:id. */
export function listPayload(list: ShoppingList) {
  return {
    name: list.name,
    kind: list.kind,
    items: list.items.map((item) => ({
      ...(isUuid(item.id) ? { id: item.id } : {}),
      product_id: item.product_id && isUuid(item.product_id) ? item.product_id : null,
      name: item.name.slice(0, 120) || 'Item',
      qty: Math.min(10000, Math.max(0.01, item.qty)),
      unit: item.unit.slice(0, 20),
      note: item.note.slice(0, 300),
      checked: item.checked,
    })),
  };
}

/** Local lists not yet on the account are uploaded at sign-in; the local wishlist merges into the account one. */
export function mergeLocalIntoAccount(local: ShoppingList[], account: ShoppingList[]) {
  const accountWishlist = account.find((list) => list.kind === 'wishlist');
  const localWishlist = local.find((list) => list.kind === 'wishlist');
  const uploads: ShoppingList[] = [];
  if (localWishlist?.items.length) {
    let merged = accountWishlist ?? { ...localWishlist, items: [] };
    for (const item of localWishlist.items) {
      merged = item.product_id
        ? addProductToList(merged, { id: item.product_id, name: item.name, unit: item.unit }, 0)
        : merged;
    }
    // addProductToList with qty 0 only adds missing products; keep account quantities.
    merged = { ...merged, items: merged.items.map((item) => ({ ...item, qty: item.qty || 1 })) };
    if (!accountWishlist || merged.items.length !== accountWishlist.items.length) uploads.push(merged);
  }
  for (const list of local) {
    if (list.kind === 'list' && !list.synced && list.items.length) uploads.push(list);
  }
  return uploads;
}
