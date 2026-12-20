'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, Grid2X2, LayoutGrid, Search } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { ProductCard } from '@/components/product/ProductCard';
import { localDayPeriod, type LocalDayPeriod } from '@/lib/format';
import { useStorefrontProducts, type StorefrontFilters, type StorefrontPageData } from '@/lib/storefront';
import { harvestedWithinDay, PRODUCT_GROUPS, productGroup } from '@/lib/product-card';
import { MARKET_LABEL, marketHref } from '@/lib/market-brand';
import { useGlobalMarket } from '@/lib/global-market';
import { useStorefrontCart } from '@/lib/cart';
import { volumeTheme } from '@/lib/volume';
import { ModeSlide } from './ModeSlide';
import { ProductSkeletons } from '@/components/product/ProductSkeletons';

export function FreshToday({
  showShoppingMode = false,
  initialData,
  initialError = false,
  initialQuery = '',
  initialCategory = '',
}: {
  showShoppingMode?: boolean;
  initialData?: StorefrontPageData;
  initialError?: boolean;
  initialQuery?: string;
  initialCategory?: string;
}) {
  const market = useGlobalMarket();
  const { lines, mode, preferredMode, setPreferredMode } = useStorefrontCart();
  const theme = volumeTheme(mode);
  const [localPeriod, setLocalPeriod] = useState<LocalDayPeriod | null>(null);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(0);
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(initialCategory);
  const [fresh, setFresh] = useState(false);
  const [filters, setFilters] = useState<StorefrontFilters>({ query: initialQuery, category: initialCategory });
  const [basketNotice, setBasketNotice] = useState<{ id: string; name: string; unit: string } | null>(null);
  const [compact, setCompact] = useState(false);
  const reduceMotion = useReducedMotion();
  const { products, loading, error, retry, hasMore, categories, loadMore } = useStorefrontProducts(
    40,
    market.location,
    filters,
    initialData,
    initialError,
  );
  const searching = Boolean(filters.query?.trim() || filters.category || filters.fresh);

  useEffect(() => {
    const timer = setTimeout(() => {
      setExpandedSections({});
      setFilters({ query, category, fresh });
    }, 300);
    return () => clearTimeout(timer);
  }, [query, category, fresh]);

  useEffect(() => {
    if (!basketNotice) return;
    const timer = setTimeout(() => setBasketNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [basketNotice]);

  const sections = searching ? [{
    key: 'results', title: 'Search results', description: 'Products matching your selected filters.',
    products, total: products.length,
  }] : [
    { key: 'fresh', title: 'Fresh today', description: 'Harvested within the last 24 hours.' },
    ...PRODUCT_GROUPS,
  ].map((section) => {
    const matches = products.filter((product) => (section.key === 'fresh'
      ? harvestedWithinDay(product, now)
      : productGroup(product.category) === section.key));
    return {
      ...section,
      products: expandedSections[section.key] ? matches : matches.slice(0, 3),
      total: matches.length,
    };
  }).filter((section) => section.total > 0);

  useEffect(() => {
    const updateLocalPeriod = () => {
      setLocalPeriod(localDayPeriod());
      setNow(Date.now());
    };
    updateLocalPeriod();
    const interval = setInterval(updateLocalPeriod, 60_000);
    return () => clearInterval(interval);
  }, []);

  return (
    <section id="fresh" className="py-12 sm:py-16" style={{ backgroundColor: theme.background }}>
      <div className="mx-auto max-w-7xl px-5">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div>
            <h2 className="max-w-xl font-display text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
              On the shelf {localPeriod ? `this ${localPeriod}` : 'today'}.
            </h2>
            <p className="mt-4 max-w-xl text-lg text-ink-soft">
              Find ingredients for everyday meals or stock up for your business, with produce from farms and pantry essentials in one place.
            </p>
          </div>
          <a
            href={marketHref('/market', { q: query.trim() || undefined, category: category || undefined, mode: preferredMode })}
            className="group inline-flex min-h-11 items-center gap-1.5 border-b-2 pb-0.5 text-base font-extrabold transition"
            style={{ color: theme.accent, borderColor: `${theme.accent}40` }}
          >
            Browse the full {MARKET_LABEL.en.toLowerCase()}
            <ArrowUpRight size={18} aria-hidden className="transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </a>
        </div>
        {showShoppingMode && (
          <div className="mt-6">
            <ModeSlide value={preferredMode} onChange={setPreferredMode} />
          </div>
        )}
        {market.location && (
          <p className="mt-2 text-sm font-semibold text-leaf-deep">
            {market.placeNameStatus === 'ready'
              ? <>Discover stocked farms near {market.placeName} · Google Maps.</>
              : market.placeNameStatus === 'loading'
                ? 'Finding where you are…'
                : 'Nearby farms are prioritized. Your place name is unavailable.'}
          </p>
        )}
        {market.ratesLoading && market.currency !== 'TZS' ? (
          <p role="status" className="mt-2 text-sm text-ink-soft">
            Updating display prices.
          </p>
        ) : market.ratesUnavailable ? (
          <p role="status" className="mt-2 text-sm font-semibold text-amber-800">
            Currency conversion is temporarily unavailable.
          </p>
        ) : market.currency !== 'TZS' ? (
          <p className="mt-2 text-sm text-ink-soft">
            Approximate prices in {market.currency} · rate updated {market.exchangeUpdatedAt}.
          </p>
        ) : null}

        <div className="mt-6 max-w-3xl">
          <div className="flex items-center gap-2 sm:gap-3">
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">Search products</span>
            <Search size={19} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-mute" />
            <input
              type="search"
              maxLength={100}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search products or categories"
              className="w-full rounded-2xl border bg-white py-3 pl-11 pr-4 text-base placeholder:text-ink-mute"
              style={{ borderColor: theme.button, backgroundColor: mode === 'wholesale' ? theme.soft : '#FFFFFF' }}
            />
          </label>
            <div role="radiogroup" aria-label="Grid density" className="relative inline-flex shrink-0 rounded-full border border-line bg-white p-1">
              {([['large', Grid2X2, 'Larger cards'], ['compact', LayoutGrid, 'More per row']] as const).map(([value, Icon, label]) => {
                const active = (value === 'compact') === compact;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={label}
                    title={label}
                    style={active ? { color: theme.buttonText } : undefined}
                    onClick={() => setCompact(value === 'compact')}
                    className={`relative grid h-9 w-11 place-items-center rounded-full transition-colors ${active ? '' : 'text-ink-mute hover:text-ink'}`}
                  >
                    {active && <motion.span layoutId="grid-density" className="absolute inset-0 rounded-full" style={{ backgroundColor: theme.button }} transition={{ type: 'spring', damping: 26, stiffness: 340 }} />}
                    <Icon size={17} aria-hidden className="relative" />
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-3 flex gap-2 overflow-x-auto pb-2" aria-label="Product filters">
            <button type="button" aria-pressed={fresh} onClick={() => setFresh(!fresh)} className="shrink-0 rounded-full border px-3 py-2 text-sm font-bold" style={fresh ? { color: theme.accent, backgroundColor: theme.soft, borderColor: theme.accent } : undefined}>Harvested today</button>
            {['', ...categories].map((value) => (
              <button key={value || 'all'} type="button" aria-pressed={category === value} onClick={() => setCategory(value)} className="shrink-0 rounded-full border px-3 py-2 text-sm font-bold" style={category === value ? { color: theme.accent, backgroundColor: theme.soft, borderColor: theme.accent } : undefined}>{value || 'All'}</button>
            ))}
          </div>
        </div>

        {loading && !products.length ? (
          <ProductSkeletons count={4} label="Loading available products" className="mt-12 grid grid-cols-2 gap-3 sm:gap-4" />
        ) : error && !products.length ? (
          <div className="mt-12 rounded-3xl border border-line bg-white p-8 text-center">
            <p className="font-bold text-ink">{filters.sort === 'nearby' && !market.location ? 'Allow location access to sort by nearby farms, or choose another sort.' : 'Products are temporarily unavailable.'}</p>
            <button type="button" onClick={retry} className="mt-4 font-bold text-leaf-deep underline">Try again</button>
          </div>
        ) : products.length === 0 ? (
          <div className="mt-12 rounded-3xl border border-line bg-white p-8 text-center text-ink-soft">
            <p className="font-bold text-ink">{searching ? 'No matching products.' : 'No items are in stock right now.'}</p>
            <p className="mt-2">{searching ? 'Try another search or change your filters.' : 'New listings will appear here as farms add approved prices and available stock.'}</p>
          </div>
        ) : (
          <div className="mt-8 space-y-9">
            {sections.map((section) => (
              <div key={section.key}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-xl font-extrabold sm:text-2xl">{section.title}</h3>
                    <p className="mt-1 text-sm text-ink-soft">{section.description}</p>
                  </div>
                  {!searching && section.total > 3 && (
                    <button
                      type="button"
                      aria-expanded={Boolean(expandedSections[section.key])}
                      aria-controls={`section-products-${section.key}`}
                      onClick={() => setExpandedSections((current) => ({ ...current, [section.key]: !current[section.key] }))}
                      className="min-h-11 rounded-xl px-2 font-bold text-leaf-deep underline"
                    >
                      {expandedSections[section.key] ? 'See less' : 'See more'}
                    </button>
                  )}
                </div>
                <div id={`section-products-${section.key}`} className={`grid gap-3 sm:gap-4 ${compact ? 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4' : 'grid-cols-1 min-[400px]:grid-cols-2 lg:grid-cols-3'}`}>
                  {section.products.map((product, index) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      fresh={section.key === 'fresh' || harvestedWithinDay(product, now)}
                      priority={index === 0 && section === sections[0]}
                      sizes={compact ? '(max-width: 639px) 50vw, (max-width: 1279px) 33vw, 25vw' : '(max-width: 399px) 100vw, (max-width: 1023px) 50vw, 33vw'}
                      onCategory={(value) => { setCategory(value); setFresh(false); }}
                      onAdded={(item) => setBasketNotice({ id: item.id, name: item.name, unit: item.unit })}
                    />
                  ))}
                </div>
              </div>
            ))}
            {hasMore && <button type="button" onClick={() => void loadMore()} className="min-h-11 rounded-xl px-3 font-bold text-leaf-deep underline">Load more products</button>}
          </div>
        )}
      </div>
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {basketNotice && `${basketNotice.name} added. ${lines.find((line) => line.product.id === basketNotice.id)?.qty ?? 0} ${basketNotice.unit} in your basket.`}
      </span>
      <AnimatePresence>
        {basketNotice && (
          <motion.div initial={reduceMotion ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduceMotion ? 0 : 16 }} className="fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-white/80 bg-white/95 px-3 py-2 shadow-lift backdrop-blur-md">
            <p aria-hidden="true" className="min-w-0 flex-1 break-words text-sm font-bold text-ink">
              {basketNotice.name} added · {lines.find((line) => line.product.id === basketNotice.id)?.qty ?? 0} {basketNotice.unit}
            </p>
            <Link href="/checkout" className="shrink-0 rounded-xl px-3 py-2 text-sm font-extrabold" style={{ backgroundColor: theme.button, color: theme.buttonText }}>Basket</Link>
            <button type="button" onClick={() => setBasketNotice(null)} aria-label="Dismiss basket notification" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-xl text-ink-soft"><span aria-hidden="true">×</span></button>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
