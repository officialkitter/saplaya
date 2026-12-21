'use client';

import { labeledName } from '@/lib/product-variants';
import { customSlotLabel } from '@/lib/delivery-time';
import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CalendarDays, CalendarPlus, Check, ChevronLeft, ChevronRight, Loader2, Pause, Play, RotateCcw, SkipForward, Truck } from 'lucide-react';
import { RemoveIcon } from '@/components/ui/RemoveIcon';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Modal } from '@/components/ui/Modal';
import { useStorefrontCart } from '@/lib/cart';
import { cn } from '@/lib/format';
import { useCustomerSession } from '@/lib/customer-session';
import { useGlobalMarket } from '@/lib/global-market';
import { useLists } from '@/lib/lists';
import { useMarketPath } from '@/lib/market-base';
import { addDaysIso, budgetStatus, CADENCE_LABEL, monthGrid, occurrencesInRange, toIso, weekDays, type OrderPlan, type PlanEstimate, type PlanItem } from '@/lib/plans-model';
import { usePlans } from '@/lib/plans';
import { isStorefrontProduct, withoutProtectedPrices, type StorefrontProduct } from '@/lib/storefront';
import { storefrontRequest } from '@/lib/storefront-auth';
import { userFacingMessage } from '@/lib/user-facing-error';

type Order = {
  id: string;
  status: string;
  subtotal: number;
  delivery_fee: number;
  discount?: number;
  promo_code?: string | null;
  created_at: string;
  delivery_window: string | null;
  requested_delivery_at?: string | null;
  payment_method: string | null;
  order_items: { product_id?: string; qty: number; unit_price: number; products: { name: string; unit: string } | null }[];
};
type DeliveryOption = { value: string; title: string; fee: number | null };
type Tab = 'plan' | 'track' | 'history';

const STEPS = ['pending', 'packing', 'en_route', 'delivered'] as const;
const STATUS: Record<string, string> = { pending: 'Order received', packing: 'Being prepared', en_route: 'On the way', delivered: 'Delivered', cancelled: 'Cancelled' };
const STATUS_COLOR: Record<string, string> = { pending: 'bg-st-pending', packing: 'bg-st-packing', en_route: 'bg-st-route', delivered: 'bg-st-done', cancelled: 'bg-st-cancel' };
const STATUS_PILL: Record<string, string> = {
  pending: 'bg-sun-soft text-sun-deep',
  packing: 'bg-[#FFF4D6] text-[#8A5A00]',
  en_route: 'bg-[#E8F0FF] text-[#2457A7]',
  delivered: 'bg-leaf-soft text-leaf-deep',
  cancelled: 'bg-red-50 text-red-700',
};
const apiUrl = () => process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') ?? '';

async function productsById(ids: string[]) {
  const unique = [...new Set(ids)];
  const results = await Promise.all(unique.map(async (id) => {
    try {
      const response = await fetch(`${apiUrl()}/products/${encodeURIComponent(id)}`, { cache: 'no-store' });
      const value: unknown = response.ok ? await response.json() : null;
      return isStorefrontProduct(value) ? withoutProtectedPrices(value) : null;
    } catch {
      return null;
    }
  }));
  return new Map(results.filter((product): product is StorefrontProduct => product !== null).map((product) => [product.id, product]));
}

function windowLabel(value: string | null, options: DeliveryOption[]) {
  if (!value) return 'Delivery timeframe unavailable';
  return options.find((option) => option.value === value)?.title
    ?? (value === 'morning' ? 'Morning (07:00–10:00)' : value === 'evening' ? 'Evening (15:00–18:00)' : `Within ${value}`);
}

function Timeline({ status }: { status: string }) {
  if (status === 'cancelled') return <p className="mt-3 text-sm font-bold text-st-cancel">This order was cancelled.</p>;
  const reached = STEPS.indexOf(status as (typeof STEPS)[number]);
  return (
    <ol className="mt-4 grid grid-cols-4 gap-1" aria-label="Order progress">
      {STEPS.map((step, index) => (
        <li key={step} className="text-center" aria-current={index === reached ? 'step' : undefined}>
          <span className={cn('mx-auto block h-2 rounded-full', index <= reached ? STATUS_COLOR[step] : 'bg-line')} />
          <span className={cn('mt-1.5 block text-[11px] font-bold sm:text-xs', index <= reached ? 'text-ink' : 'text-ink-mute')}>{STATUS[step]}</span>
        </li>
      ))}
    </ol>
  );
}

function OrderCard({ order, options, onReorder }: { order: Order; options: DeliveryOption[]; onReorder?: (order: Order) => void }) {
  const { formatPrice } = useGlobalMarket();
  return (
    <li className="rounded-3xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs font-bold text-ink-mute">#{order.id.slice(0, 8)}</p>
          <p className="mt-0.5 text-sm text-ink-soft">{new Date(order.created_at).toLocaleString()}</p>
          <p className="text-sm text-ink-soft">{order.delivery_window === 'custom' ? `Custom delivery · ${customSlotLabel(order.requested_delivery_at)}` : order.delivery_window === 'emergency' && order.requested_delivery_at ? `Emergency delivery · ${customSlotLabel(order.requested_delivery_at)}` : windowLabel(order.delivery_window, options)} · {order.payment_method === 'cash_on_delivery' ? 'Payment on delivery' : 'Online payment'}</p>
        </div>
        <span className={cn('rounded-full px-3 py-1.5 text-sm font-extrabold', STATUS_PILL[order.status] ?? 'bg-leaf-soft text-leaf-deep')}>{STATUS[order.status] ?? order.status}</span>
      </div>
      <Timeline status={order.status} />
      <ul className="mt-4 space-y-1 text-sm text-ink-soft">
        {order.order_items.map((item, index) => (
          <li key={`${order.id}-${index}`} className="flex justify-between gap-3"><span>{item.products?.name ?? 'Product'} · {item.qty} {item.products?.unit ?? ''}</span><span>{formatPrice(item.qty * item.unit_price)}</span></li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <p className="font-bold">{order.discount ? `Promo ${order.promo_code ?? ''} -${formatPrice(order.discount)} · ` : ''}Total {formatPrice(order.subtotal + order.delivery_fee - (order.discount ?? 0))}</p>
        {onReorder && <button type="button" onClick={() => onReorder(order)} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-leaf px-4 text-sm font-bold text-white"><RotateCcw size={16} aria-hidden /> Reorder</button>}
      </div>
    </li>
  );
}

function PlanBuilder({ open, onClose, options, initial, api }: { open: boolean; onClose: () => void; options: DeliveryOption[]; initial?: OrderPlan | null; api: ReturnType<typeof usePlans> }) {
  const { lists } = useLists();
  const { lines, preferredMode } = useStorefrontCart();
  const { formatPrice } = useGlobalMarket();
  const { create, update, estimate } = api;
  const tomorrow = addDaysIso(toIso(new Date()), 1);
  const [source, setSource] = useState<string>('basket');
  const [name, setName] = useState('');
  const [date, setDate] = useState(tomorrow);
  const [window_, setWindow] = useState('morning');
  const [cadence, setCadence] = useState<OrderPlan['cadence']>('weekly');
  const [budget, setBudget] = useState('');
  const [quote, setQuote] = useState<PlanEstimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? 'Weekly shop');
    setDate(initial?.next_run_on ?? tomorrow);
    setWindow(initial?.delivery_window ?? 'morning');
    setCadence(initial?.cadence ?? 'weekly');
    setBudget(initial?.budget ? String(initial.budget) : '');
    setSource(initial ? 'plan' : lines.length ? 'basket' : lists.find((list) => list.items.length)?.id ?? 'basket');
    setError('');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const items: PlanItem[] = useMemo(() => {
    if (source === 'plan' && initial) return initial.items;
    if (source === 'basket') return lines.map((line) => ({ product_id: line.product.id, name: labeledName(line.product), qty: line.qty, unit: line.product.unit }));
    return (lists.find((list) => list.id === source)?.items ?? []).filter((item) => !item.checked).map((item) => ({ product_id: item.product_id, name: item.name, qty: item.qty, unit: item.unit }));
  }, [source, initial, lines, lists]);

  useEffect(() => {
    if (!open || !items.length) { setQuote(null); return; }
    let active = true;
    const timer = window.setTimeout(() => {
      void estimate(preferredMode === 'wholesale' ? 'wholesale' : 'retail', items).then((result) => { if (active) setQuote(result); }).catch(() => { if (active) setQuote(null); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [open, items, preferredMode, estimate]);

  const status = quote ? budgetStatus(quote.total, Number(budget) > 0 ? Number(budget) : null) : null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const draft = {
        name: name.trim() || 'My plan', cadence, next_run_on: date, delivery_window: window_, mode: preferredMode === 'wholesale' ? 'wholesale' as const : 'retail' as const,
        budget: Number(budget) > 0 ? Number(budget) : null,
        source_list_id: source !== 'basket' && source !== 'plan' ? source : initial?.source_list_id ?? null,
        items,
      };
      if (initial) await update(initial.id, draft); else await create(draft);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this plan.');
    } finally {
      setBusy(false);
    }
  };
  // Plans run on a schedule, so emergency delivery is not offered for them.
  const scheduled = options.filter((option) => option.value === 'morning' || option.value === 'evening');
  const dailyOptions = scheduled.length ? scheduled : [{ value: 'morning', title: 'Morning (07:00–10:00)', fee: 0 }, { value: 'evening', title: 'Evening (15:00–18:00)', fee: 0 }];

  return (
    <Modal open={open} onClose={onClose} title={initial ? `Edit "${initial.name}"` : 'Plan an order'} wide>
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-bold">Name<input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" /></label>
          <label className="block text-sm font-bold">Items from
            <select value={source} onChange={(event) => setSource(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal">
              {initial && <option value="plan">This plan’s items</option>}
              <option value="basket">My basket ({lines.length})</option>
              {lists.filter((list) => list.items.length).map((list) => <option key={list.id} value={list.id}>{list.name} ({list.items.length})</option>)}
            </select>
          </label>
          <label className="block text-sm font-bold">Delivery day<input type="date" required min={tomorrow} max={addDaysIso(tomorrow, 182)} value={date} onChange={(event) => setDate(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" /></label>
          <label className="block text-sm font-bold">Delivery window
            <select value={window_} onChange={(event) => setWindow(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal">
              {dailyOptions.map((option) => <option key={option.value} value={option.value}>{option.title}</option>)}
            </select>
          </label>
          <label className="block text-sm font-bold">Repeat
            <select value={cadence} onChange={(event) => setCadence(event.target.value as OrderPlan['cadence'])} className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal">
              {(Object.keys(CADENCE_LABEL) as OrderPlan['cadence'][]).map((value) => <option key={value} value={value}>{CADENCE_LABEL[value]}</option>)}
            </select>
          </label>
          <label className="block text-sm font-bold">Budget (TZS, optional)<input type="number" min="0" step="100" inputMode="numeric" value={budget} onChange={(event) => setBudget(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-line px-3 font-normal" /></label>
        </div>
        <div className="rounded-2xl bg-milk p-4" aria-live="polite">
          {!items.length ? <p className="text-sm text-ink-soft">Add products to your basket or a list first.</p> : !quote ? <p className="text-sm text-ink-soft">Estimating…</p> : (
            <>
              <p className="font-bold">Estimated total {formatPrice(quote.total)} <span className="text-sm font-medium text-ink-mute">before delivery, at today’s prices</span></p>
              {status && <p className={cn('text-sm font-bold', status.over ? 'text-red-700' : 'text-leaf-deep')}>{status.over ? `${formatPrice(-status.remaining)} over budget` : `${formatPrice(status.remaining)} under budget`} ({status.percent}%)</p>}
              {quote.issues > 0 && <p className="text-sm text-amber-800">{quote.issues} item{quote.issues === 1 ? '' : 's'} may be unavailable or below the minimum. You’ll review before paying.</p>}
            </>
          )}
        </div>
        <p className="text-xs text-ink-mute">No money is taken now. We’ll re-check prices and stock and remind you the day before; you confirm and pay at checkout.</p>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
        <button type="submit" disabled={busy || !items.length} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-leaf font-bold text-white disabled:opacity-60">{busy && <Loader2 size={16} className="animate-spin" aria-hidden />}{initial ? 'Save plan' : 'Create plan'}</button>
      </form>
    </Modal>
  );
}

function PlanCalendar({ plans }: { plans: OrderPlan[] }) {
  const [view, setView] = useState<'week' | 'month'>('week');
  const [anchor, setAnchor] = useState(toIso(new Date()));
  const today = toIso(new Date());
  const days = view === 'week' ? [weekDays(anchor)] : monthGrid(anchor);
  const from = days[0][0];
  const to = days[days.length - 1][6];
  const byDay = useMemo(() => {
    const map = new Map<string, OrderPlan[]>();
    for (const plan of plans) for (const date of occurrencesInRange(plan, from, to)) map.set(date, [...(map.get(date) ?? []), plan]);
    return map;
  }, [plans, from, to]);
  const step = (direction: number) => setAnchor(addDaysIso(anchor, direction * (view === 'week' ? 7 : 30)));
  const title = new Date(`${anchor}T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  return (
    <section aria-label="Planned order calendar" className="rounded-3xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Previous" onClick={() => step(-1)} className="grid h-11 w-11 place-items-center rounded-xl hover:bg-leaf-soft"><ChevronLeft size={18} aria-hidden /></button>
          <p className="min-w-[9rem] text-center font-bold">{title}</p>
          <button type="button" aria-label="Next" onClick={() => step(1)} className="grid h-11 w-11 place-items-center rounded-xl hover:bg-leaf-soft"><ChevronRight size={18} aria-hidden /></button>
          <button type="button" onClick={() => setAnchor(today)} className="min-h-11 rounded-xl px-2 text-sm font-bold text-leaf-deep">Today</button>
        </div>
        <div role="group" aria-label="Calendar view" className="inline-flex rounded-xl border border-line p-1">
          {(['week', 'month'] as const).map((value) => <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)} className={cn('min-h-9 rounded-lg px-3 text-sm font-bold capitalize', view === value ? 'bg-leaf text-white' : 'text-ink-soft')}>{value}</button>)}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs font-bold text-ink-mute" aria-hidden>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <span key={day}>{day}</span>)}
      </div>
      <div className="mt-1 grid gap-1">
        {days.map((week) => (
          <div key={week[0]} className="grid grid-cols-7 gap-1">
            {week.map((day) => {
              const entries = byDay.get(day) ?? [];
              const outside = view === 'month' && day.slice(0, 7) !== anchor.slice(0, 7);
              return (
                <div key={day} className={cn('min-h-[3.5rem] rounded-xl border p-1 text-left sm:min-h-[4.5rem]', day === today ? 'border-leaf' : 'border-line', outside && 'opacity-40')}>
                  <span className="text-xs font-bold text-ink-soft">{Number(day.slice(8))}</span>
                  {entries.map((plan) => <span key={plan.id} title={plan.name} className="mt-0.5 block truncate rounded-md bg-leaf-soft px-1 text-[10px] font-bold text-leaf-deep sm:text-xs">{plan.name}</span>)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

function PlanTab({ options, focusPlan }: { options: DeliveryOption[]; focusPlan: string | null }) {
  const api = usePlans();
  const { plans, loading, error, signedIn, update, cancel } = api;
  const { openAuth } = useCustomerSession();
  const { addLines } = useStorefrontCart();
  const { formatPrice } = useGlobalMarket();
  const router = useRouter();
  const [builder, setBuilder] = useState<{ open: boolean; plan: OrderPlan | null }>({ open: false, plan: null });
  const [working, setWorking] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  if (!signedIn) {
    return (
      <div className="rounded-3xl border border-line bg-white p-6">
        <CalendarDays className="text-leaf" aria-hidden />
        <h2 className="mt-2 font-display text-xl font-extrabold">Plan deliveries ahead</h2>
        <p className="mt-1 text-ink-soft">Log in to schedule or repeat orders.</p>
        <button type="button" onClick={() => openAuth('Log in to plan orders. You can still order now as a guest.')} className="mt-4 min-h-11 rounded-2xl bg-leaf px-5 font-bold text-white">Log in or register</button>
      </div>
    );
  }

  const act = async (id: string, action: () => Promise<void>, done: string) => {
    setWorking(id);
    setMessage('');
    try { await action(); setMessage(done); } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Something went wrong.'); } finally { setWorking(null); }
  };
  const confirmAndCheckout = (plan: OrderPlan) => act(plan.id, async () => {
    const catalog = await productsById(plan.items.flatMap((item) => (item.product_id ? [item.product_id] : [])));
    addLines(plan.items.flatMap((item) => {
      const product = item.product_id ? catalog.get(item.product_id) : undefined;
      return product ? [{ product, qty: item.qty }] : [];
    }));
    await update(plan.id, { confirm: true });
    router.push('/checkout');
  }, 'Added to your basket.');

  const today = toIso(new Date());
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-soft">{plans.filter((plan) => plan.status === 'active').length} active plan{plans.length === 1 ? '' : 's'}</p>
        <button type="button" onClick={() => setBuilder({ open: true, plan: null })} className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-leaf px-4 font-bold text-white"><CalendarPlus size={18} aria-hidden /> Plan an order</button>
      </div>
      <PlanCalendar plans={plans} />
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm font-semibold text-leaf-deep">{message}</p>}
      {loading && !plans.length ? <div className="h-24 animate-pulse rounded-3xl bg-line" /> : (
        <ul className="space-y-3">
          {plans.map((plan) => {
            const due = plan.status === 'active' && plan.next_run_on <= addDaysIso(today, 1);
            const total = plan.last_quote?.total;
            return (
              <li key={plan.id} className={cn('rounded-3xl border bg-white p-5', focusPlan === plan.id ? 'border-leaf ring-2 ring-leaf/30' : 'border-line')}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-extrabold">{plan.name}</h3>
                    <p className="text-sm text-ink-soft">{CADENCE_LABEL[plan.cadence]} · next {new Date(`${plan.next_run_on}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })} · {windowLabel(plan.delivery_window, options)}</p>
                    <p className="text-sm text-ink-soft">{plan.items.length} items{typeof total === 'number' ? ` · last estimate ${formatPrice(total)}` : ''}{plan.budget ? ` · budget ${formatPrice(plan.budget)}` : ''}</p>
                  </div>
                  <span className={cn('rounded-full px-3 py-1 text-xs font-extrabold', plan.status === 'paused' ? 'bg-sun-soft text-sun-deep' : due ? 'bg-st-pending text-ink' : 'bg-leaf-soft text-leaf-deep')}>{plan.status === 'paused' ? 'Paused' : due ? 'Confirm now' : 'Scheduled'}</span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {plan.status === 'active' && <button type="button" disabled={working === plan.id} onClick={() => void confirmAndCheckout(plan)} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-leaf px-3 text-sm font-bold text-white disabled:opacity-60"><Check size={16} aria-hidden /> Confirm & check out</button>}
                  <button type="button" onClick={() => setBuilder({ open: true, plan })} className="min-h-11 rounded-xl border border-line px-3 text-sm font-bold">Edit</button>
                  {plan.status === 'active'
                    ? <button type="button" disabled={working === plan.id} onClick={() => void act(plan.id, () => update(plan.id, { status: 'paused' }), 'Plan paused.')} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-bold"><Pause size={15} aria-hidden /> Pause</button>
                    : <button type="button" disabled={working === plan.id} onClick={() => void act(plan.id, () => update(plan.id, { status: 'active' }), 'Plan resumed.')} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-bold"><Play size={15} aria-hidden /> Resume</button>}
                  {plan.cadence !== 'once' && plan.status === 'active' && <button type="button" disabled={working === plan.id} onClick={() => void act(plan.id, () => update(plan.id, { skip: true }), 'Skipped the next delivery.')} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-bold"><SkipForward size={15} aria-hidden /> Skip next</button>}
                  <button type="button" disabled={working === plan.id} onClick={() => { if (window.confirm(`Cancel "${plan.name}"?`)) void act(plan.id, () => cancel(plan.id), 'Plan cancelled.'); }} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-bold text-red-700"><RemoveIcon size={15} aria-hidden /> Cancel</button>
                </div>
              </li>
            );
          })}
          {!plans.length && <li className="rounded-3xl border border-dashed border-line p-6 text-center text-ink-soft">No plans yet. Build one from your basket or a list.</li>}
        </ul>
      )}
      <PlanBuilder api={api} open={builder.open} initial={builder.plan} options={options} onClose={() => setBuilder({ open: false, plan: null })} />
    </div>
  );
}

export function OrdersView() {
  const params = useSearchParams();
  const router = useRouter();
  const marketPath = useMarketPath();
  const { status } = useCustomerSession();
  const { addLines } = useStorefrontCart();
  const tab = (['plan', 'track', 'history'] as const).find((value) => value === params.get('tab')) ?? 'track';
  const [orders, setOrders] = useState<Order[]>([]);
  const [options, setOptions] = useState<DeliveryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | 'delivered' | 'cancelled'>('all');
  const [period, setPeriod] = useState<'30' | '90' | 'all'>('90');
  const [reorderNote, setReorderNote] = useState('');

  useEffect(() => {
    if (status === 'loading') return;
    let active = true;
    const load = () => {
      void storefrontRequest<Order[]>('/orders').then((result) => { if (active) { setOrders(result); setError(''); } })
        .catch((cause: unknown) => { if (active) setError(userFacingMessage(cause, 'Could not load your orders.')); })
        .finally(() => { if (active) setLoading(false); });
    };
    load();
    void storefrontRequest<DeliveryOption[]>('/delivery-options').then((result) => { if (active) setOptions(result); }).catch(() => {});
    const interval = window.setInterval(load, 30_000);
    return () => { active = false; window.clearInterval(interval); };
  }, [status]);

  const current = orders.filter((order) => !['delivered', 'cancelled'].includes(order.status));
  const past = useMemo(() => {
    const cutoff = period === 'all' ? 0 : Date.now() - Number(period) * 24 * 60 * 60 * 1000;
    return orders.filter((order) => ['delivered', 'cancelled'].includes(order.status))
      .filter((order) => filter === 'all' || order.status === filter)
      .filter((order) => Date.parse(order.created_at) >= cutoff);
  }, [orders, filter, period]);

  const reorder = async (order: Order) => {
    const catalog = await productsById(order.order_items.flatMap((item) => (item.product_id ? [item.product_id] : [])));
    const lines = order.order_items.flatMap((item) => {
      const product = item.product_id ? catalog.get(item.product_id) : undefined;
      return product ? [{ product, qty: item.qty }] : [];
    });
    addLines(lines);
    const missing = order.order_items.length - lines.length;
    setReorderNote(lines.length ? `${lines.length} item${lines.length === 1 ? '' : 's'} added at today’s prices${missing ? `; ${missing} no longer available` : ''}.` : 'These products are not available right now.');
  };

  const setTab = (value: Tab) => router.replace(`${marketPath('/orders')}?tab=${value}`, { scroll: false });
  const tabs: { value: Tab; label: string; icon: typeof Truck }[] = [
    { value: 'track', label: `Track${current.length ? ` (${current.length})` : ''}`, icon: Truck },
    { value: 'plan', label: 'Plan', icon: CalendarDays },
    { value: 'history', label: 'History', icon: RotateCcw },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6">
      <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Orders</h1>
      <div role="tablist" aria-label="Orders" className="mt-4 inline-flex rounded-2xl border border-line bg-white p-1">
        {tabs.map(({ value, label, icon: Icon }) => (
          <button key={value} role="tab" type="button" aria-selected={tab === value} onClick={() => setTab(value)} className={cn('relative inline-flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-sm font-bold', tab === value ? 'text-white' : 'text-ink-soft')}>
            {tab === value && <motion.span layoutId="orders-tab" className="absolute inset-0 rounded-xl bg-leaf" aria-hidden />}
            <Icon size={16} aria-hidden className="relative" /><span className="relative">{label}</span>
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}
      {reorderNote && <p role="status" className="mt-4 rounded-xl bg-leaf-soft p-3 font-semibold text-leaf-deep">{reorderNote} <Link href="/checkout" className="underline">Go to checkout</Link></p>}

      <AnimatePresence mode="wait">
        <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-5" role="tabpanel">
          {tab === 'plan' ? <PlanTab options={options} focusPlan={params.get('plan')} /> : tab === 'track' ? (
            loading && !orders.length ? <div className="h-40 animate-pulse rounded-3xl bg-line" /> : current.length ? (
              <ul className="space-y-4">{current.map((order) => <OrderCard key={order.id} order={order} options={options} />)}</ul>
            ) : <p className="rounded-3xl border border-line bg-white p-6 text-ink-soft">No orders on the way. <Link href={marketPath('/market')} className="font-bold text-leaf-deep underline">Start shopping</Link></p>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap gap-2">
                <label className="text-sm font-bold">Status <select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)} className="ml-1 h-11 rounded-xl border border-line px-2 font-normal"><option value="all">All</option><option value="delivered">Delivered</option><option value="cancelled">Cancelled</option></select></label>
                <label className="text-sm font-bold">Period <select value={period} onChange={(event) => setPeriod(event.target.value as typeof period)} className="ml-1 h-11 rounded-xl border border-line px-2 font-normal"><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="all">All time</option></select></label>
              </div>
              {past.length ? <ul className="space-y-4">{past.map((order) => <OrderCard key={order.id} order={order} options={options} onReorder={(value) => void reorder(value)} />)}</ul>
                : <p className="rounded-3xl border border-line bg-white p-6 text-ink-soft">No past orders match these filters.</p>}
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
