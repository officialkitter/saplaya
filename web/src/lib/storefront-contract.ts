/** The drawer a listing sits in: its cabinet (family), attributes, pack sizes and minimum order. */
export type ProductVariant = {
  family: { id: string; name: string; local_name: string | null } | null;
  /** Short description of this option, e.g. "Red · Grade A"; empty when there is nothing to tell. */
  label?: string;
  color?: 'red' | 'green' | 'yellow' | 'orange' | 'purple' | 'white' | 'black' | 'brown' | 'mixed' | null;
  variety: string | null;
  tier: 'essential' | 'classic' | 'premium' | null;
  grade: 'A' | 'B' | 'C' | null;
  origin: string | null;
  size_class: 'small' | 'medium' | 'large' | null;
  cultivation: 'organic' | 'conventional' | null;
  condition: 'fresh' | 'dried' | null;
  /** Options admin added for this product, e.g. [{ name: "Cut", value: "Sliced" }]. */
  custom?: { name: string; value: string }[];
  ripeness?: 'ripe' | 'ready_soon' | 'green' | null;
  /** Smallest quantity per order line, in the listing's unit. */
  min_order_qty: number | null;
  /** Pack sizes in the listing's unit, smallest first. */
  packs: { label: string; qty: number; kind: 'piece' | 'bundle' | 'weight' }[];
};

export type PhotoCredit = { source: string; title: string | null; author: string | null; license: string; license_url: string | null; page_url: string };

/** A product family (cabinet) matched by a search, e.g. Apple for "apples". */
export type StorefrontCabinet = {
  id: string;
  name: string;
  local_name: string | null;
  category: string | null;
  image_url: string | null;
  drawer_count: number;
  price_from: number;
  price_from_unit: string;
};

/** A box in a photo, as shares of its width and height, with the photo's width / height. */
export type PhotoFrame = { x: number; y: number; w: number; h: number; ratio: number };

export type StorefrontProduct = {
  id: string;
  name: string;
  category: string;
  unit: string;
  retail_price: number;
  wholesale_price: number;
  wholesale_min_qty: number;
  bulk_price: number | null;
  mega_bulk_price: number | null;
  stock: number;
  image_url: string | null;
  /** Author and licence of a photo taken from an open photo library. */
  image_credit?: PhotoCredit | null;
  /** 'fill': the photo has its own background and covers the card. 'white' (default): the whole product on white. */
  image_fit?: 'fill' | 'white';
  /** The picture's box inside white padding (fill), or a small product on white to zoom into. */
  image_frame?: PhotoFrame;
  harvested_at: string;
  updated_at?: string;
  farm_distance_km?: number | null;
  variant?: ProductVariant;
  /** Unit prices with Classic or Premium packaging at the public price tiers. */
  package_prices?: Record<'classic' | 'premium', { retail: number; wholesale: number }>;
  /** Online price before a running offer (struck through on cards); null without an offer. */
  price_before_offer?: number | null;
  /** Who sells it: a farm (Farm to door) or a market vendor's stall (Market to door). */
  seller?: StorefrontSeller | null;
};

export type SellerChannel = 'farm' | 'market';
export type StorefrontSeller = { channel: SellerChannel; name: string | null; market: string | null; stall: string | null };

/** "Sold by Mama Neema, Kariakoo, Stall 14" for market vendors; nothing for farms. */
export function sellerLine(seller: StorefrontSeller | null | undefined) {
  if (!seller || seller.channel !== 'market' || !seller.name) return null;
  const where = [seller.market, seller.stall ? `Stall ${seller.stall}` : null].filter(Boolean).join(', ');
  return `Sold by ${seller.name}${where ? `, ${where}` : ''}`;
}

export type StorefrontPageData = {
  items: StorefrontProduct[];
  hasMore: boolean;
  categories?: string[];
  /** Listings per category across the whole catalog (newer APIs). */
  category_counts?: Record<string, number>;
  /** Lowest and highest retail price across the catalog (newer APIs). */
  price_range?: { min: number; max: number } | null;
  /** Number of products matching the filters (newer APIs). */
  total?: number;
  /** Set when the search was typed in another language and matched through its English meaning. */
  interpretation?: { query: string; terms: string[]; via: string; language?: string } | null;
  /** Product families matching the search, shown before their drawers. */
  families?: StorefrontCabinet[];
};

/** Keeps only well-formed sidebar facts from an API response. */
export function catalogFacts(data: Partial<StorefrontPageData> | undefined) {
  const counts: Record<string, number> = {};
  for (const [key, value] of Object.entries(data?.category_counts ?? {})) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) counts[key] = value;
  }
  const range = data?.price_range;
  const priceRange = range && Number.isFinite(range.min) && Number.isFinite(range.max) && range.max >= range.min ? { min: range.min, max: range.max } : null;
  const total = typeof data?.total === 'number' && Number.isFinite(data.total) ? data.total : null;
  const terms = data?.interpretation?.terms;
  const understood = Array.isArray(terms) && terms.every((term) => typeof term === 'string') && terms.length ? terms.slice(0, 3).join(', ') : null;
  const cabinets = (Array.isArray(data?.families) ? data.families : []).filter((cabinet): cabinet is StorefrontCabinet =>
    typeof cabinet?.id === 'string' && typeof cabinet.name === 'string' && typeof cabinet.drawer_count === 'number'
    && typeof cabinet.price_from === 'number' && typeof cabinet.price_from_unit === 'string').slice(0, 3);
  return { counts, priceRange, total, understood, cabinets };
}

export type StorefrontFilters = {
  query?: string;
  category?: string;
  minPrice?: string;
  maxPrice?: string;
  fresh?: boolean;
  sort?: 'default' | 'price_asc' | 'price_desc' | 'nearby';
  /** Farm to door or Market to door; both when unset. */
  channel?: SellerChannel;
};

export function isStorefrontProduct(value: unknown): value is StorefrontProduct {
  if (typeof value !== 'object' || value === null) return false;
  const product = value as Record<string, unknown>;
  return typeof product.id === 'string'
    && typeof product.name === 'string'
    && typeof product.category === 'string'
    && typeof product.unit === 'string'
    && typeof product.retail_price === 'number'
    && Number.isFinite(product.retail_price)
    && typeof product.wholesale_price === 'number'
    && Number.isFinite(product.wholesale_price)
    && typeof product.wholesale_min_qty === 'number'
    && Number.isFinite(product.wholesale_min_qty)
    && (product.bulk_price === null || (typeof product.bulk_price === 'number' && Number.isFinite(product.bulk_price)))
    && (product.mega_bulk_price === null || (typeof product.mega_bulk_price === 'number' && Number.isFinite(product.mega_bulk_price)))
    && typeof product.stock === 'number'
    && Number.isFinite(product.stock)
    && (typeof product.image_url === 'string' || product.image_url === null)
    && typeof product.harvested_at === 'string'
    && (product.updated_at === undefined || typeof product.updated_at === 'string')
    && (product.farm_distance_km === undefined || product.farm_distance_km === null
      || (typeof product.farm_distance_km === 'number' && Number.isFinite(product.farm_distance_km)))
    && (product.variant === undefined || isProductVariant(product.variant));
}

function isProductVariant(value: unknown): value is ProductVariant {
  if (typeof value !== 'object' || value === null) return false;
  const variant = value as Record<string, unknown>;
  return Array.isArray(variant.packs)
    && variant.packs.every((pack) => typeof pack?.label === 'string' && typeof pack.qty === 'number' && pack.qty > 0)
    && (variant.min_order_qty === null || (typeof variant.min_order_qty === 'number' && variant.min_order_qty > 0));
}

export function isStorefrontPageData(value: unknown): value is StorefrontPageData {
  if (typeof value !== 'object' || value === null) return false;
  const response = value as Record<string, unknown>;
  return Array.isArray(response.items)
    && response.items.every(isStorefrontProduct)
    && typeof response.hasMore === 'boolean'
    && (response.categories === undefined || (
      Array.isArray(response.categories)
      && response.categories.every((category) => typeof category === 'string')
    ));
}

export function withoutProtectedPrices(product: StorefrontProduct): StorefrontProduct {
  return { ...product, bulk_price: null, mega_bulk_price: null };
}
