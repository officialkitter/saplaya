'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Check, CircleAlert, Clock, Scissors, ShieldCheck, ShoppingBasket } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cn } from '@/lib/format';
import { api, qtyText, send, tzs, useCached, type Hub, type Me } from './api';
import s from './eoffice.module.css';
import { Btn, Card, Chip, Empty, Field, inputClass, listItem, Notice, Rolling, Seg, Sheet, Title, ease } from './ui';

type RunnerItem = { item_key: string; name: string; unit: string; grade: string | null; category: string; market_zone: string; total_qty: number; selling_value: number; customers: number; baseline_buy_price: number | null };
type Runner = { items: RunnerItem[]; late_quote_ids: string[]; batch: { id: string; status: string } | null; hub: { cutoff: string } };
type MatrixRow = { unit_sell: number; buy_price: number | null; price_source: string; cost: number | null; profit: number | null; margin_pct: number | null; status: 'unpriced' | 'ok' | 'thin' | 'below_floor' | 'loss'; needs_approval: boolean };
type BatchItem = {
  id: string; item_key: string; name: string; unit: string; category: string; market_zone: string; total_qty: number; selling_value: number;
  baseline_buy_price: number | null; actual_buy_price: number | null; needs_approval: boolean; approved_by: string | null; procured: boolean; matrix: MatrixRow | null;
};
type Totals = { sales: number; cost: number; gross_profit: number; margin_pct: number | null; priced_items: number; unpriced_items: number; needs_approval: number; delivery_fees: number; total_with_delivery: number };
type BatchView = { batch: { id: string; status: string; batch_date: string; run: string }; floor_pct: number; quotes: number; totals: Totals; items: BatchItem[] };

const MARGIN_LOOK: Record<MatrixRow['status'], { bar: string; label: string; chip: 'green' | 'sun' | 'red' | 'plain' }> = {
  ok: { bar: '#2E7D32', label: 'Good margin', chip: 'green' },
  thin: { bar: '#FFB300', label: 'Thin margin', chip: 'sun' },
  below_floor: { bar: '#C62828', label: 'Below the floor', chip: 'red' },
  loss: { bar: '#8E1B1B', label: 'Loss', chip: 'red' },
  unpriced: { bar: '#B8B2A0', label: 'No price yet', chip: 'plain' },
};

function group<T extends { market_zone: string; category: string }>(items: T[]) {
  const zones = new Map<string, Map<string, T[]>>();
  for (const item of items) {
    const zone = zones.get(item.market_zone) ?? new Map<string, T[]>();
    zone.set(item.category, [...(zone.get(item.category) ?? []), item]);
    zones.set(item.market_zone, zone);
  }
  return [...zones.entries()];
}

export function Market({ me, hub, onOpenDispatch }: { me: Me; hub: Hub; onOpenDispatch: (batchId: string) => void }) {
  const [date, setDate] = useState(me.today);
  const [run, setRun] = useState<'morning' | 'evening'>('morning');
  const [refresh, setRefresh] = useState(0);
  const runner = useCached<Runner>(`/eoffice/runner?hub_id=${hub.id}&date=${date}&run=${run}`, refresh);
  const batchId = runner.data?.batch?.id ?? null;
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  const start = async () => {
    setStarting(true);
    setError('');
    try {
      await api('/eoffice/batches', { method: 'POST', body: { hub_id: hub.id, date, run } });
      setRefresh((value) => value + 1);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setStarting(false);
    }
  };

  return (
    <div>
      <Title kicker={`${hub.name} · Market run`}>Buying list</Title>
      <div className="grid grid-cols-[1fr_1.2fr] gap-2">
        <input type="date" aria-label="Market day" className={inputClass()} value={date} onChange={(event) => setDate(event.target.value)} />
        <Seg label="Run" value={run} onChange={setRun} options={[{ value: 'morning', label: 'Morning' }, { value: 'evening', label: 'Evening' }]} />
      </div>
      <div className="mt-4 space-y-3">
        {runner.stale && <Notice tone="sun">Offline: showing the list saved on this phone.</Notice>}
        {runner.error && <Notice tone="red">{runner.error}</Notice>}
        {error && <Notice tone="red">{error}</Notice>}
        {batchId
          ? <BatchBoard key={`${batchId}-${refresh}`} batchId={batchId} me={me} onOpenDispatch={onOpenDispatch} onChanged={() => setRefresh((value) => value + 1)} />
          : runner.data && (
            <>
              {run === 'morning' && runner.data.late_quote_ids.length > 0 && (
                <Notice tone="sun"><Clock size={16} className="mr-1 inline" /> {runner.data.late_quote_ids.length} order{runner.data.late_quote_ids.length === 1 ? '' : 's'} came after the {runner.data.hub.cutoff} cutoff. Move {runner.data.late_quote_ids.length === 1 ? 'it' : 'them'} to the evening run or the next day.</Notice>
              )}
              {!runner.data.items.length ? (
                <Empty title="Nothing to buy yet">Accepted orders for this day and run appear here, grouped by market zone.</Empty>
              ) : (
                <>
                  <RunnerPreview items={runner.data.items} />
                  {me.perms.includes('eoffice.procure') && (
                    <div className="sticky bottom-4 z-20">
                      <Btn className="w-full shadow-lg" busy={starting} onClick={start}><ShoppingBasket size={19} /> Start the market run</Btn>
                    </div>
                  )}
                </>
              )}
            </>
          )}
      </div>
    </div>
  );
}

function RunnerPreview({ items }: { items: RunnerItem[] }) {
  const sales = items.reduce((sum, item) => sum + item.selling_value, 0);
  let index = 0;
  return (
    <div className="space-y-4">
      <Card className="flex items-baseline justify-between">
        <span className="font-bold text-[#3D4A42]">{items.length} items to buy</span>
        <span className={cn(s.serif, 'text-[26px] font-bold')}>{tzs(sales)} <span className="text-[15px] font-semibold text-[#3D4A42]">to sell</span></span>
      </Card>
      {group(items).map(([zone, categories]) => (
        <section key={zone}>
          <h2 className={cn(s.serif, 'mb-2 text-[26px] font-bold')}>{zone}</h2>
          {[...categories.entries()].map(([category, rows]) => (
            <div key={category} className="mb-3">
              <p className="mb-1.5 text-[12px] font-extrabold uppercase tracking-[0.18em] text-[#1B5E20]">{category}</p>
              <div className="space-y-2">
                {rows.map((item) => (
                  <motion.div key={item.item_key} custom={index++} variants={listItem} initial="hidden" animate="show" className={cn(s.card, 'flex items-center justify-between gap-3 p-3.5')}>
                    <div className="min-w-0">
                      <p className="truncate text-[18px] font-extrabold">{item.name}{item.grade ? <span className="font-semibold text-[#3D4A42]"> · {item.grade}</span> : null}</p>
                      <p className="text-[14px] text-[#3D4A42]">{item.customers} customer{item.customers === 1 ? '' : 's'}{item.baseline_buy_price !== null ? ` · last paid ${tzs(item.baseline_buy_price)}` : ''}</p>
                    </div>
                    <p className={cn(s.serif, 'shrink-0 text-[26px] font-bold')}>{qtyText(item.total_qty)} <span className="text-[16px]">{item.unit}</span></p>
                  </motion.div>
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function BatchBoard({ batchId, me, onOpenDispatch, onChanged }: { batchId: string; me: Me; onOpenDispatch: (batchId: string) => void; onChanged: () => void }) {
  const [refresh, setRefresh] = useState(0);
  const view = useCached<BatchView>(`/eoffice/batches/${batchId}`, refresh);
  const [local, setLocal] = useState<Record<string, { price?: number; procured?: boolean; waiting?: boolean }>>({});
  const [approving, setApproving] = useState<BatchItem | null>(null);
  const [splitting, setSplitting] = useState(false);
  const [error, setError] = useState('');
  const data = view.data;
  const canBuy = me.perms.includes('eoffice.procure');

  const items = useMemo(() => (data?.items ?? []).map((item) => {
    const mine = local[item.id];
    if (!mine) return item;
    const price = mine.price ?? item.actual_buy_price;
    const cost = price === null ? null : Math.round(price * item.total_qty);
    const margin = cost === null || item.selling_value <= 0 ? null : Math.round(((item.selling_value - cost) / item.selling_value) * 1000) / 10;
    const floor = data?.floor_pct ?? 15;
    const status: MatrixRow['status'] = margin === null ? 'unpriced' : margin < 0 ? 'loss' : margin < floor ? 'below_floor' : margin < floor + 5 ? 'thin' : 'ok';
    const changed = mine.price !== undefined && mine.price !== item.actual_buy_price;
    return {
      ...item, actual_buy_price: price, procured: mine.procured ?? item.procured,
      needs_approval: changed ? status === 'below_floor' || status === 'loss' : item.needs_approval,
      matrix: { unit_sell: item.matrix?.unit_sell ?? 0, buy_price: price, price_source: 'actual', cost, profit: cost === null ? null : item.selling_value - cost, margin_pct: margin, status, needs_approval: false },
    };
  }), [data, local]);

  if (view.error) return <Notice tone="red">{view.error}</Notice>;
  if (!data) return <p className="py-8 text-center font-semibold text-[#3D4A42]">Opening the market run…</p>;

  const allBought = items.length > 0 && items.every((item) => item.procured);
  const bought = items.filter((item) => item.procured).length;

  // One tap: the price is already filled in (what was paid, last paid, or the
  // suggestion), the buyer changes it only when the market price differs.
  const buy = async (item: BatchItem, price: number) => {
    setLocal((current) => ({ ...current, [item.id]: { price, procured: true } }));
    try {
      const result = await send(`${item.name} bought at ${price}`, `/eoffice/batches/${batchId}/items/${item.id}/buy`, 'POST', { price, offline_id: `${item.id}:${price}:${Date.now()}` });
      if (result.sent) { setLocal((current) => { const next = { ...current }; delete next[item.id]; return next; }); setRefresh((value) => value + 1); }
      else setLocal((current) => ({ ...current, [item.id]: { ...current[item.id], waiting: true } }));
    } catch (caught) {
      setLocal((current) => { const next = { ...current }; delete next[item.id]; return next; });
      setError((caught as Error).message);
    }
  };

  const undo = async (item: BatchItem) => {
    setLocal((current) => ({ ...current, [item.id]: { ...current[item.id], procured: false } }));
    try {
      const result = await send(`${item.name} not bought`, `/eoffice/batches/${batchId}/items/${item.id}/procured`, 'POST', { procured: false });
      if (!result.sent) setLocal((current) => ({ ...current, [item.id]: { ...current[item.id], waiting: true } }));
    } catch (caught) {
      setLocal((current) => ({ ...current, [item.id]: { ...current[item.id], procured: true } }));
      setError((caught as Error).message);
    }
  };

  const split = async () => {
    setSplitting(true);
    setError('');
    try {
      await api(`/eoffice/batches/${batchId}/split`, { method: 'POST' });
      onChanged();
      onOpenDispatch(batchId);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setSplitting(false);
    }
  };

  if (data.batch.status === 'split') {
    return (
      <Card className="text-center">
        <p className={cn(s.serif, 'text-[28px] font-bold')}>This run is bought and split</p>
        <p className="mt-1 text-[#3D4A42]">{data.quotes} customers · margin {data.totals.margin_pct ?? '-'}%</p>
        <Btn className="mt-4 w-full" onClick={() => onOpenDispatch(batchId)}><Scissors size={18} /> Open packing slips</Btn>
      </Card>
    );
  }

  let index = 0;
  return (
    <div className="space-y-4">
      {error && <Notice tone="red">{error}</Notice>}
      {view.stale && <Notice tone="sun">Offline: prices you enter are kept and sent when you are back online.</Notice>}
      <div className="flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#E9E4D4]">
          <motion.div className="h-full rounded-full bg-[#2E7D32]" initial={false} animate={{ width: `${(bought / Math.max(items.length, 1)) * 100}%` }} transition={{ duration: 0.6, ease }} />
        </div>
        <span className="text-[14px] font-extrabold">{bought}/{items.length} bought</span>
      </div>
      {group(items).map(([zone, categories]) => (
        <section key={zone}>
          <h2 className={cn(s.serif, 'mb-2 text-[26px] font-bold')}>{zone}</h2>
          {[...categories.entries()].map(([category, rows]) => (
            <div key={category} className="mb-3 space-y-2">
              <p className="text-[12px] font-extrabold uppercase tracking-[0.18em] text-[#1B5E20]">{category}</p>
              {rows.map((item) => {
                const m = item.matrix;
                const look = MARGIN_LOOK[m?.status ?? 'unpriced'];
                const width = m?.margin_pct === null || m?.margin_pct === undefined ? 4 : Math.max(4, Math.min(100, (m.margin_pct / 40) * 100));
                return (
                  <motion.div key={item.id} layout custom={index++} variants={listItem} initial="hidden" animate="show" className={cn(s.card, 'p-3.5', item.procured && 'bg-[#F4F9F3]')}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[18px] font-extrabold">{item.name}</p>
                        <p className="text-[14px] text-[#3D4A42]">Buy <b className="text-[#13201A]">{qtyText(item.total_qty)} {item.unit}</b> · sells at {tzs(m?.unit_sell ?? 0)}/{item.unit}</p>
                      </div>
                      <Chip tone={look.chip}>{m?.margin_pct !== null && m?.margin_pct !== undefined ? `${m.margin_pct}%` : look.label}</Chip>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#EFEBDD]" aria-hidden>
                      <motion.div className="h-full rounded-full" initial={false} animate={{ width: `${width}%`, backgroundColor: look.bar }} transition={{ duration: 0.6, ease }} />
                    </div>
                    <BuyRow item={item} floor={data.floor_pct} canBuy={canBuy} onBuy={(price) => buy(item, price)} onUndo={() => undo(item)} />
                    {local[item.id]?.waiting && <p className="mt-2 text-[13px] font-bold text-[#8D6E00]">Saved on this phone, waiting for signal</p>}
                    {item.needs_approval && !item.procured && (
                      <div className="mt-2 flex items-center justify-between gap-2 rounded-[12px] bg-[#FCEEEE] px-3 py-2">
                        <span className="flex items-center gap-1.5 text-[14px] font-bold text-[#7A1A14]"><CircleAlert size={16} /> Below the {data.floor_pct}% floor</span>
                        {me.perms.includes('eoffice.approve')
                          ? <Btn tone="ghost" className="!min-h-[42px] !px-3 text-[14px]" onClick={() => setApproving(item)}><ShieldCheck size={16} /> Approve</Btn>
                          : <span className="text-[13px] font-bold text-[#7A1A14]">Waiting for a supervisor</span>}
                      </div>
                    )}
                    {item.approved_by && !item.needs_approval && <motion.span initial={{ scale: 1.8, rotate: -18, opacity: 0 }} animate={{ scale: 1, rotate: -6, opacity: 1 }} className={cn(s.stamp, 'mt-2 inline-block text-[#2E7D32]')}>Approved</motion.span>}
                  </motion.div>
                );
              })}
            </div>
          ))}
        </section>
      ))}

      <div className="sticky bottom-4 z-20">
        <Card className={cn(s.glassToast, '!p-2.5 sm:!p-3.5 lg:flex lg:items-center lg:gap-4')}>
          <div className="grid flex-1 grid-cols-3 gap-2 text-center">
            <div><p className="text-[12px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Sales</p><Rolling className={cn(s.serif, 'text-[21px] font-bold')} value={data.totals.sales} /></div>
            <div><p className="text-[12px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Market cost</p><Rolling className={cn(s.serif, 'text-[21px] font-bold')} value={data.totals.cost} /></div>
            <div><p className="text-[12px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Profit</p><Rolling className={cn(s.serif, 'text-[21px] font-bold', data.totals.gross_profit < 0 ? 'text-[#B3261E]' : 'text-[#1B5E20]')} value={data.totals.gross_profit} /></div>
          </div>
          <p className="mt-1 hidden text-center text-[13px] font-semibold text-[#3D4A42] sm:block lg:hidden">
            Margin {data.totals.margin_pct ?? '-'}% on priced items · delivery fees {tzs(data.totals.delivery_fees)} kept separate
          </p>
          <Btn className="mt-2 w-full !min-h-[46px] lg:mt-0 lg:w-auto" disabled={!allBought || !canBuy} busy={splitting} onClick={split}>
            <Scissors size={18} /> {allBought ? 'Split into packing slips' : `Buy ${items.length - bought} more to split`}
          </Btn>
        </Card>
      </div>
      <ApproveSheet item={approving} batchId={batchId} floor={data.floor_pct} onClose={() => setApproving(null)} onDone={() => { setApproving(null); setRefresh((value) => value + 1); }} />
    </div>
  );
}

/** Price to suggest: a margin a little above the floor, rounded to 50. */
export function suggestedPrice(unitSell: number, floorPct: number) {
  if (!(unitSell > 0)) return null;
  return Math.max(50, Math.round((unitSell * (1 - (floorPct + 10) / 100)) / 50) * 50);
}

function BuyRow({ item, floor, canBuy, onBuy, onUndo }: { item: BatchItem; floor: number; canBuy: boolean; onBuy: (price: number) => void; onUndo: () => void }) {
  const suggested = suggestedPrice(item.matrix?.unit_sell ?? 0, floor);
  const start = item.actual_buy_price ?? item.baseline_buy_price ?? suggested;
  const [price, setPrice] = useState<number | null>(start);
  const [editing, setEditing] = useState(false);
  const step = (price ?? 0) >= 2000 ? 100 : 50;
  const source = price === null ? '' : price === item.actual_buy_price ? 'Paid' : price === item.baseline_buy_price ? 'Last paid' : price === suggested ? 'Suggested' : 'Your price';

  if (item.procured) {
    return (
      <div className="mt-3 flex items-center justify-between gap-2 rounded-[14px] bg-[#E8F5E9] px-3.5 py-2.5">
        <span className="flex items-center gap-2 font-extrabold text-[#1B5E20]"><Check size={19} /> Bought at {tzs(item.actual_buy_price ?? 0)}/{item.unit}</span>
        {canBuy && <button type="button" onClick={onUndo} className="rounded-full px-3 py-1.5 text-[14px] font-bold text-[#3D4A42] underline-offset-2 hover:underline">Undo</button>}
      </div>
    );
  }

  const chip = (label: string, value: number | null) => value === null ? null : (
    <button type="button" onClick={() => { setPrice(value); setEditing(false); }} aria-pressed={price === value}
      className={cn('rounded-full border px-3 py-1.5 text-[13px] font-extrabold transition', price === value ? 'border-[#1B5E20] bg-[#1B5E20] text-[#FFD54F]' : 'border-[#13201A]/15 bg-white hover:border-[#1B5E20]')}>
      {label} {tzs(value)}
    </button>
  );

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {chip('Last paid', item.baseline_buy_price)}
        {suggested !== item.baseline_buy_price && chip('Suggested', suggested)}
      </div>
      <div className="grid grid-cols-[auto_1fr_auto] items-stretch gap-2">
        <div className="flex items-center overflow-hidden rounded-[14px] border-[1.5px] border-[#13201A]/15 bg-white">
          <button type="button" aria-label="Lower the price" disabled={!canBuy} onClick={() => setPrice((value) => Math.max(0, (value ?? 0) - step))} className="grid h-[52px] w-11 place-items-center text-[22px] font-bold hover:bg-[#F3F0E6]">−</button>
          {editing ? (
            <input autoFocus inputMode="numeric" aria-label={`Price per ${item.unit} for ${item.name}`} defaultValue={price ?? ''}
              onBlur={(event) => { const value = Number(event.target.value.replace(/[^\d]/g, '')); setPrice(Number.isFinite(value) && event.target.value ? value : price); setEditing(false); }}
              onKeyDown={(event) => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur(); }}
              className="h-[52px] w-24 border-x border-[#13201A]/10 text-center text-[18px] font-extrabold outline-none" />
          ) : (
            <button type="button" disabled={!canBuy} onClick={() => setEditing(true)} className="h-[52px] min-w-24 border-x border-[#13201A]/10 px-2 text-center leading-tight">
              <span className="block text-[18px] font-extrabold">{price === null ? 'Set' : price.toLocaleString('en-US')}</span>
              <span className="block text-[11px] font-bold uppercase tracking-wider text-[#3D4A42]">{source || 'price'}</span>
            </button>
          )}
          <button type="button" aria-label="Raise the price" disabled={!canBuy} onClick={() => setPrice((value) => (value ?? 0) + step)} className="grid h-[52px] w-11 place-items-center text-[22px] font-bold hover:bg-[#F3F0E6]">+</button>
        </div>
        <span />
        <button type="button" disabled={!canBuy || price === null || price <= 0} onClick={() => price !== null && onBuy(price)}
          className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-[14px] bg-[#2E7D32] px-4 font-extrabold text-white shadow-[0_10px_20px_-14px_rgba(46,125,50,0.9)] transition hover:bg-[#1B5E20] disabled:opacity-40">
          <Check size={18} /> Bought
        </button>
      </div>
    </div>
  );
}

function ApproveSheet({ item, batchId, floor, onClose, onDone }: { item: BatchItem | null; batchId: string; floor: number; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const approve = async () => {
    if (!item) return;
    setBusy(true);
    setError('');
    try {
      await api(`/eoffice/batches/${batchId}/items/${item.id}/approve`, { method: 'POST', body: { reason } });
      setReason('');
      onDone();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={Boolean(item)} onClose={onClose} title="Approve a low margin">
      {item && (
        <div className="space-y-3">
          <p className="text-[16px]">{item.name}: paid <b>{tzs(item.actual_buy_price)}</b>/{item.unit}, margin <b>{item.matrix?.margin_pct ?? '-'}%</b>, below the {floor}% floor.</p>
          <Field label="Why accept this price?" hint="Saved in the audit log with your name.">
            <textarea rows={3} className={inputClass()} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Market short after rain; customer order must go out" />
          </Field>
          {error && <Notice tone="red">{error}</Notice>}
          <Btn className="w-full" busy={busy} disabled={reason.trim().length < 3} onClick={approve}><ShieldCheck size={18} /> Approve this price</Btn>
        </div>
      )}
    </Sheet>
  );
}
