'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { SmartImage } from '@/components/ui/SmartImage';
import { useGlobalMarket } from '@/lib/global-market';
import { marketHref } from '@/lib/market-brand';
import { useMarketPath } from '@/lib/market-base';
import { useOccasion } from '@/lib/use-occasion';
import { useStorefrontProducts } from '@/lib/storefront';
import type { StorefrontProduct } from '@/lib/storefront-contract';
import styles from './christmas.module.css';

type Where = 'site' | 'market';

/** Links into the Market from the public site (another origin) or from inside the Market app. */
function useShopLink(where: Where) {
  const marketPath = useMarketPath();
  return (params: Record<string, string> = {}) => {
    if (where === 'site') return marketHref('/market', params);
    const query = new URLSearchParams(params).toString();
    return marketPath(`/market${query ? `?${query}` : ''}`);
  };
}

/** One photo per product name, so a card never shows the same fruit twice. */
function distinct(items: StorefrontProduct[], count: number) {
  const seen = new Set<string>();
  return items.filter((item) => item.image_url && !seen.has(item.name) && seen.add(item.name)).slice(0, count);
}

function Ornament({ x, length, color, size, delay }: { x: string; length: number; color: string; size: number; delay: string }) {
  return (
    <span className={styles.ornament} style={{ left: x, animationDelay: delay }} aria-hidden>
      <span className="block w-px bg-[#FFD54F]/70" style={{ height: length, marginLeft: size / 2 }} />
      <svg width={size} height={size + 6} viewBox="0 0 24 30">
        <rect x="9" y="0" width="6" height="5" rx="1" fill="#E0B43A" />
        <circle cx="12" cy="17" r="11" fill={color} />
        <path d="M3 15.5c5 2.6 13 2.6 18 0" stroke="#FFD54F" strokeWidth="1.6" fill="none" opacity="0.9" />
        <ellipse cx="8" cy="12" rx="2.6" ry="3.6" fill="#fff" opacity="0.35" />
      </svg>
    </span>
  );
}

/** The holly sprig used on the greeting card and the card tags. */
function Holly({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 32" className={className} aria-hidden>
      <path d="M22 18C17 10 8 9 2 12c4 1 5 4 4 7 3-2 6-1 8 2 1-3 4-4 8-3z" fill="#2E7D32" />
      <path d="M26 18c5-8 14-9 20-6-4 1-5 4-4 7-3-2-6-1-8 2-1-3-4-4-8-3z" fill="#1B5E20" />
      <circle cx="21" cy="20" r="3.6" fill="#C62828" />
      <circle cx="27" cy="20" r="3.6" fill="#B71C1C" />
      <circle cx="24" cy="15.5" r="3.6" fill="#D32F2F" />
    </svg>
  );
}

function ShopCard({ title, items, href, cta, loading }: { title: string; items: StorefrontProduct[]; href: string; cta: string; loading: boolean }) {
  const market = useGlobalMarket();
  const tiles = distinct(items, 4);
  return (
    <article className="flex h-full flex-col rounded-2xl border border-[#E8DCC4] bg-white p-4 shadow-sm transition hover:shadow-lg">
      <div className="flex items-center gap-2">
        <Holly className="h-5 w-7 shrink-0" />
        <h3 className="font-display text-lg font-extrabold leading-tight text-ink">{title}</h3>
      </div>
      <ul className="mt-3 grid flex-1 grid-cols-2 gap-2.5">
        {(tiles.length ? tiles : Array.from({ length: 4 }, () => null)).map((item, index) => (
          <li key={item?.id ?? index} className="min-w-0">
            {item ? (
              <Link href={`/products/${encodeURIComponent(item.id)}`} className="group block">
                <div className="relative aspect-square overflow-hidden rounded-xl bg-[#FBF6EC]">
                  <SmartImage src={item.image_url ?? undefined} alt="" label={item.name} className="absolute inset-0" frame={item.image_frame} frameMode={item.image_fit === 'fill' ? 'cover' : 'contain'} imgClassName={item.image_fit === 'fill' ? '!object-cover transition duration-300 group-hover:scale-105' : 'object-contain p-2 transition duration-300 group-hover:scale-105'} sizes="140px" />
                </div>
                <p className="mt-1 truncate text-[13px] font-semibold text-ink">{item.name}</p>
                <p className="text-[12px] font-bold text-leaf-deep">{market.formatPrice(item.retail_price)}<span className="font-medium text-ink-mute"> / {item.unit}</span></p>
              </Link>
            ) : (
              <div className={`aspect-square rounded-xl bg-[#FBF6EC] ${loading ? 'animate-pulse' : ''}`} />
            )}
          </li>
        ))}
      </ul>
      <Link href={href} className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-extrabold text-[#0F6B63] hover:text-[#B71C1C] hover:underline">
        {cta} <ArrowRight size={15} aria-hidden />
      </Link>
    </article>
  );
}

/**
 * The Christmas storefront: a festive banner and a row of shopping cards with real products,
 * shown only while the Christmas occasion is on. Placed on the landing page, Market home and
 * Highlights.
 */
export function ChristmasShowcase({ where = 'market', className = '' }: { where?: Where; className?: string }) {
  const occasion = useOccasion();
  if (occasion?.theme !== 'christmas') return null;
  return <Showcase where={where} className={className} message={occasion.message} boxing={occasion.id.startsWith('boxing-day')} />;
}

function Showcase({ where, className, message, boxing }: { where: Where; className: string; message: string; boxing: boolean }) {
  const shop = useShopLink(where);
  const market = useGlobalMarket();
  // Small requests, cached and shared between pages.
  const fruit = useStorefrontProducts(12, market.location, { category: 'Fruit' });
  const vegetables = useStorefrontProducts(12, market.location, { category: 'Vegetables' });
  const grains = useStorefrontProducts(12, market.location, { category: 'Grains' });
  const hero = distinct([...fruit.products, ...vegetables.products], 3);

  return (
    <section aria-labelledby="christmas-heading" className={`space-y-4 ${className}`}>
      <div className={`${styles.banner} relative overflow-hidden rounded-[28px] text-white shadow-[0_24px_60px_-28px_rgba(122,31,31,0.75)]`}>
        <div className={styles.snow} aria-hidden />
        <Ornament x="74%" length={30} color="#C62828" size={30} delay="0s" />
        <Ornament x="81%" length={58} color="#FFD54F" size={24} delay="-1.2s" />
        <Ornament x="88%" length={22} color="#2E7D32" size={28} delay="-0.6s" />
        <Ornament x="95%" length={56} color="#C62828" size={22} delay="-2s" />
        <div className="relative grid items-center gap-6 px-6 py-8 sm:px-10 sm:py-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.22em] text-[#FFE08A] ring-1 ring-white/20">
              {boxing ? 'Boxing Day, 26 December' : 'Season’s greetings from Saplaya'}
            </p>
            <h2 id="christmas-heading" className="mt-3 font-serif text-[2.6rem] font-bold leading-[1.02] sm:text-6xl">
              {boxing ? <>Happy <span className="text-[#FFD54F]">Boxing Day</span></> : <>Wishing you a <span className="text-[#FFD54F]">Merry Christmas</span></>}
            </h2>
            <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-white/90 sm:text-lg">{message}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href={shop()} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[#FFD54F] px-6 font-extrabold text-[#3A1010] shadow-lg transition hover:-translate-y-0.5 hover:bg-[#FFE08A]">
                {boxing ? 'Restock the kitchen' : 'Shop the Christmas table'} <ArrowRight size={18} aria-hidden />
              </a>
              <a href={shop({ mode: 'wholesale' })} className="inline-flex min-h-12 items-center rounded-full bg-white/10 px-6 font-extrabold text-white ring-1 ring-white/40 backdrop-blur transition hover:bg-white/20">
                Feeding a crowd? Buy wholesale
              </a>
            </div>
          </div>
          <ul className="hidden items-end justify-center gap-4 lg:flex" aria-label="Christmas picks">
            {hero.map((item, index) => (
              <li key={item.id} className={index === 1 ? '-mb-2' : 'mb-6'}>
                <Link href={`/products/${encodeURIComponent(item.id)}`} className="group block text-center">
                  <div className={`relative overflow-hidden rounded-full bg-white ring-4 ring-[#FFD54F] shadow-xl ${index === 1 ? 'h-40 w-40' : 'h-32 w-32'}`}>
                    <SmartImage src={item.image_url ?? undefined} alt="" label={item.name} className="absolute inset-0" frame={item.image_frame} frameMode={item.image_fit === 'fill' ? 'cover' : 'contain'} imgClassName={item.image_fit === 'fill' ? '!object-cover transition group-hover:scale-105' : 'object-contain p-3 transition group-hover:scale-105'} sizes="160px" />
                  </div>
                  <p className="mt-2 text-sm font-bold">{item.name}</p>
                  <p className="text-xs font-semibold text-[#FFE08A]">{market.formatPrice(item.retail_price)} / {item.unit}</p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ShopCard title="Fruit for the festive table" items={fruit.products} loading={fruit.loading} href={shop({ category: 'Fruit' })} cta="Shop Christmas fruit" />
        <ShopCard title="Everything for Christmas lunch" items={vegetables.products} loading={vegetables.loading} href={shop({ category: 'Vegetables' })} cta="Shop vegetables" />
        <ShopCard title="Rice and grains for the pilau" items={grains.products} loading={grains.loading} href={shop({ category: 'Grains' })} cta="Shop rice and grains" />
        <article className={`${styles.card} relative flex h-full flex-col justify-between overflow-hidden rounded-2xl p-6 text-center`}>
          <Holly className="mx-auto h-10 w-16" />
          <div>
            <p className="font-serif text-[1.9rem] font-bold leading-tight text-[#8E1B1B]">{boxing ? 'Happy Boxing Day' : 'Merry Christmas'}</p>
            <p className="mt-1 text-[11px] font-bold uppercase tracking-[0.24em] text-[#9A7B2F]">{boxing ? 'and a happy new year ahead' : 'and a happy new year'}</p>
            <p className="mt-4 text-[15px] leading-relaxed text-[#4A3A28]">
              Thank you for letting us bring fresh food to your home this year. From every farmer, vendor, packer and rider at Saplaya: may your Christmas be full of joy, peace and good food.
            </p>
          </div>
          <p className="mt-4 font-serif text-lg italic text-[#1B5E20]">With love, the Saplaya family</p>
        </article>
      </div>
    </section>
  );
}
