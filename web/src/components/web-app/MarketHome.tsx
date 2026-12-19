'use client';

import Link from 'next/link';
import { ArrowLeft, ArrowRight, CalendarClock, ListChecks, RotateCcw, Sprout } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ProductCard } from '@/components/product/ProductCard';
import { useCustomerSession } from '@/lib/customer-session';
import { useGlobalMarket } from '@/lib/global-market';
import { useLists } from '@/lib/lists';
import { siteHref } from '@/lib/market-brand';
import { useMarketPath } from '@/lib/market-base';
import { harvestedWithinDay } from '@/lib/product-card';
import { useStorefrontProducts } from '@/lib/storefront';
import { usePlans } from '@/lib/plans';
import { CADENCE_LABEL } from '@/lib/plans-model';
import { storefrontRequest } from '@/lib/storefront-auth';
import { ProductSkeletons } from '@/components/product/ProductSkeletons';

type LastOrder = { id: string; created_at: string; status: string; order_items: { qty: number; products: { name: string } | null }[] };

function greeting(hour: number) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function MarketHome() {
  const { profile, status } = useCustomerSession();
  const { lists } = useLists();
  const market = useGlobalMarket();
  const marketPath = useMarketPath();
  const [hello, setHello] = useState('Welcome');
  const [lastOrder, setLastOrder] = useState<LastOrder | null>(null);
  const [now, setNow] = useState(0);
  const { products, loading } = useStorefrontProducts(24, market.location, { fresh: true });
  const { plans } = usePlans();
  const nextPlan = plans.filter((plan) => plan.status === 'active').sort((a, b) => a.next_run_on.localeCompare(b.next_run_on))[0];

  useEffect(() => {
    setHello(greeting(new Date().getHours()));
    setNow(Date.now());
  }, []);

  useEffect(() => {
    if (status === 'loading') return;
    let active = true;
    void storefrontRequest<LastOrder[]>('/orders')
      .then((orders) => { if (active) setLastOrder(orders.find((order) => order.status !== 'cancelled') ?? null); })
      .catch(() => {});
    return () => { active = false; };
  }, [status]);

  const activeList = useMemo(
    () => [...lists].filter((list) => list.items.length).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null,
    [lists],
  );
  const picks = products.filter((product) => harvestedWithinDay(product, now)).slice(0, 4);
  const firstName = profile?.full_name?.split(/\s+/)[0];

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-16 pt-6 sm:px-6">
      <a href={siteHref('/')} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-leaf-deep hover:underline">
        <ArrowLeft size={16} aria-hidden /> Back to saplaya.org
      </a>
      <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{hello}{firstName ? `, ${firstName}` : ''}.</h1>
      <p className="mt-1 text-ink-soft">{market.placeName ? `Delivering around ${market.placeName}.` : 'Set your location with the pin to see nearby farms first.'}</p>

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <section className="rounded-3xl border border-line bg-white p-5 shadow-soft">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold"><ListChecks size={19} aria-hidden className="text-leaf" /> Your list</h2>
          {activeList ? (
            <>
              <p className="mt-2 font-bold text-ink">{activeList.name}</p>
              <p className="text-sm text-ink-soft">{activeList.items.filter((item) => !item.checked).length} still to get · {activeList.items.filter((item) => item.checked).length} ticked off</p>
              <ul className="mt-2 space-y-0.5 text-sm text-ink-soft">
                {activeList.items.slice(0, 3).map((item) => <li key={item.id} className={item.checked ? 'line-through' : ''}>{item.name} · {item.qty} {item.unit}</li>)}
              </ul>
            </>
          ) : <p className="mt-2 text-sm text-ink-soft">Nothing written down yet. Jot what you need, or tap the heart on a product.</p>}
          <Link href={marketPath('/list')} className="mt-4 inline-flex min-h-11 items-center gap-1 font-bold text-leaf-deep">Open My List <ArrowRight size={16} aria-hidden /></Link>
        </section>

        <section className="rounded-3xl border border-line bg-white p-5 shadow-soft">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold"><CalendarClock size={19} aria-hidden className="text-leaf" /> Next planned order</h2>
          {nextPlan ? (
            <>
              <p className="mt-2 font-bold text-ink">{nextPlan.name}</p>
              <p className="text-sm text-ink-soft">{new Date(`${nextPlan.next_run_on}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })} · {CADENCE_LABEL[nextPlan.cadence]}</p>
              {nextPlan.last_quote && <p className="text-sm text-ink-soft">Estimated {market.formatPrice(nextPlan.last_quote.total)}</p>}
            </>
          ) : <p className="mt-2 text-sm text-ink-soft">Plan a delivery for later in the week, or set up a weekly order.</p>}
          <Link href={marketPath('/orders?tab=plan')} className="mt-4 inline-flex min-h-11 items-center gap-1 font-bold text-leaf-deep">Plan orders <ArrowRight size={16} aria-hidden /></Link>
        </section>

        <section className="rounded-3xl border border-line bg-white p-5 shadow-soft">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold"><RotateCcw size={19} aria-hidden className="text-leaf" /> Quick reorder</h2>
          {lastOrder ? (
            <>
              <p className="mt-2 text-sm text-ink-soft">Your order from {new Date(lastOrder.created_at).toLocaleDateString()}</p>
              <p className="mt-1 line-clamp-2 text-sm font-semibold text-ink">{lastOrder.order_items.map((item) => item.products?.name ?? 'Product').join(', ')}</p>
            </>
          ) : <p className="mt-2 text-sm text-ink-soft">Your past orders will appear here for one-tap reordering.</p>}
          <Link href={marketPath('/orders?tab=history')} className="mt-4 inline-flex min-h-11 items-center gap-1 font-bold text-leaf-deep">{lastOrder ? 'Reorder' : 'See orders'} <ArrowRight size={16} aria-hidden /></Link>
        </section>
      </div>

      <section className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-display text-2xl font-extrabold"><Sprout size={22} aria-hidden className="text-leaf" /> Fresh picks</h2>
            <p className="text-sm text-ink-soft">Harvested within the last 24 hours.</p>
          </div>
          <Link href={marketPath('/market')} className="inline-flex min-h-11 items-center gap-1 font-bold text-leaf-deep">Browse everything <ArrowRight size={16} aria-hidden /></Link>
        </div>
        {loading && !picks.length ? (
          <ProductSkeletons count={4} label="Loading fresh picks" className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" />
        ) : picks.length ? (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {picks.map((product) => <li key={product.id}><ProductCard product={product} fresh sizes="(max-width: 1023px) 50vw, 25vw" /></li>)}
          </ul>
        ) : <p className="mt-4 rounded-3xl border border-line bg-white p-6 text-ink-soft">Nothing harvested in the last day yet. <Link href={marketPath('/market')} className="font-bold text-leaf-deep underline">See everything in stock</Link>.</p>}
      </section>
    </div>
  );
}
