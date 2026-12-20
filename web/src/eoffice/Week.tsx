'use client';

import { motion } from 'framer-motion';
import { ArrowRight, ChevronLeft, ChevronRight, Download, TrendingDown, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/format';
import { downloadCsv, qtyText, tzs, useCached, type Hub, type Me } from './api';
import s from './eoffice.module.css';
import { STATUS } from './Quotes';
import { Btn, Card, Chip, Empty, Notice, Rolling, Title, ease } from './ui';

export type WeekData = {
  start: string; end: string; today: string;
  totals: { orders: number; value: number; average: number; delivered: number; cancelled: number; waiting: number; customers: number };
  previous: { orders: number; value: number };
  change: { orders: number | null; value: number | null };
  by_day: { date: string; orders: number; value: number }[];
  best_day: string | null;
  channels: Record<'online' | 'office' | 'store', { orders: number; value: number }>;
  statuses: Record<string, number>;
  top_items: { name: string; unit: string; qty: number; value: number; orders: number }[];
  top_customers: { name: string; orders: number; value: number }[];
  market: { bought_sales: number; market_cost: number; gross_profit: number } | null;
};

const CHANNELS = [
  { key: 'online' as const, label: 'Website and app', color: '#1E88E5' },
  { key: 'office' as const, label: 'Office orders', color: '#2E7D32' },
  { key: 'store' as const, label: 'In store', color: '#FFB300' },
];
const shortDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
const longDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function Trend({ value, className }: { value: number | null; className?: string }) {
  if (value === null) return <span className={cn('text-[13px] font-bold text-[#3D4A42]', className)}>First week on record</span>;
  const up = value >= 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-extrabold', up ? 'bg-[#E3F1E4] text-[#1B5E20]' : 'bg-[#FCE4E2] text-[#9B1C14]', className)}>
      <Icon size={15} aria-hidden /> {up ? '+' : ''}{value}% vs last week
    </span>
  );
}

/** Seven small bars, one per day; the best day is gold. */
export function WeekBars({ data, height = 84 }: { data: WeekData; height?: number }) {
  const top = Math.max(1, ...data.by_day.map((day) => day.value));
  return (
    <div className="flex items-end gap-1.5" style={{ height: height + 22 }} role="img" aria-label={`Order value per day, ${data.start} to ${data.end}`}>
      {data.by_day.map((day, index) => (
        <div key={day.date} className="flex flex-1 flex-col items-center gap-1">
          <div className="flex w-full items-end" style={{ height }}>
            <motion.div
              className="w-full rounded-t-[6px]"
              style={{ background: day.date === data.best_day ? '#FFD54F' : '#2E7D32', opacity: day.value ? 1 : 0.18 }}
              initial={{ height: 0 }}
              animate={{ height: Math.max(4, (day.value / top) * height) }}
              transition={{ duration: 0.7, ease, delay: index * 0.05 }}
              title={`${longDay(day.date)}: ${tzs(day.value)} · ${day.orders} orders`}
            />
          </div>
          <span className={cn('text-[11px] font-bold', day.date === data.today ? 'text-[#13201A]' : 'text-[#3D4A42]')}>{shortDay(day.date)}</span>
        </div>
      ))}
    </div>
  );
}

/** The "This week" card on the Today screen. */
export function WeekCard({ hub, onOpen }: { hub: Hub; onOpen: () => void }) {
  const week = useCached<WeekData>(`/eoffice/week?hub_id=${hub.id}`);
  const data = week.data;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[13px] font-bold uppercase tracking-[0.16em] text-[#1B5E20]">This week</p>
          {data && <p className="text-[13px] text-[#3D4A42]">{longDay(data.start)} to {longDay(data.end)}</p>}
        </div>
        {data && <Trend value={data.change.value} />}
      </div>
      {!data && week.loading && <div className="mt-3 h-[150px] animate-pulse rounded-[14px] bg-[#EFEBDD]" />}
      {week.error && !data && <p className="mt-3 text-[14px] text-[#3D4A42]">The week will show here when the office is reachable.</p>}
      {data && (
        <div className="mt-2 grid gap-4 sm:grid-cols-[auto_1fr] sm:items-end">
          <div>
            <Rolling value={data.totals.value} format={(v) => tzs(v)} className={cn(s.serif, 'text-[34px] font-bold leading-none')} />
            <p className="mt-1 text-[14px] text-[#3D4A42]">{data.totals.orders} orders · {data.totals.delivered} delivered</p>
            <div className="mt-2 flex gap-1.5">
              {CHANNELS.map((channel) => (
                <span key={channel.key} className="inline-flex items-center gap-1 text-[12px] font-bold text-[#3D4A42]" title={channel.label}>
                  <span className="h-2 w-2 rounded-full" style={{ background: channel.color }} />{data.channels[channel.key].orders}
                </span>
              ))}
            </div>
          </div>
          <WeekBars data={data} height={64} />
        </div>
      )}
      <button type="button" onClick={onOpen} className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-extrabold text-[#1B5E20]">
        Weekly summary <ArrowRight size={17} aria-hidden />
      </button>
    </Card>
  );
}

/** The full weekly summary page. */
export function Week({ me, hub }: { me: Me; hub: Hub }) {
  const [end, setEnd] = useState(me.today);
  const week = useCached<WeekData>(`/eoffice/week?hub_id=${hub.id}&end=${end}`);
  const data = week.data;
  const topItem = Math.max(1, ...(data?.top_items ?? []).map((item) => item.value));
  const channelTop = data ? Math.max(1, ...CHANNELS.map((channel) => data.channels[channel.key].value)) : 1;

  return (
    <div className="space-y-5">
      <Title kicker={`${hub.name} · Weekly summary`} aside={data && (
        <Btn tone="ghost" className="!min-h-[44px] text-[14px]" onClick={() => downloadCsv(`saplaya-week-${hub.code}-${data.start}.csv`, [
          ['Day', 'Orders', 'Value (TZS)'], ...data.by_day.map((day) => [day.date, day.orders, day.value]),
          [], ['Channel', 'Orders', 'Value (TZS)'], ...CHANNELS.map((channel) => [channel.label, data.channels[channel.key].orders, data.channels[channel.key].value]),
          [], ['Item', 'Quantity', 'Unit', 'Orders', 'Value (TZS)'], ...data.top_items.map((item) => [item.name, item.qty, item.unit, item.orders, item.value]),
        ])}><Download size={16} /> Export</Btn>
      )}>The week</Title>

      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label="Previous week" onClick={() => setEnd(shift(end, -7))} className="grid h-11 w-11 place-items-center rounded-full border border-[#13201A]/15 bg-white"><ChevronLeft size={20} /></button>
        <p className="text-center text-[16px] font-extrabold">{data ? `${longDay(data.start)} to ${longDay(data.end)}` : '…'}</p>
        <button type="button" aria-label="Next week" disabled={end >= me.today} onClick={() => setEnd(shift(end, 7) > me.today ? me.today : shift(end, 7))} className="grid h-11 w-11 place-items-center rounded-full border border-[#13201A]/15 bg-white disabled:opacity-30"><ChevronRight size={20} /></button>
      </div>

      {week.error && !data && <Notice tone="red">{week.error}</Notice>}
      {week.stale && <Notice tone="sun">Offline: this is the copy saved on this device.</Notice>}
      {!data && week.loading && <div className="h-64 animate-pulse rounded-[18px] bg-[#EFEBDD]" />}

      {data && (
        <motion.div key={data.start} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease }} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="sm:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[12px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Orders value</p>
                  <Rolling value={data.totals.value} format={(v) => tzs(v)} className={cn(s.serif, 'text-[40px] font-bold leading-none')} />
                  <p className="mt-1 text-[14px] text-[#3D4A42]">Last week {tzs(data.previous.value)} · {data.previous.orders} orders</p>
                </div>
                <Trend value={data.change.value} />
              </div>
              <div className="mt-4"><WeekBars data={data} /></div>
              {data.best_day && <p className="mt-2 text-[13px] text-[#3D4A42]">Best day: <b className="text-[#13201A]">{new Date(`${data.best_day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}</b></p>}
            </Card>
            <Card className="grid grid-cols-2 content-start gap-4 sm:grid-cols-1">
              <Mini label="Orders" value={String(data.totals.orders)} note={data.change.orders === null ? undefined : `${data.change.orders >= 0 ? '+' : ''}${data.change.orders}%`} />
              <Mini label="Average order" value={tzs(data.totals.average)} />
              <Mini label="Customers" value={String(data.totals.customers)} />
              <Mini label="Delivered" value={`${data.totals.delivered} of ${data.totals.orders + data.totals.cancelled}`} />
            </Card>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <p className="mb-3 text-[12px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Where orders came from</p>
              {CHANNELS.map((channel, index) => (
                <div key={channel.key} className="mb-3 last:mb-0">
                  <div className="flex items-baseline justify-between text-[14px]"><span className="font-bold">{channel.label} <span className="font-semibold text-[#3D4A42]">· {data.channels[channel.key].orders}</span></span><b>{tzs(data.channels[channel.key].value)}</b></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#EFEBDD]"><motion.div className="h-full rounded-full" style={{ background: channel.color }} initial={{ width: 0 }} animate={{ width: `${(data.channels[channel.key].value / channelTop) * 100}%` }} transition={{ duration: 0.8, ease, delay: index * 0.08 }} /></div>
                </div>
              ))}
              <div className="mt-4 flex flex-wrap gap-1.5">
                {Object.entries(data.statuses).sort((a, b) => b[1] - a[1]).map(([status, count]) => <Chip key={status} tone={STATUS[status]?.tone}>{STATUS[status]?.label ?? status} {count}</Chip>)}
              </div>
            </Card>
            <Card>
              <p className="mb-3 text-[12px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Most ordered</p>
              {data.top_items.length ? (
                <ol className="space-y-2.5">
                  {data.top_items.map((item, index) => (
                    <li key={`${item.name}-${item.unit}`}>
                      <div className="flex items-baseline justify-between gap-2 text-[14px]"><span className="min-w-0 truncate font-bold">{index + 1}. {item.name} <span className="font-semibold text-[#3D4A42]">· {qtyText(item.qty)} {item.unit}</span></span><b className="shrink-0">{tzs(item.value)}</b></div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#EFEBDD]"><motion.div className="h-full rounded-full bg-[#2E7D32]" initial={{ width: 0 }} animate={{ width: `${(item.value / topItem) * 100}%` }} transition={{ duration: 0.7, ease, delay: index * 0.05 }} /></div>
                    </li>
                  ))}
                </ol>
              ) : <Empty title="No items yet" />}
            </Card>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            {data.top_customers.length > 0 && (
              <Card>
                <p className="mb-2 text-[12px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Top customers</p>
                <ul className="divide-y divide-[#13201A]/8">
                  {data.top_customers.map((customer) => (
                    <li key={customer.name + customer.value} className="flex items-center justify-between gap-2 py-2 text-[15px]"><span className="min-w-0 truncate font-bold">{customer.name}</span><span className="shrink-0 text-[#3D4A42]">{customer.orders} · <b className="text-[#13201A]">{tzs(customer.value)}</b></span></li>
                  ))}
                </ul>
              </Card>
            )}
            {data.market && (
              <Card>
                <p className="mb-2 text-[12px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Market runs</p>
                <div className="grid grid-cols-3 gap-3">
                  <Mini label="Bought for" value={tzs(data.market.bought_sales)} />
                  <Mini label="Paid" value={tzs(data.market.market_cost)} />
                  <Mini label="Gross profit" value={tzs(data.market.gross_profit)} tone={data.market.gross_profit < 0 ? 'red' : 'green'} />
                </div>
              </Card>
            )}
          </div>
          {data.totals.waiting > 0 && <p className="text-[14px] text-[#3D4A42]">{data.totals.waiting} quotation{data.totals.waiting === 1 ? '' : 's'} still waiting for the customer this week.</p>}
        </motion.div>
      )}
    </div>
  );
}

function Mini({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'green' | 'red' }) {
  return (
    <div>
      <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#3D4A42]">{label}</p>
      <p className={cn(s.serif, 'text-[22px] font-bold leading-tight', tone === 'green' && 'text-[#1B5E20]', tone === 'red' && 'text-[#B3261E]')}>{value}{note && <span className="ml-1.5 font-sans text-[13px] font-extrabold text-[#3D4A42]">{note}</span>}</p>
    </div>
  );
}
