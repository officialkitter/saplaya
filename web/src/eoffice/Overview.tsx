'use client';

import { motion } from 'framer-motion';
import { ArrowRight, ClipboardList, Inbox, PackageCheck, RefreshCw, ShoppingBasket, Truck, Globe } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/format';
import { tzs, useCached, type Hub, type Me } from './api';
import s from './eoffice.module.css';
import { STATUS } from './Quotes';
import { Card, Chip, Empty, Notice, Rolling, Title, ease, listItem } from './ui';

type Overview = {
  today: string;
  kpis: {
    new_today: number; value_today: number; awaiting_customer: number; ready_for_market: number; at_market: number;
    to_deliver: number; due_today: number; delivered_today: number; conversion_30d: number | null; platform_open?: number;
  };
  trend: { date: string; value: number }[];
  runs: { id: string; batch_date: string; run: string; status: string }[];
  due: { id: string; code: string; status: string; customer_name: string; subtotal: number; delivery_fee: number; delivery_window: string }[];
  activity: { id: number; at: string; actor_name: string; action: string; entity: string; detail: Record<string, unknown> }[];
};

export const ACTION_TEXT: Record<string, string> = {
  'intake.read': 'read an order', 'quote.create': 'saved a quotation', 'quote.create_accepted': 'saved an agreed order',
  'quote.accepted': 'marked an order agreed', 'quote.cancelled': 'cancelled an order', 'quote.packed': 'packed an order',
  'quote.dispatched': 'sent an order out', 'quote.delivered': 'delivered an order', 'quote.message': 'wrote to a customer',
  'batch.create': 'started a market run', 'batch.prices': 'logged market prices', 'item.approve': 'approved a price below the floor',
  'item.procured': 'marked items bought', 'batch.split': 'split a run into packing slips', 'hub.update': 'changed mall settings',
  'mall.update': 'changed mall settings', 'mall.create': 'opened a new mall', 'settings.primary_mall': 'changed their primary mall',
};

const time = (at: string) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' });

function Spark({ points }: { points: { date: string; value: number }[] }) {
  const max = Math.max(1, ...points.map((point) => point.value));
  return (
    <div className="flex h-20 items-end gap-1.5" role="img" aria-label={`Order value over the last 7 days: ${points.map((point) => `${point.date} ${tzs(point.value)}`).join(', ')}`}>
      {points.map((point, index) => (
        <div key={point.date} className="flex flex-1 flex-col items-center gap-1">
          <motion.div
            className={cn('w-full rounded-t-[6px]', index === points.length - 1 ? 'bg-[#2E7D32]' : 'bg-[#2E7D32]/30')}
            initial={{ height: 0 }}
            animate={{ height: `${Math.max(4, (point.value / max) * 64)}px` }}
            transition={{ duration: 0.7, ease, delay: index * 0.05 }}
          />
          <span className="text-[10px] font-bold text-[#3D4A42]">{new Date(`${point.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'narrow', timeZone: 'UTC' })}</span>
        </div>
      ))}
    </div>
  );
}

export function Overview({ me, hub, go }: { me: Me; hub: Hub; go: (tab: 'intake' | 'quotes' | 'market' | 'dispatch') => void }) {
  const [refresh, setRefresh] = useState(0);
  const view = useCached<Overview>(`/eoffice/overview?hub_id=${hub.id}`, refresh);
  const data = view.data;
  const can = (perm: Me['perms'][number]) => me.perms.includes(perm);
  const hour = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Africa/Dar_es_Salaam' }));
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const tiles = data ? [
    { label: 'Waiting for the customer', value: data.kpis.awaiting_customer, icon: ClipboardList, tab: 'quotes' as const, show: true },
    { label: 'Website and app orders open', value: data.kpis.platform_open ?? 0, icon: Globe, tab: 'quotes' as const, show: true },
    { label: 'Ready for the market', value: data.kpis.ready_for_market, icon: ShoppingBasket, tab: 'market' as const, show: can('eoffice.procure') },
    { label: 'At the market', value: data.kpis.at_market, icon: ShoppingBasket, tab: 'market' as const, show: can('eoffice.procure') },
    { label: 'To pack and deliver', value: data.kpis.to_deliver, icon: Truck, tab: 'dispatch' as const, show: can('eoffice.dispatch') || can('eoffice.procure') },
  ].filter((tile) => tile.show) : [];

  return (
    <div>
      <Title kicker={`${hub.name} · ${data?.today ?? me.today}`} aside={
        <button type="button" onClick={() => setRefresh((value) => value + 1)} aria-label="Refresh" className="grid h-11 w-11 place-items-center rounded-full border border-[#13201A]/15 bg-white">
          <RefreshCw size={17} className={view.loading ? 'animate-spin' : ''} />
        </button>
      }>{greeting}, {me.name.split(' ')[0]}</Title>

      {view.stale && <div className="mb-3"><Notice tone="sun">Offline: these figures were saved on this device.</Notice></div>}
      {view.error && <div className="mb-3"><Notice tone="red">{view.error}</Notice></div>}

      {data && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="sm:col-span-2">
              <p className="text-[13px] font-bold uppercase tracking-[0.16em] text-[#1B5E20]">Orders taken today</p>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-4">
                <Rolling value={data.kpis.value_today} format={(v) => tzs(v)} className={cn(s.serif, 'text-[40px] font-bold leading-none')} />
                <span className="text-[15px] font-semibold text-[#3D4A42]">{data.kpis.new_today} order{data.kpis.new_today === 1 ? '' : 's'}</span>
              </div>
              <div className="mt-3"><Spark points={data.trend} /></div>
            </Card>
            <Card>
              <p className="text-[13px] font-bold uppercase tracking-[0.16em] text-[#1B5E20]">Deliveries today</p>
              <p className={cn(s.serif, 'mt-1 text-[40px] font-bold leading-none')}>{data.kpis.delivered_today}<span className="text-[22px] text-[#3D4A42]"> / {data.kpis.due_today}</span></p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#13201A]/10">
                <motion.div className="h-full bg-[#2E7D32]" initial={{ width: 0 }} animate={{ width: `${data.kpis.due_today ? (data.kpis.delivered_today / data.kpis.due_today) * 100 : 0}%` }} transition={{ duration: 0.8, ease }} />
              </div>
              {data.kpis.conversion_30d !== null && <p className="mt-3 text-[14px] text-[#3D4A42]"><b className="text-[#13201A]">{data.kpis.conversion_30d}%</b> of quotations agreed in the last 30 days</p>}
            </Card>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]">
            {tiles.map((tile, index) => {
              const Icon = tile.icon;
              return (
                <motion.button key={tile.label} type="button" custom={index} variants={listItem} initial="hidden" animate="show" onClick={() => go(tile.tab)}
                  className={cn(s.card, 'group flex min-h-[112px] flex-col justify-between p-4 text-left transition hover:border-[#2E7D32]/50')}>
                  <span className="flex items-center justify-between text-[#1B5E20]"><Icon size={20} /><ArrowRight size={16} className="opacity-0 transition group-hover:opacity-100" /></span>
                  <span>
                    <span className={cn(s.serif, 'block text-[34px] font-bold leading-none')}>{tile.value}</span>
                    <span className="text-[13px] font-bold text-[#3D4A42]">{tile.label}</span>
                  </span>
                </motion.button>
              );
            })}
          </div>

          {can('eoffice.intake') && (
            <button type="button" onClick={() => go('intake')} className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-[14px] bg-[#13201A] font-bold text-[#FFD54F] transition active:scale-[0.99]">
              <Inbox size={19} /> Take a new order
            </button>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h2 className={cn(s.serif, 'mb-2 text-[24px] font-bold')}>Due today</h2>
              {data.due.length ? (
                <ul className="divide-y divide-[#13201A]/10">
                  {data.due.map((row) => (
                    <li key={row.id} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block truncate font-bold">{row.customer_name}</span>
                        <span className="text-[13px] text-[#3D4A42]">{row.code} · {row.delivery_window}</span>
                      </span>
                      <Chip tone={STATUS[row.status]?.tone}>{STATUS[row.status]?.label ?? row.status}</Chip>
                    </li>
                  ))}
                </ul>
              ) : <Empty title="Nothing due today" />}
              {data.runs.length > 0 && (
                <p className="mt-3 flex flex-wrap gap-2 text-[13px] font-bold text-[#3D4A42]">
                  <PackageCheck size={16} className="text-[#1B5E20]" />
                  {data.runs.map((run) => <span key={run.id}>{run.batch_date} {run.run}: {run.status}</span>)}
                </p>
              )}
            </Card>
            <Card>
              <h2 className={cn(s.serif, 'mb-2 text-[24px] font-bold')}>{can('eoffice.ledger') || can('eoffice.manage') ? 'Recent activity' : 'Your recent activity'}</h2>
              {data.activity.length ? (
                <ol className="space-y-2.5">
                  {data.activity.map((entry) => (
                    <li key={entry.id} className="flex gap-3 text-[14px]">
                      <span className="w-12 shrink-0 font-bold tabular-nums text-[#3D4A42]">{time(entry.at)}</span>
                      <span><b>{entry.actor_name}</b> {ACTION_TEXT[entry.action] ?? entry.action.replace(/[._]/g, ' ')}{typeof entry.detail?.code === 'string' ? ` (${entry.detail.code})` : ''}</span>
                    </li>
                  ))}
                </ol>
              ) : <Empty title="No activity yet" />}
            </Card>
          </div>
        </div>
      )}
      {!data && view.loading && <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((key) => <div key={key} className={cn(s.card, 'h-36 animate-pulse')} />)}</div>}
    </div>
  );
}
