'use client';

import { optionLabel } from '@/lib/product-variants';
import Link from 'next/link';
import { SmartImage } from '@/components/ui/SmartImage';
import { useGlobalMarket } from '@/lib/global-market';
import type { StorefrontProduct } from '@/lib/storefront';
import { Stars } from './Stars';

export { pickFeatured } from '@/lib/product-variants';

/** Featured products: shows the wholesale price with the retail price struck through, like a sale price. */

export function FeaturedProducts({ products, ratings, title = 'Featured products', moreHref }: {
  products: StorefrontProduct[];
  ratings?: Record<string, { average: number; count: number }>;
  title?: string;
  moreHref?: string;
}) {
  const market = useGlobalMarket();
  if (!products.length) return null;
  return (
    <section aria-labelledby="featured-title">
      <h2 id="featured-title" className="font-display text-xl font-extrabold text-ink">{title}</h2>
      <ul className="mt-4 space-y-3">
        {products.map((product) => {
          const rating = ratings?.[product.id];
          const saving = product.wholesale_price < product.retail_price;
          return (
            <li key={product.id}>
              <Link href={`/products/${encodeURIComponent(product.id)}`} className="group flex items-center gap-3 rounded-2xl p-1.5 transition hover:bg-leaf-soft/60">
                <SmartImage src={product.image_url ?? undefined} alt="" sizes="80px" className="h-[72px] w-[84px] shrink-0 overflow-hidden rounded-xl" imgClassName="motion-safe:transition motion-safe:group-hover:scale-105" />
                <span className="min-w-0">
                  <span className="block truncate font-bold text-ink group-hover:text-leaf-deep">{product.name}</span>
                  {optionLabel(product) && <span className="block truncate text-xs font-semibold text-ink-soft">{optionLabel(product)}</span>}
                  {rating && rating.count > 0 ? <Stars value={rating.average} size={13} /> : <span className="block text-xs font-semibold text-ink-mute">{product.category}</span>}
                  <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                    <span className="font-display font-extrabold text-ink">{market.formatPrice(saving ? product.wholesale_price : product.retail_price)}</span>
                    {saving && <s className="text-sm font-bold text-red-600/80">{market.formatPrice(product.retail_price)}</s>}
                  </span>
                  {saving && <span className="block text-[11px] font-bold text-ink-mute">Wholesale from {Math.max(1, product.wholesale_min_qty)} {product.unit}</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {moreHref && (
        <Link href={moreHref} className="mt-4 flex min-h-12 items-center justify-center rounded-full border-2 border-sun font-bold text-leaf-deep transition hover:bg-sun">
          View more
        </Link>
      )}
    </section>
  );
}
