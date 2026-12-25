'use client';

import { ChevronRight, Search, SlidersHorizontal, Sprout, X } from 'lucide-react';
import { categoryIcon } from '@/lib/category-icons';
import type { ShopMode } from '@/lib/volume';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { FeaturedProducts, pickFeatured } from '@/components/product/FeaturedProducts';
import { ProductCard } from '@/components/product/ProductCard';
import { PromoBanner } from '@/components/product/PromoBanner';
import { ModeSlide } from '@/components/landing/ModeSlide';
import { PageHero } from '@/components/ui/PageHero';
import { SmartImage } from '@/components/ui/SmartImage';
import { useStorefrontCart } from '@/lib/cart';
import { cn } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { MARKET_LABEL, siteHref } from '@/lib/market-brand';
import { harvestedWithinDay } from '@/lib/product-card';
import { groupProductFamilies, productGrade } from '@/lib/product-variants';
import { ChannelSwitch, channelFromSearch, type ChannelChoice } from '@/components/web-app/ChannelSwitch';
import { isStorefrontProduct, useStorefrontProducts, withoutProtectedPrices, type StorefrontFilters, type StorefrontPageData, type StorefrontProduct } from '@/lib/storefront';
import { ReviewsTicker } from './ReviewsTicker';
import { ProductSkeletons } from '@/components/product/ProductSkeletons';

type Sort = NonNullable<StorefrontFilters['sort']>;
type Extra = 'fresh' | 'graded' | 'savings';

const SORTS: { value: Sort; label: string }[] = [
  { value: 'default', label: 'Recommended' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'nearby', label: 'Nearest farms first' },
];

const EXTRAS: { key: Extra; label: string }[] = [
  { key: 'fresh', label: 'Harvested today' },
  { key: 'graded', label: 'Graded produce (A to C)' },
  { key: 'savings', label: 'Wholesale savings' },
];

function SideBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-display text-xl font-extrabold text-ink">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function MarketBrowser({ initialData, initialError, initialQuery, initialCategory, initialMode, focusProductId }: {
  initialData?: StorefrontPageData;
  initialError: boolean;
  initialQuery: string;
  initialCategory: string;
  initialMode: ShopMode | null;
  focusProductId: string | null;
}) {
  const market = useGlobalMarket();
  const { preferredMode, setPreferredMode } = useStorefrontCart();
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(initialCategory);
  const [sort, setSort] = useState<Sort>('default');
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [extras, setExtras] = useState<Set<Extra>>(new Set());
  const [channel, setChannel] = useState<ChannelChoice>('all');
  const [filters, setFilters] = useState<StorefrontFilters>({ query: initialQuery, category: initialCategory, fresh: false, sort: 'default' });
  const [now, setNow] = useState(0);
  const [focus, setFocus] = useState<StorefrontProduct | null>(null);
  const { products, loading, error, retry, hasMore, categories, loadMore, facts } = useStorefrontProducts(40, market.location, filters, initialData, initialError);

  useEffect(() => { if (initialMode) setPreferredMode(initialMode); }, [initialMode, setPreferredMode]);
  // Links such as the promo banner change ?category= without remounting the page.
  useEffect(() => { setCategory(initialCategory); }, [initialCategory]);
  useEffect(() => { setQuery(initialQuery); }, [initialQuery]);
  // ?from=farm or ?from=market opens Farm to door or Market to door.
  useEffect(() => { setChannel(channelFromSearch(window.location.search)); }, []);

  useEffect(() => {
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setFilters({
      query,
      category,
      fresh: extras.has('fresh'),
      sort: sort === 'nearby' && !market.location ? 'default' : sort,
      maxPrice: maxPrice === null ? undefined : String(maxPrice),
      channel: channel === 'all' ? undefined : channel,
    }), 300);
    return () => window.clearTimeout(timer);
  }, [query, category, extras, sort, maxPrice, market.location, channel]);

  // Deep link from elsewhere: /market?product=<id> shows that product first.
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
    for (const [key, value] of [['q', filters.query], ['category', filters.category], ['from', filters.channel]] as const) {
      if (value) url.searchParams.set(key, value); else url.searchParams.delete(key);
    }
    window.history.replaceState(window.history.state, '', url);
  }, [filters.query, filters.category, filters.channel]);

  const visible = useMemo(() => products.filter((product) =>
    (!extras.has('graded') || productGrade(product) !== null)
    && (!extras.has('savings') || product.wholesale_price < product.retail_price)), [products, extras]);
  const families = useMemo(() => groupProductFamilies(visible), [visible]);
  const featured = useMemo(() => pickFeatured(products, 5), [products]);
  const heroImage = useMemo(() => (products.find((product) => /fruit/i.test(product.category) && product.image_url) ?? products.find((product) => product.image_url))?.image_url ?? null, [products]);
  const promo = useMemo(() => {
    const fruit = products.find((product) => /fruit/i.test(product.category) && product.image_url);
    const pick = fruit ?? products.find((product) => product.image_url);
    return pick ? { image: pick.image_url, category: pick.category } : null;
  }, [products]);
  const categoryList = useMemo(() => {
    const names = Object.keys(facts.counts).length ? Object.keys(facts.counts).sort((a, b) => a.localeCompare(b)) : categories;
    return names.map((name) => ({ name, count: facts.counts[name] }));
  }, [facts.counts, categories]);
  const allCount = facts.total ?? Object.values(facts.counts).reduce((sum, value) => sum + value, 0);
  const priceCeiling = facts.priceRange ? Math.ceil(facts.priceRange.max / 100) * 100 : null;

  const toggleExtra = (key: Extra) => setExtras((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const clearAll = () => { setQuery(''); setCategory(''); setExtras(new Set()); setMaxPrice(null); setSort('default'); };
  const filtered = Boolean(query || category || extras.size || maxPrice !== null);

  const filterBlocks = (
    <div className="space-y-8">
      <SideBlock title="Categories">
        <ul className="space-y-1">
          {[{ name: '', count: allCount || undefined }, ...categoryList].map(({ name, count }) => (
            <li key={name || 'all'}>
              <button
                type="button"
                aria-pressed={category === name}
                onClick={() => setCategory(name)}
                className={cn('flex min-h-10 w-full items-center gap-2 rounded-xl px-2 text-left font-semibold transition', category === name ? 'bg-leaf-soft text-leaf-deep' : 'text-leaf hover:bg-leaf-soft/60')}
              >
                {(() => { const Icon = categoryIcon(name); return <Icon size={17} aria-hidden className="shrink-0" />; })()}
                <span className="min-w-0 flex-1 truncate">{name || 'All products'}</span>
                {typeof count === 'number' && <span className="text-sm text-ink-mute">({count})</span>}
              </button>
            </li>
          ))}
        </ul>
      </SideBlock>

      {priceCeiling !== null && (
        <SideBlock title="Price">
          <label htmlFor="market-max-price" className="sr-only">Highest price per unit</label>
          <input
            id="market-max-price"
            type="range"
            min={0}
            max={priceCeiling}
            step={100}
            value={maxPrice ?? priceCeiling}
            onChange={(event) => { const value = Number(event.target.value); setMaxPrice(value >= priceCeiling ? null : value); }}
            className="w-full accent-[#2E7D32]"
          />
          <p className="mt-1 flex justify-between text-sm font-semibold text-ink-soft">
            <span>{market.formatPrice(0)}</span>
            <span>{maxPrice === null ? 'Any price' : `Up to ${market.formatPrice(maxPrice)}`}</span>
          </p>
        </SideBlock>
      )}

      <SideBlock title="Additional">
        <ul className="space-y-1">
          {EXTRAS.map(({ key, label }) => (
            <li key={key}>
              <label className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-xl px-2 text-ink-soft hover:bg-leaf-soft/60">
                <input type="checkbox" checked={extras.has(key)} onChange={() => toggleExtra(key)} className="h-4 w-4 accent-[#2E7D32]" />
                {key === 'fresh' && <Sprout size={15} aria-hidden className="text-leaf" />}
                {label}
              </label>
            </li>
          ))}
        </ul>
      </SideBlock>
    </div>
  );

  const sideExtras = (
    <div className="space-y-8">
      <FeaturedProducts products={featured} />
      {promo && (
        <PromoBanner
          image={promo.image}
          title={`Fresh ${promo.category}`}
          subtitle="Picked by Saplaya farmers"
          href={`?category=${encodeURIComponent(promo.category)}`}
        />
      )}
    </div>
  );

  return (
    <div className="pb-16">
      <PageHero title={MARKET_LABEL.en} image={heroImage} crumbs={[{ href: siteHref('/'), label: 'Home' }, { label: MARKET_LABEL.en }]} />
      <ReviewsTicker />

      <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3 pt-8">
          <div>
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">{channel === 'market' ? 'Market to door' : channel === 'farm' ? 'Farm to door' : 'Fresh Produce Market'}</h2>
          </div>
          <div className="w-full sm:w-80"><ModeSlide value={preferredMode} onChange={setPreferredMode} /></div>
        </div>
        <div className="mt-4 max-w-2xl"><ChannelSwitch value={channel} onChange={setChannel} /></div>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-[290px_minmax(0,1fr)] lg:gap-8">
          <label className="relative block">
            <span className="sr-only">Search the {MARKET_LABEL.en}</span>
            <input
              type="search"
              maxLength={100}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Keywords"
              className="h-14 w-full rounded-xl border border-line bg-white pl-4 pr-14 text-base placeholder:text-ink-mute focus:border-leaf"
            />
            <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 grid w-14 place-items-center rounded-r-xl border-l border-line bg-milk text-ink-soft"><Search size={18} /></span>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-ink-soft" aria-live="polite">
              {loading && !products.length ? 'Loading products…' : `${facts.total ?? visible.length} product${(facts.total ?? visible.length) === 1 ? '' : 's'}`}
              {facts.understood && !loading && <span className="ml-1 font-normal">for <span className="font-bold text-ink">{facts.understood}</span></span>}
              {filtered && <button type="button" onClick={clearAll} className="ml-2 inline-flex items-center gap-1 font-bold text-leaf-deep underline"><X size={14} aria-hidden /> Clear filters</button>}
            </p>
            <label className="flex h-14 items-center gap-3 rounded-xl bg-white px-4 shadow-soft">
              <span className="text-sm font-semibold text-ink-soft">Sort by:</span>
              <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="bg-transparent font-bold text-ink outline-none">
                {SORTS.map((option) => (
                  <option key={option.value} value={option.value} disabled={option.value === 'nearby' && !market.location}>{option.label}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[290px_minmax(0,1fr)]">
          <aside className="hidden space-y-8 lg:block" aria-label="Filters">
            {filterBlocks}
            {sideExtras}
          </aside>

          <div>
            <details className="mb-4 rounded-2xl border border-line bg-white lg:hidden">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-bold text-ink">
                <SlidersHorizontal size={18} aria-hidden /> Filters and categories
                {filtered && <span className="ml-auto rounded-full bg-leaf px-2 py-0.5 text-xs text-white">On</span>}
              </summary>
              <div className="border-t border-line p-4">{filterBlocks}</div>
            </details>

            {focus && (
              <section aria-label="Selected product" className="mb-6">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl font-extrabold">You were looking at</h2>
                  <button type="button" onClick={() => setFocus(null)} className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm font-bold text-ink-soft"><X size={16} aria-hidden /> Dismiss</button>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  <ProductCard product={focus} fresh={harvestedWithinDay(focus, now)} priority onCategory={(value) => { setCategory(value); setFocus(null); }} />
                </div>
              </section>
            )}

            {!loading && !error && facts.cabinets.length > 0 && (
              <ul aria-label="Products with several options" className="mb-6 space-y-3">
                {facts.cabinets.map((cabinet) => (
                  <li key={cabinet.id}>
                    <Link
                      href={`/products/family/${encodeURIComponent(cabinet.id)}`}
                      className="flex items-center gap-4 rounded-3xl border-2 border-sun bg-white p-3 pr-4 shadow-soft transition hover:border-leaf"
                    >
                      <span className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-milk">
                        <SmartImage src={cabinet.image_url ?? undefined} alt={cabinet.name} sizes="80px" className="absolute inset-0 h-full w-full" imgClassName="!object-cover" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-display text-lg font-extrabold text-ink">
                          {cabinet.name}
                        </span>
                        <span className="block text-sm font-semibold text-ink-soft">
                          {cabinet.drawer_count} {cabinet.drawer_count === 1 ? 'option' : 'options'} · from {market.formatPrice(cabinet.price_from)} / {cabinet.price_from_unit}
                        </span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-sm font-extrabold text-leaf-deep">
                        <span className="hidden sm:inline">See all</span> <ChevronRight size={18} aria-hidden />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {loading && !products.length ? (
              <ProductSkeletons count={6} label="Loading products" className="grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-3" />
            ) : error ? (
              <div className="rounded-3xl border border-line bg-white p-8 text-center">
                <p className="font-bold text-ink">Products are temporarily unavailable.</p>
                <button type="button" onClick={retry} className="mt-3 min-h-11 font-bold text-leaf-deep underline">Try again</button>
              </div>
            ) : families.length === 0 ? (
              <div className="rounded-3xl border border-line bg-white p-8 text-center text-ink-soft">
                <p className="font-bold text-ink">No matching products.</p>
                <p className="mt-1">Try another search, or <button type="button" onClick={clearAll} className="font-bold text-leaf-deep underline">clear filters</button>.</p>
              </div>
            ) : (
              <>
                <ul className="grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-3" aria-label="Products">
                  {families.map(({ lead, variants }, index) => (
                    <li key={lead.id}>
                      <ProductCard
                        product={lead}
                        variants={variants}
                        fresh={harvestedWithinDay(lead, now)}
                        priority={index < 3}
                        sizes="(max-width: 1279px) 50vw, 30vw"
                        onCategory={(value) => setCategory(value)}
                      />
                    </li>
                  ))}
                </ul>
                {hasMore && (
                  <div className="mt-8 text-center">
                    <button type="button" onClick={() => void loadMore()} disabled={loading} className="min-h-12 rounded-full border-2 border-sun bg-white px-8 font-bold text-leaf-deep transition hover:bg-sun disabled:opacity-60">
                      {loading ? 'Loading…' : 'Load more products'}
                    </button>
                  </div>
                )}
              </>
            )}

            <div className="mt-10 lg:hidden">{sideExtras}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
