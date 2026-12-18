'use client';

import { ArrowRight, Check, Flame, Heart, Layers, PiggyBank, ShoppingBasket, Sparkles, Star, Wallet, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ProductCard } from '@/components/product/ProductCard';
import { SmartImage } from '@/components/ui/SmartImage';
import { useStorefrontCart } from '@/lib/cart';
import { cn, formatTZS } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { basketTotal, budgetState, fillToBudget, parseHighlights, type HighlightCombo, type HighlightSection, type HighlightSectionId, type HighlightsData } from '@/lib/highlights';
import { MarketLink } from '@/lib/market-base';
import { labeledName, quantityLabel } from '@/lib/product-variants';
import { getCustomerClient } from '@/lib/storefront-auth';
import type { StorefrontProduct } from '@/lib/storefront-contract';
import { AutoSlider } from './AutoSlider';
import styles from './highlights.module.css';

type Look = { icon: LucideIcon; bg: string; ink: string; chip: string };
const LOOK: Record<HighlightSectionId | 'combos', Look> = {
  recommended: { icon: Star, bg: 'bg-leaf', ink: 'text-white', chip: 'bg-sun text-ink' },
  special: { icon: Sparkles, bg: 'bg-sun', ink: 'text-ink', chip: 'bg-leaf text-white' },
  combos: { icon: Layers, bg: 'bg-leaf-deep', ink: 'text-white', chip: 'bg-sun text-ink' },
  trending: { icon: Flame, bg: 'bg-white', ink: 'text-ink', chip: 'bg-leaf text-white' },
  picked: { icon: Heart, bg: 'bg-leaf-soft', ink: 'text-leaf-deep', chip: 'bg-leaf text-white' },
  budget: { icon: PiggyBank, bg: 'bg-sun-soft', ink: 'text-ink', chip: 'bg-leaf text-white' },
};

const HERO_MS = 6000;
const BUDGET_KEY = 'saplaya.highlights.budget';

function Hero({ data }: { data: HighlightsData }) {
  const slides = useMemo(() => {
    const fromSections = data.sections.filter((section) => section.items.length).map((section) => ({
      id: section.id as HighlightSectionId | 'combos', title: section.title, subtitle: section.subtitle,
      photos: section.items.filter((item) => item.image_url).slice(0, 3),
    }));
    if (data.combos.length) {
      const photos = data.combos.flatMap((combo) => combo.lines.map((line) => line.product)).filter((item) => item.image_url).slice(0, 3);
      fromSections.splice(Math.min(2, fromSections.length), 0, { id: 'combos', title: 'Combos', subtitle: 'Ready baskets for a meal or a week', photos });
    }
    return fromSections;
  }, [data]);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(query.matches);
  }, []);
  useEffect(() => {
    if (paused || reduced || slides.length < 2) return;
    const timer = window.setTimeout(() => setActive((index) => (index + 1) % slides.length), HERO_MS);
    return () => window.clearTimeout(timer);
  }, [active, paused, reduced, slides.length]);

  if (!slides.length) return null;
  return (
    <section
      aria-roledescription="carousel"
      aria-label="Highlights"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      className={cn(styles.hero, 'overflow-hidden rounded-[28px] shadow-[0_24px_60px_-30px_rgba(27,94,32,0.55)]')}
    >
      <div className="relative h-[300px] sm:h-[340px]">
        {slides.map((slide, index) => {
          const look = LOOK[slide.id];
          const Icon = look.icon;
          return (
            <div key={slide.id} data-active={index === active} aria-hidden={index !== active} className={cn(styles.heroSlide, look.bg, look.ink, 'grid grid-cols-1 items-center gap-4 p-6 sm:grid-cols-[1.1fr_1fr] sm:p-10', slide.id === 'trending' && 'border border-line')}>
              <div className={cn(styles.heroText, 'relative z-10 max-w-md')}>
                <span className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-[0.16em]', look.chip)}>
                  <Icon size={14} aria-hidden /> {slide.title}
                </span>
                <h2 className="mt-3 font-display text-3xl font-extrabold leading-tight sm:text-4xl">{slide.subtitle}</h2>
                <a href={`#${slide.id}`} tabIndex={index === active ? 0 : -1} className={cn(styles.shine, 'mt-5 inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold shadow-md transition hover:gap-3', look.chip)}>
                  Shop {slide.title.toLowerCase()} <ArrowRight size={16} aria-hidden />
                </a>
              </div>
              <div className="absolute inset-y-0 right-0 hidden w-1/2 items-center justify-center gap-3 pr-8 sm:flex" aria-hidden>
                {slide.photos.map((photo, photoIndex) => (
                  <div key={photo.id} className={cn(styles.heroPhoto, 'relative overflow-hidden rounded-3xl bg-white shadow-xl ring-4 ring-white/70', photoIndex === 1 ? 'h-48 w-40 -translate-y-4' : 'h-40 w-32')}>
                    <SmartImage src={photo.image_url ?? undefined} alt="" label={photo.name} className="absolute inset-0" frame={photo.image_frame} frameMode={photo.image_fit === 'fill' ? 'cover' : 'contain'} imgClassName={photo.image_fit === 'fill' ? '!object-cover' : 'object-contain p-2'} sizes="160px" />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-center gap-2 bg-white px-4 py-3">
        {slides.map((slide, index) => (
          <button key={slide.id} type="button" onClick={() => setActive(index)} aria-label={`Show ${slide.title}`} aria-current={index === active}
            className={cn('relative h-2 overflow-hidden rounded-full bg-line transition-all', index === active ? 'w-12' : 'w-4 hover:bg-sun')}>
            {index === active && <span key={active} data-running="true" data-paused={paused} className={cn(styles.dotFill, 'absolute inset-0 rounded-full bg-leaf')} style={{ ['--duration' as string]: `${HERO_MS}ms` }} />}
          </button>
        ))}
      </div>
    </section>
  );
}

function SectionHeading({ id, title, subtitle, action }: { id: HighlightSectionId | 'combos'; title: string; subtitle: string; action?: React.ReactNode }) {
  const look = LOOK[id];
  const Icon = look.icon;
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className={cn('grid h-11 w-11 place-items-center rounded-2xl', id === 'special' || id === 'budget' ? 'bg-sun text-ink' : 'bg-leaf text-white')}><Icon size={20} aria-hidden /></span>
        <div>
          <h2 className="font-display text-2xl font-extrabold text-ink">{title}</h2>
          {subtitle && <p className="text-sm text-ink-soft">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

/** A product card with its name and lowest price always shown underneath, for quick scanning. */
function CaptionedCard({ product, options }: { product: StorefrontProduct; options: StorefrontProduct[] }) {
  const market = useGlobalMarket();
  const all = [product, ...options].filter((option) => option.stock > 0);
  const cheapest = (all.length ? all : [product]).reduce((best, option) => (option.retail_price < best.retail_price ? option : best));
  return (
    <div>
      <ProductCard product={product} variants={options} sizes="240px" />
      <div className="px-1.5 pt-2">
        <p className="truncate font-display text-[15px] font-extrabold text-ink">{product.name}</p>
        <p className="text-sm font-extrabold text-leaf-deep">
          {options.length ? 'From ' : ''}{market.formatPrice(cheapest.retail_price)}
          <span className="font-sans text-xs font-semibold text-ink-mute"> / {cheapest.unit}</span>
        </p>
      </div>
    </div>
  );
}

function ProductRow({ section, drawers, interval }: { section: HighlightSection; drawers: Record<string, StorefrontProduct[]>; interval: number }) {
  if (!section.items.length) return null;
  return (
    <section id={section.id} className="scroll-mt-28">
      <SectionHeading id={section.id} title={section.title} subtitle={section.subtitle}
        action={<MarketLink href="/market" className="inline-flex min-h-11 items-center gap-1 text-sm font-extrabold text-leaf-deep hover:underline">See all <ArrowRight size={15} aria-hidden /></MarketLink>} />
      <AutoSlider label={section.title} interval={interval}>
        {section.items.map((product) => {
          const family = product.variant?.family?.id;
          const others = family ? (drawers[family] ?? []).filter((option) => option.id !== product.id) : [];
          return <CaptionedCard key={product.id} product={product} options={others} />;
        })}
      </AutoSlider>
    </section>
  );
}

function ComboCard({ combo }: { combo: HighlightCombo }) {
  const { addLines } = useStorefrontCart();
  const market = useGlobalMarket();
  const [added, setAdded] = useState(false);
  const add = () => {
    addLines(combo.lines.map((line) => ({ product: line.product, qty: line.qty })));
    setAdded(true);
    window.setTimeout(() => setAdded(false), 2400);
  };
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-3xl border border-line bg-white shadow-sm transition hover:shadow-xl">
      <div className="relative flex h-28 items-center justify-center bg-gradient-to-br from-leaf-soft via-white to-sun-soft px-3">
        {combo.lines.slice(0, 4).map((line, index) => (
          <div key={line.product.id} className="relative -ml-4 h-20 w-20 overflow-hidden rounded-2xl bg-white shadow-md ring-2 ring-white first:ml-0" style={{ zIndex: 10 - index, transform: `rotate(${(index - 1.5) * 4}deg)` }}>
            <SmartImage src={line.product.image_url ?? undefined} alt="" label={line.product.name} className="absolute inset-0" frame={line.product.image_frame} frameMode={line.product.image_fit === 'fill' ? 'cover' : 'contain'} imgClassName={line.product.image_fit === 'fill' ? '!object-cover' : 'object-contain p-1.5'} sizes="80px" />
          </div>
        ))}
        <span className="absolute right-3 top-3 rounded-full bg-leaf px-2.5 py-1 text-xs font-extrabold text-white">{combo.lines.length} items</span>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h3 className="font-display text-lg font-extrabold text-ink">{combo.name}</h3>
        {combo.description && <p className="text-sm text-ink-soft">{combo.description}</p>}
        <ul className="mt-3 space-y-1 text-sm">
          {combo.lines.map((line) => (
            <li key={line.product.id} className="flex justify-between gap-2">
              <span className="truncate text-ink">{labeledName(line.product)} <span className="text-ink-mute">· {quantityLabel(line.qty, line.product.unit)}</span></span>
              <span className="shrink-0 font-bold text-ink-soft">{market.formatPrice(line.total)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-3">
          <p className="whitespace-nowrap text-lg font-extrabold text-leaf-deep">{market.formatPrice(combo.total)}</p>
          <button type="button" onClick={add} className={cn('inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-extrabold transition', added ? 'bg-leaf-soft text-leaf-deep' : 'bg-leaf text-white hover:bg-leaf-deep')}>
            {added ? <><Check size={16} aria-hidden /> Added</> : <><ShoppingBasket size={16} aria-hidden /> Add all</>}
          </button>
        </div>
      </div>
    </article>
  );
}

/** Set a budget, watch the basket against it, and fill what is left with budget basics. */
function BudgetPlanner({ basics }: { basics: StorefrontProduct[] }) {
  const { lines, addLines, preferredMode } = useStorefrontCart();
  const [budgetText, setBudgetText] = useState('');
  const [filled, setFilled] = useState<number | null>(null);
  useEffect(() => { setBudgetText(window.localStorage.getItem(BUDGET_KEY) ?? ''); }, []);
  const budget = Number(budgetText.replace(/[^\d]/g, '')) || 0;
  const total = basketTotal(lines, preferredMode);
  const state = budgetState(total, budget);
  const save = (value: string) => {
    const digits = value.replace(/[^\d]/g, '').slice(0, 9);
    setBudgetText(digits ? Number(digits).toLocaleString('en-US') : '');
    setFilled(null);
    if (digits) window.localStorage.setItem(BUDGET_KEY, digits); else window.localStorage.removeItem(BUDGET_KEY);
  };
  const fill = () => {
    const result = fillToBudget(basics, state.left, new Set(lines.map((line) => line.product.id)));
    if (result.lines.length) addLines(result.lines);
    setFilled(result.lines.length);
  };
  const bar = state.tone === 'over' ? 'bg-red-600' : state.tone === 'close' ? 'bg-sun-deep' : 'bg-leaf';
  return (
    <div className="mb-5 grid gap-4 rounded-3xl border border-line bg-white p-5 shadow-sm md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] md:items-center">
      <label className="block">
        <span className="flex items-center gap-2 text-sm font-extrabold text-ink"><Wallet size={17} aria-hidden className="text-leaf" /> Your budget</span>
        <span className="mt-2 flex items-center gap-2 rounded-2xl border-2 border-line px-3 focus-within:border-leaf">
          <span className="text-sm font-bold text-ink-soft">TSh</span>
          <input inputMode="numeric" value={budgetText} onChange={(event) => save(event.target.value)} placeholder="20,000" aria-label="Your budget in Tanzanian shillings" className="h-12 w-full bg-transparent text-lg font-extrabold outline-none" />
        </span>
      </label>
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span className="text-ink-soft">Basket <strong className="text-ink">{formatTZS(total)}</strong></span>
          {budget > 0 && (
            <span className={cn('font-extrabold', state.tone === 'over' ? 'text-red-700' : 'text-leaf-deep')}>
              {state.tone === 'over' ? `${formatTZS(-state.left)} over` : `${formatTZS(state.left)} left`}
            </span>
          )}
        </div>
        <div className="mt-2 h-3 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Basket against budget" aria-valuemin={0} aria-valuemax={100} aria-valuenow={state.percent}>
          <div className={cn('h-full rounded-full transition-[width] duration-700', bar)} style={{ width: `${budget > 0 ? state.percent : 0}%` }} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={fill} disabled={!(state.left >= 500)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-leaf px-4 text-sm font-extrabold text-white transition hover:bg-leaf-deep disabled:cursor-not-allowed disabled:opacity-50">
            <PiggyBank size={16} aria-hidden /> Fill my budget
          </button>
          <p className="text-xs text-ink-soft" role="status">
            {filled === null ? 'Items from TSh 500. Delivery is added at checkout.' : filled ? `Added ${filled} ${filled === 1 ? 'item' : 'items'}.` : 'Nothing more fits this budget.'}
          </p>
        </div>
      </div>
    </div>
  );
}

export function HighlightsView({ initialData }: { initialData: HighlightsData | null }) {
  const market = useGlobalMarket();
  const [data, setData] = useState<HighlightsData | null>(initialData);
  const [failed, setFailed] = useState(!initialData);

  const load = useCallback(async () => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
    if (!apiUrl) return;
    try {
      // A shopper with a session (signed in or guest) gets picks from their own orders.
      const { data: session } = await getCustomerClient().auth.getSession().catch(() => ({ data: { session: null } }));
      const query = market.location ? `?lat=${market.location.lat}&lng=${market.location.lng}` : '';
      const response = await fetch(`${apiUrl}/highlights${query}`, {
        cache: 'no-store',
        headers: session.session ? { Authorization: `Bearer ${session.session.access_token}` } : {},
      });
      const parsed = response.ok ? parseHighlights(await response.json()) : null;
      if (parsed) { setData(parsed); setFailed(false); } else if (!initialData) setFailed(true);
    } catch {
      if (!initialData) setFailed(true);
    }
  }, [initialData, market.location]);

  useEffect(() => { void load(); }, [load]);

  if (!data) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10">
        {failed
          ? <div className="rounded-3xl border border-line bg-white p-8 text-center"><p className="font-bold text-ink">Highlights could not load.</p><button type="button" onClick={() => void load()} className="mt-3 min-h-11 rounded-full bg-leaf px-5 font-extrabold text-white">Try again</button></div>
          : <div className="h-[340px] animate-pulse rounded-[28px] bg-leaf-soft" aria-label="Loading highlights" />}
      </div>
    );
  }

  const section = (id: HighlightSectionId) => data.sections.find((item) => item.id === id);
  const order: HighlightSectionId[] = ['recommended', 'special'];
  const later: HighlightSectionId[] = ['trending', 'picked'];
  const budget = section('budget');
  return (
    <div className="mx-auto max-w-7xl space-y-12 px-4 pb-16 pt-6 sm:px-6">
      <Hero data={data} />
      {order.map((id, index) => { const value = section(id); return value ? <ProductRow key={id} section={value} drawers={data.drawers} interval={4200 + index * 600} /> : null; })}
      {data.combos.length > 0 && (
        <section id="combos" className="scroll-mt-28">
          <SectionHeading id="combos" title="Combos" subtitle="Ready baskets for a meal or a week" />
          <AutoSlider label="Combos" interval={5200}>
            {data.combos.map((combo) => <ComboCard key={combo.id} combo={combo} />)}
          </AutoSlider>
        </section>
      )}
      {later.map((id, index) => { const value = section(id); return value ? <ProductRow key={id} section={value} drawers={data.drawers} interval={4600 + index * 500} /> : null; })}
      {budget && budget.items.length > 0 && (
        <section id="budget" className="scroll-mt-28">
          <SectionHeading id="budget" title={budget.title} subtitle={budget.subtitle} />
          <BudgetPlanner basics={budget.items} />
          <AutoSlider label={budget.title} interval={5000}>
            {budget.items.map((product) => <CaptionedCard key={product.id} product={product} options={[]} />)}
          </AutoSlider>
        </section>
      )}
    </div>
  );
}
