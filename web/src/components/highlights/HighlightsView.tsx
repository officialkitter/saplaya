'use client';

import { ArrowRight, Check, Flame, Gift, Heart, Layers, PiggyBank, ShoppingBasket, Star, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ProductCard } from '@/components/product/ProductCard';
import { SmartImage } from '@/components/ui/SmartImage';
import { useStorefrontCart } from '@/lib/cart';
import { cn } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { parseHighlights, type HighlightCombo, type HighlightSection, type HighlightSectionId, type HighlightsData } from '@/lib/highlights';
import { MarketLink, useMarketPath } from '@/lib/market-base';
import { MARKET_POSTER, MARKET_VIDEO, type HeroCta, type HeroShowcaseItem, type HeroSlide } from '@/lib/hero-deck';
import { PromoStage } from './PromoStage';
import { labeledName, quantityLabel } from '@/lib/product-variants';
import { getCustomerClient } from '@/lib/storefront-auth';
import type { StorefrontProduct } from '@/lib/storefront-contract';
import { AutoSlider } from './AutoSlider';
import { ChristmasShowcase } from '@/components/seasonal/ChristmasShowcase';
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

/** Builds the promo deck: the brand promise first, then live slides from today's highlights. */
function useDeck(data: HighlightsData | null): HeroSlide[] {
  const market = useGlobalMarket();
  const marketPath = useMarketPath();
  return useMemo(() => {
    const order: HeroCta = { label: 'Order now', href: marketPath('/market'), variant: 'primary' };
    const shelf = (items: StorefrontProduct[]): HeroShowcaseItem[] => items.filter((item) => item.image_url).slice(0, 3).map((item) => ({
      id: item.id, name: item.name, image: item.image_url, price: market.formatPrice(item.retail_price), unit: item.unit, href: `/products/${encodeURIComponent(item.id)}`,
    }));
    // A full-bleed photo only when the product photo is a real scene, not a cut-out on white.
    const scene = (items: StorefrontProduct[]) => items.find((item) => item.image_url && item.image_fit === 'fill')?.image_url ?? MARKET_POSTER;
    const names = (items: { name: string }[]) => {
      const list = [...new Set(items.map((item) => item.name))].slice(0, 3);
      return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] ?? '';
    };
    const deck: HeroSlide[] = [{
      id: 'promise',
      kind: 'value',
      accent: 'avocado',
      eyebrow: 'You order, We deliver',
      headline: 'Straight from the market to your door',
      highlight: ['market', 'door'],
      body: 'Vegetables, fruit, grains and flour, bought fresh and brought to you. Order a little for your kitchen or a lot for your shop.',
      media: { image: MARKET_POSTER, alt: 'Tomatoes for sale at a busy market', video: MARKET_VIDEO, focus: '60% 50%' },
      ctas: [order, { label: 'View Today’s Fresh Harvest', href: data?.sections.some((section) => section.id === 'recommended' && section.items.length) ? '#recommended' : marketPath('/market'), variant: 'glass' }],
      durationMs: 9000,
    }];
    if (!data) return deck;
    const section = (id: HighlightSectionId) => data.sections.find((item) => item.id === id && item.items.length);
    const recommended = section('recommended');
    if (recommended) deck.push({
      id: 'harvest', kind: 'harvest', accent: 'gold', eyebrow: 'Today’s fresh harvest',
      headline: recommended.subtitle || 'Picked for you today', highlight: ['today', 'fresh', 'fair'],
      body: `${names(shelf(recommended.items).length ? shelf(recommended.items) : recommended.items)}${recommended.items.length > 3 ? ' and more' : ''}, all in stock now.`,
      media: { image: scene(recommended.items), alt: '' }, showcase: shelf(recommended.items),
      ctas: [{ label: 'View Today’s Fresh Harvest', href: '#recommended', variant: 'primary' }, { ...order, variant: 'glass' }],
    });
    const special = section('special');
    if (special) deck.push({
      id: 'specials', kind: 'campaign', accent: 'terracotta', eyebrow: special.title,
      headline: special.subtitle || 'Picked out for you', highlight: ['different', 'you'],
      body: `Picked out for you: ${names(shelf(special.items).length ? shelf(special.items) : special.items)}.`,
      media: { image: scene(special.items), alt: '' }, showcase: shelf(special.items),
      ctas: [{ label: 'See them all', href: '#special', variant: 'primary' }, { ...order, variant: 'glass' }],
    });
    if (data.combos.length) {
      const products = data.combos.flatMap((combo) => combo.lines.map((line) => line.product));
      deck.push({
        id: 'combos', kind: 'combo', accent: 'avocado', eyebrow: 'Ready baskets',
        headline: 'A whole meal, packed in one tap', highlight: ['meal', 'one'],
        body: `${names(data.combos)}. Everything for the pot, already put together.`,
        media: { image: scene(products), alt: '' }, showcase: shelf(products),
        ctas: [{ label: 'See the baskets', href: '#combos', variant: 'primary' }],
      });
    }
    const budget = section('budget');
    if (budget) deck.push({
      id: 'budget', kind: 'announcement', accent: 'gold', eyebrow: budget.title,
      headline: budget.subtitle || 'Tell us your budget, we’ll fill the basket', highlight: ['budget'],
      body: 'Set an amount and see how far it goes on everyday basics.',
      media: { image: scene(budget.items), alt: '' }, showcase: shelf(budget.items),
      ctas: [{ label: 'Plan my basket', href: '#budget', variant: 'primary' }],
    });
    return deck;
  }, [data, market, marketPath]);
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
  const deck = useDeck(data);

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
      <div className="mx-auto max-w-7xl space-y-10 px-4 pb-10 sm:px-6">
        <div className="-mt-px"><PromoStage slides={deck} /></div>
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
    <div className="mx-auto max-w-7xl space-y-12 px-4 pb-16 sm:px-6">
      <PromoStage slides={deck} />
      <ChristmasShowcase />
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
