// NOTE: farms stay hidden from shoppers. Market vendors (Market to door) are named on their goods,
// like "Sold by" on a marketplace, through the seller field only.
export type Mode = 'retail' | 'wholesale' | 'bulk' | 'mega_bulk';

export type Product = {
  id: string;
  name: string;
  category?: string;
  unit: string;
  retail_price: number;
  wholesale_price: number;
  wholesale_min_qty: number;
  bulk_price?: number | null;
  mega_bulk_price?: number | null;
  farm_distance_km?: number | null;
  stock: number;
  image_url: string | null;
  /** Author and licence of a photo taken from an open photo library. */
  /** 'fill': the photo has its own background and covers the card. 'white' (default): whole product on white. */
  image_fit?: 'fill' | 'white';
  /** The picture's box inside white padding (fill), or a small product on white to zoom into. */
  image_frame?: PhotoFrame;
  image_credit?: { source: string; title: string | null; author: string | null; license: string; license_url: string | null; page_url: string } | null;
  harvested_at: string;
  /** The drawer this listing sits in (family, options, packs, minimum order), when configured. */
  variant?: ProductVariant;
  /** Unit prices with Classic or Premium packaging, worked out by the server for this product. */
  package_prices?: Partial<Record<'classic' | 'premium', { retail: number; wholesale: number }>>;
  /** Shop price before the running offer, when an offer applies to this product. */
  price_before_offer?: number | null;
  /** Farm to door or Market to door; for market vendors, the stall that sells it. */
  seller?: { channel: 'farm' | 'market'; name: string | null; market: string | null; stall: string | null } | null;
};

/** "Sold by Mama Neema, Kariakoo, Stall 14" for market vendors; null for farms. */
/** Made or packed goods (cooking oil, flour, sugar, salt…) are not grown, so they have no harvest. */
const MADE_GOODS = /oil|cooking|essential|pantry|flour|sugar|salt|sauce|condiment|snack|drink|beverage|match|soap/;

/** Harvest wording fits only produce that grows, sold by a farm; never a market vendor's goods. */
export function isGrown(product: Pick<Product, 'category' | 'name' | 'seller'>) {
  if (product.seller?.channel === 'market') return false;
  return !MADE_GOODS.test(`${product.category ?? ''} ${product.name ?? ''}`.toLocaleLowerCase());
}

export function sellerLine(seller: Product['seller']) {
  if (!seller || seller.channel !== 'market' || !seller.name) return null;
  const where = [seller.market, seller.stall ? `Stall ${seller.stall}` : null].filter(Boolean).join(', ');
  return `Sold by ${seller.name}${where ? `, ${where}` : ''}`;
}

export type ProductVariant = {
  family: { id: string; name: string; local_name: string | null } | null;
  /** Short description of this option, e.g. "Red · Grade A". */
  label?: string;
  color?: 'red' | 'green' | 'yellow' | 'orange' | 'purple' | 'white' | 'black' | 'brown' | 'mixed' | null;
  variety: string | null;
  tier: 'essential' | 'classic' | 'premium' | null;
  grade: 'A' | 'B' | 'C' | null;
  origin: string | null;
  size_class: 'small' | 'medium' | 'large' | null;
  cultivation: 'organic' | 'conventional' | null;
  condition: 'fresh' | 'dried' | null;
  ripeness?: 'ripe' | 'ready_soon' | 'green' | null;
  min_order_qty: number | null;
  packs: { label: string; qty: number; kind: 'piece' | 'bundle' | 'weight' }[];
  /** Options the admin added, e.g. { name: 'Shape', value: 'Long' }. */
  custom?: { name: string; value: string }[];
};

/** A product family matched by a search, e.g. Apple for "apples". */
export type Cabinet = {
  id: string;
  name: string;
  local_name: string | null;
  drawer_count: number;
  price_from: number;
  price_from_unit: string;
  image_url: string | null;
};

export type Promo = {
  id: string;
  title: string;
  subtitle?: string;
  kind: 'farm_box' | 'cooking_kit';
  image_url: string;
};

export type PackageId = 'essential' | 'classic' | 'premium';
/** A basket line; pkg is left out for Essential packaging. */
export type CartLine = { product: Product; qty: number; pkg?: PackageId };

/** A box in a photo, as shares of its width and height, with the photo's width / height. */
export type PhotoFrame = { x: number; y: number; w: number; h: number; ratio: number };
