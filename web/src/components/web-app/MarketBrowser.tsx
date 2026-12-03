'use client';

import Link from 'next/link';
import { Search, Sprout, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ProductCard } from '@/components/product/ProductCard';
import { ModeSlide } from '@/components/landing/ModeSlide';
import { useStorefrontCart } from '@/lib/cart';
import { useGlobalMarket } from '@/lib/global-market';
import { MARKET_LABEL } from '@/lib/market-brand';
import { harvestedWithinDay, PRODUCT_GROUPS, productGroup, type ProductGroup } from '@/lib/product-card';
import { isStorefrontProduct, useStorefrontProducts, withoutProtectedPrices, type StorefrontPageData, type StorefrontProduct } from '@/lib/storefront';
import { volumeTheme } from '@/lib/volume';

const chip = 'shrink-0 min-h-11 rounded-full border px-3.5 text-sm font-bold transition';

export function MarketBrowser({ initialData, initialError, initialQuery, initialCategory, initialMode, focusProductId }: {
  initialData?: StorefrontPageData;
  initialError: boolean;
  initialQuery: string;
  initialCategory: string;
  initialMode: 'retail' | 'wholesale' | null;
  focusProductId: string | null;
}) {
  const market = useGlobalMarket();
  const { preferredMode, setPreferredMode, mode } = useStorefrontCart();
  const theme = volumeTheme(mode);
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(initialCategory);
  const [group, setGroup] = useState<ProductGroup | ''>('');
  const [fresh, setFresh] = useState(false);
  const [filters, setFilters] = useState({ query: initialQuery, category: initialCategory, fresh: false });
  const [now, setNow] = useState(0);
  const [focus, setFocus] = useState<StorefrontProduct | null>(null);
  const { products, loading, error, retry, hasMore, categories, loadMore } = useStorefrontProducts(40, market.location, filters, initialData, initialError);

  useEffect(() => {
    if (initialMode) setPreferredMode(initialMode);
  }, [initialMode, setPreferredMode]);

  useEffect(() => {
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setFilters({ query, category, fresh }), 300);
    return () => window.clearTimeout(timer);
  }, [query, category, fresh]);

  // Deep link from a product card: app.saplaya.org/market?product=<id>
  useEffect(() => {
    if (!focusProductId) return;
    const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
    if (!apiUrl) return;
    let active = true;
    void fetch(`${apiUrl}/products/${encodeURIComponent(focusProductId)}`, { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((value: unknown) => { if (active && isStorefrontProduct(value)) setFocus(withoutProtectedPrices(value)); })
      .catch(() => {});
    return () => { active = false; };
  }, [focusProductId]);

  // Keep the URL shareable without a navigation.
  useEffect(() => {
    const url = new URL(window.location.href);
    for (const [key, value] of [['q', filters.query], ['category', filters.category]] as const) {
      if (value) url.searchParams.set(key, value); else url.searchParams.delete(key);
    }
    window.history.replaceState(window.history.state, '', url);
  }, [filters.query, filters.category]);

  const visible = useMemo(() => products.filter((product) => !group || productGroup(product.category) === group), [products, group]);
  const freshCount = useMemo(() => products.filter((product) => harvestedWithinDay(product, now)).length, [products, now]);

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-16 sm:px-6">
      <div className="pt-6">
        <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{MARKET_LABEL.en} <span lang="sw" className="text-ink-mute">· {MARKET_LABEL.sw}</span></h1>
        <p className="mt-1 text-ink-soft">Everything in stock from Saplaya farms, at {preferredMode === 'wholesale' ? 'wholesale' : 'retail'} prices.</p>
      </div>

      <div className="sticky top-[72px] z-30 -mx-4 mt-4 border-b border-line/70 bg-milk/95 px-4 pb-3 pt-3 backdrop-blur-md sm:-mx-6 sm:px-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <label className="relative block flex-1">
            <span className="sr-only">Search the {MARKET_LABEL.en}</span>
            <Search size={19} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-mute" />
            <input
              type="search"
              maxLength={100}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search products or categories"
              className="h-12 w-full rounded-2xl border bg-white pl-11 pr-4 text-base placeholder:text-ink-mute"
              style={{ borderColor: theme.button }}
            />
          </label>
          <div className="w-full lg:w-80"><ModeSlide wholesale={preferredMode === 'wholesale'} onChange={(wholesale) => setPreferredMode(wholesale ? 'wholesale' : 'retail')} /></div>
        </div>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="Filters">
          <button type="button" aria-pressed={fresh} onClick={() => setFresh(!fresh)} className={chip} style={fresh ? { color: theme.accent, backgroundColor: theme.soft, borderColor: theme.accent } : { borderColor: '#E3EBE0' }}>
            <Sprout size={15} aria-hidden className="mr-1 inline" />Harvested today{freshCount ? ` · ${freshCount}` : ''}
          </button>
          {PRODUCT_GROUPS.map((item) => (
            <button key={item.key} type="button" aria-pressed={group === item.key} onClick={() => setGroup(group === item.key ? '' : item.key)} className={chip} style={group === item.key ? { color: theme.accent, backgroundColor: theme.soft, borderColor: theme.accent } : { borderColor: '#E3EBE0' }}>
              {item.title}
            </button>
          ))}
          <span aria-hidden className="mx-1 w-px shrink-0 bg-line" />
          {['', ...categories].map((value) => (
            <button key={value || 'all'} type="button" aria-pressed={category === value} onClick={() => setCategory(value)} className={chip} style={category === value ? { color: theme.accent, backgroundColor: theme.soft, borderColor: theme.accent } : { borderColor: '#E3EBE0' }}>
              {value || 'All categories'}
            </button>
          ))}
        </div>
      </div>

      {focus && (
        <section aria-label="Selected product" className="mt-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-extrabold">You were looking at</h2>
            <button type="button" onClick={() => setFocus(null)} className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm font-bold text-ink-soft"><X size={16} aria-hidden /> Dismiss</button>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-4 min-[400px]:grid-cols-2 lg:grid-cols-4">
            <ProductCard product={focus} fresh={harvestedWithinDay(focus, now)} defaultOpen priority onCategory={(value) => { setCategory(value); setFocus(null); }} />
          </div>
        </section>
      )}

      {loading && !products.length ? (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4" aria-label="Loading products">
          {Array.from({ length: 8 }, (_, index) => <div key={index} className="aspect-[4/5] animate-pulse rounded-[1.5rem] bg-line" />)}
        </div>
      ) : error ? (
        <div className="mt-8 rounded-3xl border border-line bg-white p-8 text-center">
          <p className="font-bold text-ink">Products are temporarily unavailable.</p>
          <button type="button" onClick={retry} className="mt-3 min-h-11 font-bold text-leaf-deep underline">Try again</button>
        </div>
      ) : visible.length === 0 ? (
        <div className="mt-8 rounded-3xl border border-line bg-white p-8 text-center text-ink-soft">
          <p className="font-bold text-ink">No matching products.</p>
          <p className="mt-1">Try another search, or <Link href="?" onClick={() => { setQuery(''); setCategory(''); setGroup(''); setFresh(false); }} className="font-bold text-leaf-deep underline">clear filters</Link>.</p>
        </div>
      ) : (
        <>
          <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4" aria-label="Products">
            {visible.map((product, index) => (
              <li key={product.id}>
                <ProductCard
                  product={product}
                  fresh={harvestedWithinDay(product, now)}
                  priority={index < 2}
                  sizes="(max-width: 639px) 50vw, (max-width: 1279px) 33vw, 25vw"
                  onCategory={(value) => setCategory(value)}
                />
              </li>
            ))}
          </ul>
          {hasMore && (
            <div className="mt-8 text-center">
              <button type="button" onClick={() => void loadMore()} disabled={loading} className="min-h-11 rounded-2xl border border-line bg-white px-5 font-bold text-leaf-deep hover:bg-leaf-soft disabled:opacity-60">
                {loading ? 'Loading…' : 'Load more products'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
