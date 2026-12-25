'use client';

import { AlertTriangle, PackageCheck, ShoppingBag, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { StatusPill } from '@/components/ui/Bits';
import { timeAgo } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { fetchAdmin } from '@/lib/supabase';
import type { OrderStatus } from '@/lib/types';

export type SellerSummary = {
  id: string;
  name: string;
  channel: 'farm' | 'market';
  market_name: string | null;
  stall_number: string | null;
  status: 'active' | 'pending' | 'suspended';
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  region_name: string | null;
  district_name: string | null;
  joined_at: string;
  team_members: number;
  listings_total: number;
  listings_live: number;
  listings_low: number;
  stock_value: number;
  orders_today: number;
  orders_7d: number;
  orders_30d: number;
  sales_today: number;
  sales_7d: number;
  sales_30d: number;
  open_orders: number;
  cancelled_30d: number;
  last_order_at: string | null;
  last_listing_change: string | null;
  last_order_update: string | null;
};

export type SellerActivity = {
  summary: SellerSummary;
  orders: { id: string; order_id: string; reference: string; status: string; updated_at: string | null; placed_at: string | null }[];
  listings: { id: string; name: string; unit: string; retail_price: number; stock: number; active: boolean; low: boolean; changed_at: string | null }[];
  top_products: { id: string; name: string; unit: string | null; qty: number; value: number }[];
};

const ORDER_STATUSES = new Set(['pending', 'packing', 'en_route', 'delivered', 'cancelled']);

/** The latest moment a seller did something on Saplaya: listed, updated stock, or handled an order. */
export function lastActive(summary: SellerSummary): number | null {
  const times = [summary.last_listing_change, summary.last_order_update, summary.last_order_at]
    .map((value) => (value ? Date.parse(value) : NaN))
    .filter((value) => Number.isFinite(value));
  return times.length ? Math.max(...times) : null;
}

export function stallLine(summary: Pick<SellerSummary, 'market_name' | 'stall_number'>) {
  return [summary.market_name, summary.stall_number ? `Stall ${summary.stall_number}` : null].filter(Boolean).join(', ');
}

function Figure({ label, value, hint, icon }: { label: string; value: string; hint?: string; icon: React.ReactNode }) {
  return (
    <div className="min-w-0 p-4 sm:p-5">
      <p className="flex items-center gap-1.5 text-[15px] font-semibold text-ink-mute">{icon}{label}</p>
      <p className="mt-1 break-words font-display text-2xl font-extrabold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-sm text-ink-mute">{hint}</p>}
    </div>
  );
}

/** Sales, orders, stock and recent activity for one seller. */
export function SellerActivityView({ data }: { data: SellerActivity }) {
  const { formatPrice } = useGlobalMarket();
  const s = data.summary;
  const active = lastActive(s);
  return (
    <div className="space-y-5">
      <section className="glass-surface grid grid-cols-2 divide-line rounded-[1.75rem] lg:grid-cols-4 lg:divide-x">
        <Figure icon={<TrendingUp size={16} aria-hidden />} label="Sales today" value={formatPrice(s.sales_today)} hint={`${formatPrice(s.sales_7d)} this week, ${formatPrice(s.sales_30d)} in 30 days`} />
        <Figure icon={<ShoppingBag size={16} aria-hidden />} label="Orders" value={String(s.orders_today)} hint={`today; ${s.orders_7d} this week, ${s.orders_30d} in 30 days`} />
        <Figure icon={<PackageCheck size={16} aria-hidden />} label="Open orders" value={String(s.open_orders)} hint={s.cancelled_30d ? `${s.cancelled_30d} cancelled in 30 days` : 'none cancelled in 30 days'} />
        <Figure icon={<AlertTriangle size={16} aria-hidden />} label="Live listings" value={`${s.listings_live} of ${s.listings_total}`} hint={`${s.listings_low} running low; stock worth ${formatPrice(s.stock_value)}`} />
      </section>
      <p className="text-sm text-ink-mute">{active ? `Last active ${timeAgo(active)}` : 'No activity yet'}{s.team_members ? ` · ${s.team_members} ${s.team_members === 1 ? 'person' : 'people'} on this account` : ''}</p>

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="glass-surface rounded-[1.5rem] p-4 sm:p-5">
          <h3 className="font-display text-lg font-extrabold">Recent orders</h3>
          {data.orders.length === 0 ? <p className="mt-2 text-ink-mute">No orders yet.</p> : (
            <ul className="mt-3 divide-y divide-line">
              {data.orders.map((order) => (
                <li key={order.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block font-bold">#{order.reference}</span>
                    <span className="text-sm text-ink-mute">{order.updated_at ? `Updated ${timeAgo(Date.parse(order.updated_at))}` : order.placed_at ? `Placed ${timeAgo(Date.parse(order.placed_at))}` : ''}</span>
                  </span>
                  {ORDER_STATUSES.has(order.status) ? <StatusPill status={order.status as OrderStatus} /> : <span className="text-sm font-bold">{order.status}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="glass-surface rounded-[1.5rem] p-4 sm:p-5">
          <h3 className="font-display text-lg font-extrabold">Best sellers, 30 days</h3>
          {data.top_products.length === 0 ? <p className="mt-2 text-ink-mute">No sales in the last 30 days.</p> : (
            <ol className="mt-3 divide-y divide-line">
              {data.top_products.map((product, index) => (
                <li key={product.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0 truncate font-bold"><span className="mr-2 text-ink-mute">{index + 1}</span>{product.name}</span>
                  <span className="shrink-0 text-right text-sm"><b className="tabular-nums">{formatPrice(product.value)}</b><br /><span className="text-ink-mute">{product.qty} {product.unit ?? ''}</span></span>
                </li>
              ))}
            </ol>
          )}
        </section>
        <section className="glass-surface rounded-[1.5rem] p-4 sm:p-5">
          <h3 className="font-display text-lg font-extrabold">Listing changes</h3>
          {data.listings.length === 0 ? <p className="mt-2 text-ink-mute">Nothing listed yet.</p> : (
            <ul className="mt-3 divide-y divide-line">
              {data.listings.map((listing) => (
                <li key={listing.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{listing.name}</span>
                    <span className="text-sm text-ink-mute">{formatPrice(listing.retail_price)} per {listing.unit} · {listing.stock} in stock{listing.changed_at ? ` · ${timeAgo(Date.parse(listing.changed_at))}` : ''}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold ${!listing.active ? 'bg-line text-ink-soft' : listing.low ? 'bg-sun-soft text-[#8A5A00]' : 'bg-leaf-soft text-leaf-deep'}`}>
                    {!listing.active ? 'Hidden' : listing.low ? 'Low' : 'Live'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/** A seller's own figures at the top of their portal home. Shows nothing for Saplaya staff. */
export function SellerPulse() {
  const [data, setData] = useState<SellerActivity | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    fetchAdmin<SellerActivity>('/admin/seller/summary')
      .then((result) => { if (live) setData(result); })
      .catch(() => { if (live) setError('Your sales figures could not load. Refresh to try again.'); });
    return () => { live = false; };
  }, []);
  if (error) return <p role="status" className="rounded-2xl bg-sun-soft p-3 font-semibold text-[#8A5A00]">{error}</p>;
  if (!data) return <div className="glass-surface h-28 animate-pulse rounded-[1.75rem]" aria-label="Loading your figures" />;
  const where = data.summary.channel === 'market' ? stallLine(data.summary) : '';
  return (
    <section aria-label="Your stall at a glance" className="space-y-3">
      <h2 className="font-display text-xl font-extrabold">{data.summary.channel === 'market' ? 'Your stall' : 'Your farm'} at a glance{where ? <span className="ml-2 text-base font-bold text-ink-mute">{where}</span> : null}</h2>
      <SellerActivityView data={data} />
    </section>
  );
}
