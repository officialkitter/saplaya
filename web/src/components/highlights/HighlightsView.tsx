'use client';

import { ArrowRight, Check, Flame, Gift, Heart, Layers, PiggyBank, ShoppingBasket, Star, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ProductCard } from '@/components/product/ProductCard';
import { SmartImage } from '@/components/ui/SmartImage';
import { useStorefrontCart } from '@/lib/cart';
import { cn } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { parseHighlights, type HighlightCombo, type HighlightSection, type HighlightSectionId, type HighlightsData } from '@/lib/highlights';
import { MarketLink } from '@/lib/market-base';
import { labeledName, quantityLabel } from '@/lib/product-variants';
import { getCustomerClient } from '@/lib/storefront-auth';
import type { StorefrontProduct } from '@/lib/storefront-contract';
import { AutoSlider } from './AutoSlider';
import { BudgetPlanner } from './BudgetPlanner';
import styles from './highlights.module.css';

type Look = { icon: LucideIcon; bg: string; ink: string; chip: string };
const LOOK: Record<HighlightSectionId | 'combos', Look> = {
  recommended: { icon: Star, bg: 'bg-leaf', ink: 'text-white', chip: 'bg-sun text-ink' },
  special: { icon: Gift, bg: 'bg-sun', ink: 'text-ink', chip: 'bg-leaf text-white' },
  combos: { icon: Layers, bg: 'bg-leaf-deep', ink: 'text-white', chip: 'bg-sun text-ink' },
  trending: { icon: Flame, bg: 'bg-white', ink: 'text-ink', chip: 'bg-leaf text-white' },
  picked: { icon: Heart, bg: 'bg-leaf-soft', ink: 'text-leaf-deep', chip: 'bg-leaf text-white' },
  budget: { icon: PiggyBank, bg: 'bg-sun-soft', ink: 'text-ink', chip: 'bg-leaf text-white' },
};

const HERO_MS = 6500;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * The page's front cover, set like a market almanac: a numbered chapter, a serif headline,
 * the product in an arched market-window frame and a chapter bar to move between sections.
 */
function Hero({ data }: { data: HighlightsData }) {
  const market = useGlobalMarket();
  const slides = useMemo(() => {
    const fromSections = data.sections.filter((section) => section.items.length).map((section) => ({
      id: section.id as HighlightSectionId | 'combos', title: section.title, subtitle: section.subtitle,
      photos: section.items.filter((item) => item.image_url).slice(0, 2),
    }));
    if (data.combos.length) {
      const photos = data.combos.flatMap((combo) => combo.lines.map((line) => line.product)).filter((item) => item.image_url).slice(0, 2);
      fromSections.splice(Math.min(2, fromSections.length), 0, { id: 'combos', title: 'Combos', subtitle: 'Ready baskets for a meal or a week', photos });
    }
    return fromSections;
  }, [data]);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [month, setMonth] = useState('');

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(query.matches);
    setMonth(MONTHS[new Date().getMonth()]);
  }, []);
  useEffect(() => {
    if (paused || reduced || slides.length < 2) return;
    const timer = window.setTimeout(() => setActive((index) => (index + 1) % slides.length), HERO_MS);
    return () => window.clearTimeout(timer);
  }, [active, paused, reduced, slides.length]);

  if (!slides.length) return null;
  const number = (index: number) => String(index + 1).padStart(2, '0');
  return (
    <section
      aria-roledescription="carousel"
      aria-label="Highlights"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      className={cn(styles.hero, styles.almanac, 'overflow-hidden rounded-[28px] text-white shadow-[0_30px_70px_-34px_rgba(15,61,20,0.9)]')}
    >
      <div className="relative h-[360px] sm:h-[380px]">
        {slides.map((slide, index) => {
          const Icon = LOOK[slide.id].icon;
          const [main, second] = slide.photos;
          return (
            <div key={slide.id} data-active={index === active} aria-hidden={index !== active} className={cn(styles.heroSlide, 'grid grid-cols-1 items-center gap-6 px-6 pb-6 pt-7 sm:grid-cols-[1.15fr_1fr] sm:px-10 sm:py-9')}>
              <div className={cn(styles.heroText, 'relative z-10 max-w-lg')}>
                <p className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.28em] text-[#FFD54F]">
                  <span>Saplaya Highlights{month ? ` · ${month}` : ''}</span>
                  <span aria-hidden className="hidden h-px w-10 bg-[#FFD54F]/60 sm:block" />
                </p>
                <p className="mt-4 flex items-baseline gap-3">
                  <span className="font-serif text-5xl leading-none text-white/25 sm:text-6xl" aria-hidden>{number(index)}</span>
                  <span className="inline-flex items-center gap-1.5 font-serif text-lg italic text-[#FFE082]"><Icon size={16} aria-hidden /> {slide.title}</span>
                </p>
                <h2 className="mt-2 font-serif text-[28px] leading-[1.12] sm:text-[40px]">{slide.subtitle}</h2>
                <a href={`#${slide.id}`} tabIndex={index === active ? 0 : -1} className={cn(styles.shine, 'mt-6 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#FFD54F] px-5 text-sm font-extrabold text-[#15261A] shadow-md transition hover:gap-3')}>
                  Shop {slide.title.toLowerCase()} <ArrowRight size={16} aria-hidden />
                </a>
              </div>
              {main && (
                <div className="relative hidden h-full items-center justify-center sm:flex" aria-hidden>
                  <div className={cn(styles.heroPhoto, styles.arch, 'relative h-[290px] w-[220px] overflow-hidden bg-[#FBF8EF]')}>
                    <SmartImage src={main.image_url ?? undefined} alt="" label={main.name} className="absolute inset-0" frame={main.image_frame} frameMode={main.image_fit === 'fill' ? 'cover' : 'contain'} imgClassName={main.image_fit === 'fill' ? '!object-cover' : 'object-contain p-4'} sizes="240px" />
                  </div>
                  {second && (
                    <div className={cn(styles.heroPhoto, 'absolute bottom-6 left-[8%] h-24 w-24 overflow-hidden rounded-full bg-white ring-4 ring-[#FFD54F]')}>
                      <SmartImage src={second.image_url ?? undefined} alt="" label={second.name} className="absolute inset-0" frame={second.image_frame} frameMode={second.image_fit === 'fill' ? 'cover' : 'contain'} imgClassName={second.image_fit === 'fill' ? '!object-cover' : 'object-contain p-2'} sizes="96px" />
                    </div>
                  )}
                  <div className={cn(styles.heroPhoto, styles.tag, 'absolute right-[6%] top-8 rounded-2xl bg-white px-3.5 py-2 text-[#15261A] shadow-lg')}>
                    <p className="max-w-[9rem] truncate text-[11px] font-bold uppercase tracking-wider text-[#5F6B5F]">{main.name}</p>
                    <p className="font-serif text-lg font-bold leading-tight">from {market.formatPrice(main.retail_price)}</p>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <nav aria-label="Highlights chapters" className="relative z-10 flex gap-1 overflow-x-auto border-t border-white/10 bg-black/15 px-3 py-2 [scrollbar-width:none] sm:px-6">
        {slides.map((slide, index) => (
          <button key={slide.id} type="button" onClick={() => setActive(index)} aria-label={`Show ${slide.title}`} aria-current={index === active}
            className={cn('group relative min-h-11 shrink-0 rounded-xl px-3 pb-2 pt-1.5 text-left transition', index === active ? 'text-white' : 'text-white/55 hover:text-white/85')}>
            <span className="flex items-baseline gap-2 whitespace-nowrap">
              <span className="font-serif text-xs text-[#FFD54F]">{number(index)}</span>
              <span className="text-sm font-bold">{slide.title}</span>
            </span>
            <span className="absolute inset-x-3 bottom-1 h-0.5 overflow-hidden rounded-full bg-white/15">
              {index === active && <span key={active} data-running="true" data-paused={paused} className={cn(styles.dotFill, 'absolute inset-0 rounded-full bg-[#FFD54F]')} style={{ ['--duration' as string]: `${HERO_MS}ms` }} />}
            </span>
          </button>
        ))}
      </nav>
    </section>
  );
}

function SectionHeading({ id, title, subtitle, action }: { id: HighlightSectionId | 'combos'; title: string; subtitle: string; action?: React.ReactNode }) {
  const Icon = LOOK[id].icon;
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.24em] text-leaf">
          <Icon size={14} aria-hidden /> {title}
          <span aria-hidden className="h-px w-8 bg-[#C9A227]/70" />
        </p>
        <h2 className="mt-1 font-serif text-[26px] leading-tight text-ink">{subtitle || title}</h2>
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
