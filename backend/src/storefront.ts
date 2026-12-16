export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(r(lat2 - lat1) / 2) ** 2 +
    Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export type OrderMode = 'retail' | 'wholesale' | 'bulk' | 'mega_bulk';

/**
 * Unit price for one basket line, from that line's own quantity tier.
 * Each line is priced on its own, so retail, wholesale, bulk and mega-bulk lines can share a basket.
 * A missing bulk or mega-bulk price falls back to the next lower tier that is configured.
 * `_mode` is kept for call compatibility; the basket mode never changes a line's price.
 */
export function priceForQuantity(product: {
  retail_price: number; wholesale_price: number; wholesale_min_qty: number;
  bulk_price: number | null; mega_bulk_price: number | null;
}, qty: number, _mode?: OrderMode): number | null {
  const usable = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Number(value) : null);
  const tier = volumeTierForQuantity(qty, product.wholesale_min_qty, 'retail');
  const retail = usable(Number(product.retail_price));
  const wholesale = usable(Number(product.wholesale_price)) ?? retail;
  const bulk = usable(product.bulk_price) ?? wholesale;
  const megaBulk = usable(product.mega_bulk_price) ?? bulk;
  if (tier === 'mega_bulk') return megaBulk;
  if (tier === 'bulk') return bulk;
  if (tier === 'wholesale') return wholesale;
  return retail;
}

export const PACKAGE_IDS = ['essential', 'classic', 'premium'] as const;
export type PackageId = (typeof PACKAGE_IDS)[number];
export type PackagePercentages = { classic: number; premium: number };
export const DEFAULT_PACKAGE_PERCENTAGES: PackagePercentages = { classic: 5, premium: 12 };

/** Reads platform_settings.package_percentages, falling back to the defaults for missing or invalid values. */
/** Packaging may cost up to ten times the base price on top, for care and logistics. */
export const MAX_PACKAGE_PERCENT = 1000;

export function packagePercentagesFrom(raw: unknown): PackagePercentages {
  const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const pick = (key: keyof PackagePercentages) => {
    const value = Number(source[key]);
    return Number.isInteger(value) && value >= 0 && value <= MAX_PACKAGE_PERCENT ? value : DEFAULT_PACKAGE_PERCENTAGES[key];
  };
  return { classic: pick('classic'), premium: pick('premium') };
}

/** A product's own Classic / Premium percentages (product_families.package_percentages); invalid values are ignored. */
export function packageOverridesFrom(raw: unknown): Partial<PackagePercentages> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  const result: Partial<PackagePercentages> = {};
  for (const key of ['classic', 'premium'] as const) {
    const value = Number(source[key]);
    if (source[key] !== null && source[key] !== undefined && Number.isInteger(value) && value >= 0 && value <= MAX_PACKAGE_PERCENT) result[key] = value;
  }
  return result;
}

/** The platform percentages with a product's own ones on top. */
export function withPackageOverrides(base: PackagePercentages, overrides?: Partial<PackagePercentages> | null): PackagePercentages {
  return { ...base, ...(overrides ?? {}) };
}

/** Same rounding as public.package_unit_price in the database: Essential is the base price. */
export function packageUnitPrice(base: number, pkg: PackageId | undefined | null, percentages: PackagePercentages) {
  if (!pkg || pkg === 'essential') return base;
  return Math.round((base * (100 + percentages[pkg])) / 100);
}

export type PricingPercentages = {
  wholesale: number;
  bulk: number;
  mega_bulk: number;
};

export function calculateTierPrices(retailPrice: number, percentages: PricingPercentages) {
  if (!Number.isSafeInteger(retailPrice) || retailPrice < 2) {
    throw new Error('Retail price must be a whole TZS amount of at least 2.');
  }
  const wholesale = Math.min(retailPrice - 1, Math.max(1, Math.round(retailPrice * percentages.wholesale / 100)));
  const bulk = Math.min(wholesale, Math.max(1, Math.round(retailPrice * percentages.bulk / 100)));
  const megaBulk = Math.min(bulk, Math.max(1, Math.round(retailPrice * percentages.mega_bulk / 100)));
  return { wholesale, bulk, mega_bulk: megaBulk };
}

export function volumeTierForQuantity(
  quantity: number,
  wholesaleMinimum: number,
  _preferredMode: OrderMode,
): OrderMode {
  wholesaleMinimum = Math.max(1, Number(wholesaleMinimum) || 1);
  if (quantity >= wholesaleMinimum * 100) return 'mega_bulk';
  if (quantity >= wholesaleMinimum * 10) return 'bulk';
  if (quantity >= wholesaleMinimum) return 'wholesale';
  return 'retail';
}

export function deriveOrderMode<T extends { qty: number; product: { wholesale_min_qty: number } }>(
  lines: T[],
  _preferredMode: 'retail' | 'wholesale',
): OrderMode {
  let mode: OrderMode = 'retail';
  for (const line of lines) {
    const tier = volumeTierForQuantity(line.qty, line.product.wholesale_min_qty, 'retail');
    if (tier === 'mega_bulk' || (tier === 'bulk' && mode !== 'mega_bulk')
      || (tier === 'wholesale' && mode === 'retail')) {
      mode = tier;
    }
  }
  return mode;
}

type StorefrontSupplier = {
  id: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
};

type StorefrontListing = {
  id: string;
  name: string;
  stock: number;
  supplier_id: string;
  catalog_product_id: string | null;
};

export function selectStorefrontProducts<T extends StorefrontListing>(
  products: T[],
  suppliers: StorefrontSupplier[],
  approvedCatalogIds: Set<string>,
  location: { lat: number; lng: number } | null,
): { product: T; distance: number | null }[] {
  const supplierById = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
  const uniqueProducts = new Map<string, { product: T; distance: number | null }>();
  for (const product of products) {
    const supplier = supplierById.get(product.supplier_id);
    if (!supplier || supplier.status !== 'active') continue;
    if (product.catalog_product_id && !approvedCatalogIds.has(product.catalog_product_id)) continue;
    const latitude = supplier.latitude;
    const longitude = supplier.longitude;
    const distance = location && typeof latitude === 'number' && Number.isFinite(latitude)
      && typeof longitude === 'number' && Number.isFinite(longitude)
      ? haversineKm(location.lat, location.lng, latitude, longitude)
      : null;
    const normalizedName = product.name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
    const key = normalizedName || `id:${product.id}`;
    const current = uniqueProducts.get(key);
    const betterCandidate = !current
      || (distance !== null && (current.distance === null || distance < current.distance))
      || (distance === current.distance && Number(product.stock) > Number(current.product.stock));
    if (betterCandidate) uniqueProducts.set(key, { product, distance });
  }

  return [...uniqueProducts.values()].sort((a, b) => {
    if (location) {
      if (a.distance === null && b.distance !== null) return 1;
      if (a.distance !== null && b.distance === null) return -1;
      if (a.distance !== null && b.distance !== null && a.distance !== b.distance) return a.distance - b.distance;
    }
    return a.product.name.localeCompare(b.product.name);
  });
}

export type CatalogSearch = {
  query?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  fresh?: boolean;
  sort?: 'default' | 'price_asc' | 'price_desc' | 'nearby';
};

export function publicTierPrices() {
  return { bulk_price: null, mega_bulk_price: null } as const;
}

type SearchableListing = {
  name: string;
  category?: unknown;
  retail_price?: unknown;
  harvested_at?: unknown;
};

export function searchStorefrontProducts<T extends SearchableListing>(
  listings: { product: T; distance: number | null }[],
  filters: CatalogSearch,
  now: number = Date.now(),
): { product: T; distance: number | null }[] {
  const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('en');
  const priceOf = (value: unknown) => {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    const price = Number(value);
    return Number.isFinite(price) && price >= 0 ? price : null;
  };
  const query = normalize(filters.query ?? '');
  const category = normalize(filters.category ?? '');
  const matches = listings.filter(({ product }) => {
    const productCategory = typeof product.category === 'string' ? product.category : '';
    const price = priceOf(product.retail_price);
    if (query && !normalize(product.name).includes(query) && !normalize(productCategory).includes(query)) return false;
    if (category && normalize(productCategory) !== category) return false;
    if (filters.minPrice !== undefined && (price === null || price < filters.minPrice)) return false;
    if (filters.maxPrice !== undefined && (price === null || price > filters.maxPrice)) return false;
    if (filters.fresh) {
      const harvested = typeof product.harvested_at === 'string' ? Date.parse(product.harvested_at) : NaN;
      const age = now - harvested;
      if (!Number.isFinite(age) || age < 0 || age >= 24 * 60 * 60 * 1000) return false;
    }
    return true;
  });
  if (filters.sort === 'price_asc' || filters.sort === 'price_desc') {
    const direction = filters.sort === 'price_asc' ? 1 : -1;
    matches.sort((a, b) => {
      const aPrice = priceOf(a.product.retail_price);
      const bPrice = priceOf(b.product.retail_price);
      if (aPrice === null && bPrice !== null) return 1;
      if (aPrice !== null && bPrice === null) return -1;
      return (aPrice !== null && bPrice !== null ? direction * (aPrice - bPrice) : 0)
        || a.product.name.localeCompare(b.product.name);
    });
  } else if (filters.sort === 'nearby') {
    matches.sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity)
      || a.product.name.localeCompare(b.product.name));
  }
  return matches;
}
