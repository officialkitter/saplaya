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
  harvested_at: string;
  updated_at?: string;
  farm_distance_km?: number | null;
};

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
  return { counts, priceRange, total, understood };
}

export type StorefrontFilters = {
  query?: string;
  category?: string;
  minPrice?: string;
  maxPrice?: string;
  fresh?: boolean;
  sort?: 'default' | 'price_asc' | 'price_desc' | 'nearby';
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
      || (typeof product.farm_distance_km === 'number' && Number.isFinite(product.farm_distance_km)));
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
