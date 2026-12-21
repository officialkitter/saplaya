'use client';

import { userFacingMessage } from '@/lib/user-facing-error';
import { customSlotLabel } from '@/lib/delivery-time';
import { motion } from 'framer-motion';
import { Ban, ClipboardList, DoorOpen, Lock, Minus, Plus, Search, ShoppingBag, Truck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Guarded, PageHeader } from '@/components/admin/Guard';
import { PaymentsAttention } from '@/components/admin/PaymentsAttention';
import { CustomerContact } from '@/components/admin/CustomerContact';
import { OrderPlaces } from '@/components/admin/OrderPlaces';
import { DeliveryGuide } from '@/components/delivery/DeliveryGuide';
import { Button } from '@/components/ui/Button';
import { EmptyState, StatusPill } from '@/components/ui/Bits';
import { Field, Input, Select } from '@/components/ui/Fields';
import { Drawer, Modal } from '@/components/ui/Modal';
import { SmartImage } from '@/components/ui/SmartImage';
import { cn, formatNum, nextStatus, STATUS, STATUS_ALL, STATUS_FLOW, timeAgo } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { can, isFarmRole } from '@/lib/roles';
import { customerLabel, customerPhone, orderTotal } from '@/lib/stats';
import { useDB, useScope, useToast } from '@/lib/store';
import { fetchAdmin } from '@/lib/supabase';
import type { OrderStatus, Perm, Product, Role, SupplierOrder } from '@/lib/types';

const NODES = [
  { status: 'pending' as const, icon: ClipboardList, label: 'Received' },
  { status: 'packing' as const, icon: ShoppingBag, label: 'Packing' },
  { status: 'en_route' as const, icon: Truck, label: 'On the way' },
  { status: 'delivered' as const, icon: DoorOpen, label: 'Delivered' },
];

/** What this person may do to an order right now. */
function actionsFor(role: Role, status: OrderStatus, permissions?: Perm[]) {
  const allowed = can(role, 'orders.update_status', permissions);
  const next = nextStatus(status);
  const driver = role === 'driver';
  return {
    next: allowed && next && (!driver || next === 'en_route' || next === 'delivered') ? next : null,
    cancel: allowed && !driver && (status === 'pending' || status === 'packing'),
  };
}

/** Items can change only on cash orders that have not left the farm. */
function canEditItemsFor(role: Role, o: SupplierOrder, permissions?: Perm[]) {
  return can(role, 'orders.update_status', permissions) && role !== 'driver' && Boolean(o.orderId)
    && (o.status === 'pending' || o.status === 'packing') && o.paymentMethod === 'cash_on_delivery'
    && o.items.length > 1 && o.items.every((it) => it.id);
}

function Pipeline({ status }: { status: OrderStatus }) {
  const cancelled = status === 'cancelled';
  const current = STATUS_FLOW.indexOf(status);
  return (
    <div className="flex items-start">
      {NODES.map((n, i) => {
        const reached = cancelled || i <= current;
        const color = cancelled ? STATUS.cancelled.color : STATUS[n.status].color;
        const Icon = cancelled && i === 0 ? Ban : n.icon;
        return (
          <div key={n.status} className="flex flex-1 items-start last:flex-none">
            <div className="flex w-[72px] flex-col items-center">
              <motion.span
                animate={{
                  backgroundColor: reached ? color : '#FFFFFF',
                  borderColor: reached ? color : '#E3EBE0',
                  color: reached ? '#FFFFFF' : '#6B7A6C',
                  boxShadow: reached ? `0 0 22px 3px ${color}77` : '0 0 0 0 rgba(0,0,0,0)',
                  scale: !cancelled && i === current ? 1.12 : 1,
                }}
                transition={{ type: 'spring', damping: 14, stiffness: 180 }}
                className="grid h-14 w-14 place-items-center rounded-full border-[3px]"
              >
                <Icon size={26} />
              </motion.span>
              <span className={cn('mt-2 text-center text-xs font-bold', reached ? 'text-ink' : 'text-ink-mute')}>{n.label}</span>
            </div>
            {i < NODES.length - 1 && (
              <div className="mx-[-8px] mt-[26px] h-1.5 flex-1 overflow-hidden rounded-full bg-line">
                <motion.div initial={false} animate={{ width: cancelled || i < current ? '100%' : '0%', backgroundColor: cancelled ? STATUS.cancelled.color : STATUS[NODES[i + 1].status].color }} transition={{ duration: 0.6 }} className="h-full" />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

type Tier = 'retail' | 'wholesale' | 'bulk' | 'mega_bulk';
const TIER_ORDER: Tier[] = ['retail', 'wholesale', 'bulk', 'mega_bulk'];
const TIER_STYLE: Record<Tier, { label: string; bg: string; fg: string }> = {
  retail: { label: 'Retail', bg: '#E8F5E9', fg: '#1B5E20' },
  wholesale: { label: 'Wholesale', bg: '#FFF8E1', fg: '#7A5B00' },
  bulk: { label: 'Bulk', bg: '#2E7D32', fg: '#FFFFFF' },
  mega_bulk: { label: 'Mega-bulk', bg: '#1B5E20', fg: '#FFD54F' },
};
const WINDOW_LABEL: Record<string, string> = {
  morning: 'Morning (07:00–10:00)', evening: 'Evening (15:00–18:00)',
  '12h': 'Within 12 hours', '24h': 'Within 24 hours', '48h': 'Within 48 hours', '72h': 'Within 72 hours',
  '7d': 'Within 7 days', '10d': 'Within 10 days', '14d': 'Within 14 days',
};
const DAILY_WINDOWS = ['morning', 'evening'];
const BULK_WINDOWS = ['12h', '24h', '48h', '72h', '7d'];

/** The same quantity tiers the server and database use: each line on its own. */
function tierFor(qty: number, wholesaleMinQty: number): Tier {
  const min = Math.max(1, wholesaleMinQty || 1);
  if (qty >= min * 100) return 'mega_bulk';
  if (qty >= min * 10) return 'bulk';
  if (qty >= min) return 'wholesale';
  return 'retail';
}

function tierPrice(product: Product, tier: Tier) {
  const usable = (value: number | null | undefined) => (typeof value === 'number' && value > 0 ? value : null);
  const retail = product.retailPrice;
  const wholesale = usable(product.wholesalePrice) ?? retail;
  const bulk = usable(product.bulkPrice) ?? wholesale;
  const mega = usable(product.megaBulkPrice) ?? bulk;
  return tier === 'mega_bulk' ? mega : tier === 'bulk' ? bulk : tier === 'wholesale' ? wholesale : retail;
}

type AdminQuote = { mode: Tier; windows: string[]; window_ok: boolean; subtotal: number; delivery_fee: number | null; total: number | null };

function StepTitle({ id, n, title, hint }: { id: string; n: number; title: string; hint: string }) {
  return (
    <div className="flex items-start gap-3">
      <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-leaf font-display text-sm font-extrabold text-white">{n}</span>
      <div className="min-w-0">
        <h3 id={id} className="font-display text-lg font-extrabold leading-8">{title}</h3>
        <p className="text-sm text-ink-mute">{hint}</p>
      </div>
    </div>
  );
}

function Orders() {
  const { formatPrice } = useGlobalMarket();
  const { me, farmId, suppliers, products, orders } = useScope();
  const setOrderStatus = useDB((s) => s.setOrderStatus);
  const addOrder = useDB((s) => s.addOrder);
  const push = useToast((s) => s.push);

  const [filter, setFilter] = useState<OrderStatus | 'all'>('all');
  const [q, setQ] = useState('');
  const [farm, setFarm] = useState('all');
  const [limit, setLimit] = useState(15);
  const [openId, setOpenId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const busyOrder = useRef<string | null>(null);
  const [addingOrder, setAddingOrder] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const savingOrderRef = useRef(false);
  const [orderQuery, setOrderQuery] = useState('');
  const [orderItems, setOrderItems] = useState<Record<string, number>>({});
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhoneInput, setCustomerPhoneInput] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryWindow, setDeliveryWindow] = useState('morning');
  const [someoneElse, setSomeoneElse] = useState(false);
  const [quote, setQuote] = useState<AdminQuote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [editingItems, setEditingItems] = useState(false);
  const [pickedItems, setPickedItems] = useState<string[]>([]);
  const [removingItems, setRemovingItems] = useState(false);
  const removeOrderItems = useDB((s) => s.removeOrderItems);

  useEffect(() => {
    const h = window.location.hash.replace('#', '');
    if ((STATUS_ALL as string[]).includes(h)) setFilter(h as OrderStatus);
  }, []);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const farmName = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers]);

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return orders.filter((o) => {
      if (filter !== 'all' && o.status !== filter) return false;
      if (farm !== 'all' && o.supplierId !== farm) return false;
      if (!term) return true;
      return o.code.toLowerCase().includes(term) || o.customerName.toLowerCase().includes(term) || o.area.toLowerCase().includes(term);
    });
  }, [orders, filter, q, farm]);

  if (!me) return null;
  const open = orders.find((o) => o.id === openId) ?? null;
  const cancelling = orders.find((o) => o.id === cancelId) ?? null;
  const counts = (s: OrderStatus | 'all') => (s === 'all' ? orders.length : orders.filter((o) => o.status === s).length);
  const tabs: (OrderStatus | 'all')[] = me.role === 'driver' ? ['all', 'packing', 'en_route', 'delivered'] : ['all', ...STATUS_ALL];

  async function advance(o: SupplierOrder) {
    const a = actionsFor(me!.role, o.status, me!.permissions);
    if (!a.next || busyOrder.current) return;
    busyOrder.current = o.id;
    setBusyOrderId(o.id);
    try {
      await setOrderStatus(o.id, a.next);
      push(`${o.code} is now ${STATUS[a.next].label.toLowerCase()}. The customer sees this in their app.`);
    } catch (error) {
      push(userFacingMessage(error, 'Could not update the order.'), 'bad');
    } finally {
      busyOrder.current = null;
      setBusyOrderId(null);
    }
  }

  async function cancelOrder() {
    if (!cancelling || busyOrder.current) return;
    busyOrder.current = cancelling.id;
    setBusyOrderId(cancelling.id);
    try {
      await setOrderStatus(cancelling.id, 'cancelled');
      push(`${cancelling.code} was cancelled and the stock was returned.`, 'info');
      setCancelId(null);
    } catch (error) {
      push(userFacingMessage(error, 'Could not cancel the order.'), 'bad');
    } finally {
      busyOrder.current = null;
      setBusyOrderId(null);
    }
  }

  const canEditItems = (o: SupplierOrder) => canEditItemsFor(me!.role, o, me!.permissions);

  async function removeItems(o: SupplierOrder) {
    if (!o.orderId || !pickedItems.length || removingItems) return;
    const names = o.items.filter((it) => it.id && pickedItems.includes(it.id)).map((it) => byId.get(it.productId)?.name ?? 'Item').join(', ');
    if (!window.confirm(`Remove ${names} from ${o.code}? Stock is returned, the total is recalculated and the change is kept on record.`)) return;
    setRemovingItems(true);
    try {
      await removeOrderItems(o.orderId, pickedItems);
      push(`Removed ${names} from ${o.code}.`, 'info');
      setPickedItems([]);
      setEditingItems(false);
    } catch (error) {
      push(userFacingMessage(error, 'Could not remove these items.'), 'bad');
    } finally {
      setRemovingItems(false);
    }
  }

  function openAddOrder() {
    setOrderQuery('');
    setOrderItems({});
    setCustomerName('');
    setCustomerEmail('');
    setCustomerPhoneInput('');
    setRecipientName('');
    setRecipientPhone('');
    setDeliveryAddress('');
    setDeliveryWindow('morning');
    setSomeoneElse(false);
    setQuote(null);
    setQuoteError(null);
    setAddingOrder(true);
  }

  const orderProductOptions = useMemo(() => {
    const term = orderQuery.trim().toLowerCase();
    return products
      .filter((product) => product.active && product.stock > 0)
      .filter((product) => (farmId ? product.supplierId === farmId : true))
      .filter((product) => !term
        || product.name.toLowerCase().includes(term)
        || product.category.toLowerCase().includes(term));
  }, [products, orderQuery, farmId]);

  const chosenLines = useMemo(() => Object.entries(orderItems)
    .filter(([, qty]) => qty > 0)
    .flatMap(([id, qty]) => {
      const product = byId.get(id);
      return product ? [{ product, qty, tier: tierFor(qty, product.wholesaleMinQty) }] : [];
    }), [orderItems, byId]);
  const orderTiers = useMemo(() => TIER_ORDER.filter((tier) => chosenLines.some((line) => line.tier === tier)), [chosenLines]);
  const localSubtotal = chosenLines.reduce((sum, line) => sum + Math.round(tierPrice(line.product, line.tier) * line.qty), 0);
  const bulkOrder = orderTiers.includes('bulk') || orderTiers.includes('mega_bulk');
  const windowChoices = quote?.windows.length ? quote.windows : bulkOrder ? BULK_WINDOWS : DAILY_WINDOWS;

  // Keep the delivery choice valid for the basket: bulk quantities use timeframes, everyday ones the runs.
  useEffect(() => {
    if (!windowChoices.includes(deliveryWindow)) setDeliveryWindow(windowChoices[0]);
  }, [windowChoices, deliveryWindow]);

  // Ask the server for the exact prices and delivery charge, the same ones the order is checked against.
  const quoteKey = JSON.stringify([chosenLines.map((line) => [line.product.id, line.qty]), deliveryWindow]);
  useEffect(() => {
    if (!addingOrder || chosenLines.length === 0) { setQuote(null); setQuoteError(null); return; }
    let live = true;
    setQuoteBusy(true);
    const timer = window.setTimeout(() => {
      fetchAdmin<AdminQuote>('/admin/orders/quote', {
        method: 'POST',
        body: JSON.stringify({ delivery_window: deliveryWindow, items: chosenLines.map((line) => ({ product_id: line.product.id, qty: line.qty })) }),
      })
        .then((value) => { if (live) { setQuote(value); setQuoteError(null); } })
        .catch((error) => { if (live) { setQuote(null); setQuoteError(userFacingMessage(error, 'Could not price this order.')); } })
        .finally(() => { if (live) setQuoteBusy(false); });
    }, 350);
    return () => { live = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addingOrder, quoteKey]);

  function setQty(productId: string, value: number, max: number) {
    const qty = Math.max(0, Math.min(Number.isFinite(value) ? value : 0, max));
    setOrderItems((current) => ({ ...current, [productId]: Math.round(qty * 1000) / 1000 }));
  }

  async function saveNewOrder() {
    if (savingOrderRef.current) return;
    const items = Object.entries(orderItems)
      .filter(([, qty]) => qty > 0)
      .map(([productId, qty]) => ({ productId, qty }));
    if (!customerName.trim() || (customerEmail.trim() && !/^\S+@\S+\.\S+$/.test(customerEmail)) || customerPhoneInput.trim().length < 5) {
      push('Enter the customer name and phone. The email is optional but must be valid if given.', 'bad');
      return;
    }
    if (someoneElse && (!recipientName.trim() || !/^\+[1-9]\d{7,14}$/.test(recipientPhone.replace(/\s+/g, '')))) {
      push('Enter the recipient name and phone with country code, for example +255712345678.', 'bad');
      return;
    }
    if (!items.length) {
      push('Choose at least one product.', 'bad');
      return;
    }
    savingOrderRef.current = true;
    setSavingOrder(true);
    try {
      const result = await addOrder({
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim(),
        customerPhone: customerPhoneInput.trim(),
        recipientName: someoneElse ? recipientName.trim() : undefined,
        recipientPhone: someoneElse ? recipientPhone.replace(/\s+/g, '') : undefined,
        deliveryAddress: deliveryAddress.trim() || undefined,
        deliveryWindow,
        mode: quote?.mode ?? (orderTiers[orderTiers.length - 1] ?? 'retail'),
        items,
      });
      push(`Order ${result.order_id.slice(0, 8).toUpperCase()} was created. Payment is collected on delivery.`);
      setAddingOrder(false);
    } catch (error) {
      push(userFacingMessage(error, 'Could not add this order.',), 'bad');
    } finally {
      savingOrderRef.current = false;
      setSavingOrder(false);
    }
  }

  function ActionButtons({ o, size = 'sm' }: { o: SupplierOrder; size?: 'sm' | 'md' }) {
    const a = actionsFor(me!.role, o.status, me!.permissions);
    if (!a.next && !a.cancel) return null;
    return (
      <div className="flex flex-wrap gap-2">
        {a.next && <Button size={size} className="min-h-11" disabled={busyOrderId !== null} variant={a.next === 'delivered' ? 'primary' : 'sun'} onClick={() => { void advance(o); }}>{busyOrderId === o.id ? 'Updating…' : STATUS[o.status].verb}</Button>}
        {a.cancel && <Button size={size} className="min-h-11" disabled={busyOrderId !== null} variant="danger" onClick={() => setCancelId(o.id)}>Cancel</Button>}
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Orders"
        subtitle={farmId ? 'Pack what is new, send out what is packed. Customers see every change in their app.' : 'Every farm’s part of every order, newest first.'}
        actions={can(me.role, 'orders.view', me.permissions) ? (
          <Button icon={<Plus size={20} />} onClick={openAddOrder}>Add order</Button>
        ) : undefined}
      />

      {!farmId && <PaymentsAttention />}

      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Order status">
        {tabs.map((t) => {
          const active = filter === t;
          const color = t === 'all' ? '#2E7D32' : STATUS[t].color;
          return (
            <button
              key={t}
              role="tab"
              aria-selected={active}
              onClick={() => { setFilter(t); setLimit(15); }}
              className={cn('flex min-h-10 items-center gap-2 rounded-full border-2 px-4 py-2 text-[15px] font-bold transition', active ? 'border-transparent text-white' : 'border-line bg-white text-ink-soft hover:border-sprout')}
              style={active ? { backgroundColor: color, color: t === 'pending' ? '#15261A' : '#fff' } : undefined}
            >
              {t !== 'all' && !active && <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />}
              {t === 'all' ? 'All' : STATUS[t].label}
              <span className={cn('rounded-full px-2 text-sm', active ? 'bg-white/25' : 'bg-leaf-soft text-leaf-deep')}>{counts(t)}</span>
            </button>
          );
        })}
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-[1fr_auto]">
        <div className="relative">
          <Search size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-mute" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by order number, customer or area" className="pl-12" aria-label="Search orders" />
        </div>
        {!farmId && (
          <div className="sm:w-60">
            <Select value={farm} onChange={(e) => setFarm(e.target.value)} aria-label="Filter by farm">
              <option value="all">All farms</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <EmptyState icon={<ClipboardList size={36} />} title="No orders here" hint={q ? 'Try a different word, or clear the search.' : 'New orders show up here the moment a customer places them.'} action={q || filter !== 'all' ? <Button variant="soft" onClick={() => { setQ(''); setFilter('all'); setFarm('all'); }}>Show all orders</Button> : undefined} />
      ) : (
        <ul className="space-y-3">
          {visible.slice(0, limit).map((o, i) => (
            <motion.li
              key={o.id}
              initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.03 }}
              className="rounded-3xl border border-line bg-white p-4 shadow-soft"
            >
              <div className="grid items-center gap-3 md:grid-cols-[auto_1.3fr_1fr_auto_auto]">
                <button onClick={() => setOpenId(o.id)} className="flex min-h-14 -space-x-3 text-left" aria-label={`Open order ${o.code}`}>
                  {o.items.slice(0, 3).map((it) => {
                    const p = byId.get(it.productId);
                    return <SmartImage key={it.productId} src={p?.image} alt={p?.name ?? 'Item'} className="h-14 w-14 rounded-2xl text-xl ring-2 ring-white" />;
                  })}
                </button>
                <button onClick={() => setOpenId(o.id)} className="min-w-0 text-left">
                  <p className="break-words font-display text-lg font-extrabold">{o.code}{!farmId && <span className="ml-2 text-[15px] font-semibold text-leaf">{farmName.get(o.supplierId)}</span>}</p>
                  <p className="truncate text-ink-soft">{customerLabel(o, me.role, me.roleScope)} · {o.area} · {TIER_STYLE[(o.mode as Tier)]?.label ?? 'Retail'}</p>
                  <p className="text-sm text-ink-mute">{timeAgo(o.placedAt)}</p>
                </button>
                <p className="hidden text-ink-soft md:block">{o.items.length} item{o.items.length === 1 ? '' : 's'}: {o.items.map((it) => byId.get(it.productId)?.name).filter(Boolean).slice(0, 2).join(', ')}{o.items.length > 2 ? '…' : ''}</p>
                <div className="flex items-center justify-between gap-3 md:block md:text-right">
                  <p className="font-extrabold">{formatPrice(orderTotal(o))}</p>
                  <StatusPill status={o.status} className="md:mt-1" />
                </div>
                <ActionButtons o={o} />
              </div>
            </motion.li>
          ))}
        </ul>
      )}

      {visible.length > limit && (
        <div className="mt-5 text-center"><Button variant="soft" onClick={() => setLimit((l) => l + 15)}>Show more orders</Button></div>
      )}

      <Drawer open={!!open} onClose={() => { setOpenId(null); setEditingItems(false); setPickedItems([]); }} title={open ? `Order ${open.code}` : 'Order'}>
        {open && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusPill status={open.status} />
              <p className="break-words text-right text-ink-mute">{timeAgo(open.placedAt)}</p>
            </div>
            <div className="overflow-x-auto rounded-3xl bg-white p-5 shadow-soft"><div className="min-w-[288px]"><Pipeline status={open.status} /></div></div>

            <div className="grid grid-cols-1 gap-3 text-[15px] min-[400px]:grid-cols-2">
              <div className="rounded-2xl bg-white p-4"><p className="text-ink-mute">Customer</p><p className="font-bold">{customerLabel(open, me.role, me.roleScope)}</p></div>
              <div className="rounded-2xl bg-white p-4"><p className="text-ink-mute">Delivery area</p><p className="font-bold">{open.area}</p></div>
              <div className="rounded-2xl bg-white p-4"><p className="text-ink-mute">Phone</p><p className={cn('font-bold', isFarmRole(me.role, me.roleScope) && 'text-ink-mute')}>{customerPhone(open, me.role, me.roleScope)}</p></div>
              <div className="rounded-2xl bg-white p-4"><p className="text-ink-mute">Shopping mode</p><p className="font-bold">{TIER_STYLE[(open.mode as Tier)]?.label ?? 'Retail'}</p></div>
              <div className="rounded-2xl bg-white p-4"><p className="text-ink-mute">Delivery timeframe</p><p className="font-bold">{open.deliveryWindow === 'morning' ? 'Morning (07:00–10:00)' : open.deliveryWindow === 'evening' ? 'Evening (15:00–18:00)' : open.deliveryWindow === 'custom' ? `Custom: ${customSlotLabel(open.requestedDeliveryAt)}` : open.deliveryWindow === 'emergency' ? (open.requestedDeliveryAt ? `Emergency at ${customSlotLabel(open.requestedDeliveryAt)}, handle with care` : 'Emergency, as soon as packed, handle with care') : `Within ${open.deliveryWindow ?? '24h'}`}</p></div>
              {open.deliveryNote && <div className="rounded-2xl bg-white p-4 sm:col-span-2"><p className="text-ink-mute">Note for the rider</p><p className="font-bold">{open.deliveryNote}</p></div>}
              <div className="rounded-2xl bg-white p-4"><p className="text-ink-mute">Payment</p><p className="font-bold">{open.paymentMethod === 'cash_on_delivery' ? 'Payment on delivery' : 'Paid online'}</p></div>
            </div>

            {!isFarmRole(me.role, me.roleScope) && (open.destination || open.shopperPin || open.discount) ? (
              <OrderPlaces order={open} />
            ) : null}
            {!isFarmRole(me.role, me.roleScope) && open.destination && open.status !== 'delivered' && open.status !== 'cancelled' && (
              <DeliveryGuide destination={open.destination} name={open.customerName} directions={open.deliveryNote} />
            )}
            {!isFarmRole(me.role, me.roleScope) && <CustomerContact supplierOrderId={open.id} phone={open.customerPhone} name={open.customerName} />}
            {isFarmRole(me.role, me.roleScope) && (
              <p className="flex items-start gap-3 rounded-2xl bg-sun-soft p-4 text-[15px] text-ink-soft">
                <Lock size={18} className="mt-0.5 shrink-0 text-sun-deep" />
                To protect customers, farms only see a first name and the delivery area. The driver has the phone number.
              </p>
            )}

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="font-display text-lg font-extrabold">What to pack</h3>
                {canEditItems(open) && (
                  <button type="button" onClick={() => { setEditingItems((value) => !value); setPickedItems([]); }} aria-pressed={editingItems} className="rounded-full border border-line bg-white px-3.5 py-1.5 text-sm font-extrabold hover:border-brand">
                    {editingItems ? 'Done' : 'Edit items'}
                  </button>
                )}
              </div>
              <ul className="divide-y divide-line rounded-3xl bg-white px-4">
                {open.items.map((it) => {
                  const p = byId.get(it.productId);
                  const picked = Boolean(it.id && pickedItems.includes(it.id));
                  const toggle = () => it.id && setPickedItems((current) => current.includes(it.id!) ? current.filter((value) => value !== it.id) : current.length + 1 >= open.items.length ? current : [...current, it.id!]);
                  return (
                    <li key={it.id ?? it.productId} onClick={editingItems ? toggle : undefined} className={cn('flex items-center gap-3 py-3 transition-colors', editingItems && '-mx-4 cursor-pointer px-4 hover:bg-[#FFF3F2]', picked && 'bg-[#FDECEA]')}>
                      {editingItems && (
                        <span role="checkbox" aria-checked={picked} aria-label={`Remove ${p?.name ?? 'item'}`} className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition', picked ? 'border-[#C62828] bg-[#C62828]' : 'border-ink/25 bg-white')}>
                          {picked && <span className="h-0.5 w-3 rounded bg-white" />}
                        </span>
                      )}
                      <SmartImage src={p?.image} alt={p?.name ?? 'Item'} className="h-14 w-14 shrink-0 rounded-2xl text-xl" />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold">{p?.name ?? 'Item'}</p>
                        <p className="text-sm text-ink-mute">{formatNum(it.qty)} {p?.unit} at {formatPrice(it.unitPrice)}</p>
                      </div>
                      <p className="break-words text-right font-extrabold">{formatPrice(it.qty * it.unitPrice)}</p>
                    </li>
                  );
                })}
                <li className="flex items-center justify-between py-3 font-display text-lg font-extrabold">
                  <span>Total</span><span>{formatPrice(orderTotal(open))}</span>
                </li>
              </ul>
              {editingItems && (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-ink-mute">Tap the items the customer no longer wants. One item must stay; to drop everything, cancel the order.</p>
                  <button type="button" disabled={!pickedItems.length || removingItems} onClick={() => { void removeItems(open); }}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[#C62828]/50 bg-white px-5 font-extrabold text-[#B3261E] transition hover:bg-[#C62828] hover:text-white active:bg-[#B3261E] active:text-white disabled:opacity-40 disabled:hover:bg-white disabled:hover:text-[#B3261E]">
                    {removingItems ? 'Removing…' : pickedItems.length ? `Remove ${pickedItems.length} item${pickedItems.length === 1 ? '' : 's'}` : 'Choose items to remove'}
                  </button>
                </div>
              )}
            </div>
            <ActionButtons o={open} size="md" />
          </div>
        )}
      </Drawer>

      <Modal open={addingOrder} onClose={() => { if (!savingOrder) setAddingOrder(false); }} title="Add an order for a customer" wide>
        <div className="space-y-6">
          <section aria-labelledby="add-order-customer" className="space-y-3">
            <StepTitle id="add-order-customer" n={1} title="Customer" hint="Who is ordering. With an email the order also appears in their Saplaya account." />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Full name"><Input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="e.g. Amina Juma" autoComplete="off" /></Field>
              <Field label="Phone"><Input type="tel" value={customerPhoneInput} onChange={(event) => setCustomerPhoneInput(event.target.value)} placeholder="+255 7.." autoComplete="off" /></Field>
              <div className="sm:col-span-2">
                <Field label="Email (optional)"><Input type="email" value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} placeholder="customer@example.com" autoComplete="off" /></Field>
              </div>
            </div>
          </section>

          <section aria-labelledby="add-order-products" className="space-y-3">
            <StepTitle id="add-order-products" n={2} title="Products" hint="Each item is priced by its own quantity: retail, wholesale, bulk or mega-bulk." />
            <div className="relative">
              <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-mute" />
              <Input value={orderQuery} onChange={(event) => setOrderQuery(event.target.value)} placeholder="Search product or category" className="pl-10" aria-label="Search products" />
            </div>
            <ul className="max-h-80 space-y-2 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-milk p-2" aria-label="Available products">
              {orderProductOptions.length === 0 ? (
                <li className="p-5 text-center text-sm text-ink-mute">No available products match your search.</li>
              ) : orderProductOptions.map((product) => {
                const qty = orderItems[product.id] ?? 0;
                const max = Math.min(10000, product.stock);
                const tier = tierFor(qty, product.wholesaleMinQty);
                const unitPrice = qty > 0 ? tierPrice(product, tier) : product.retailPrice;
                return (
                  <li key={product.id} className={cn('grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 rounded-xl border p-2 sm:grid-cols-[3rem_minmax(0,1fr)_auto]', qty > 0 ? 'border-leaf bg-leaf-soft' : 'border-transparent bg-white')}>
                    <SmartImage src={product.image} alt={product.name} sizes="48px" className="h-12 w-12 rounded-xl" />
                    <div className="min-w-0">
                      <p className="truncate font-extrabold">{product.name}</p>
                      <p className="truncate text-sm text-ink-mute">
                        {formatPrice(unitPrice)} / {product.unit} · {formatNum(product.stock)} in stock{!farmId && farmName.get(product.supplierId) ? ` · ${farmName.get(product.supplierId)}` : ''}
                      </p>
                      {qty > 0 && (
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm font-bold text-leaf-deep">
                          <span className="rounded-full px-2 py-0.5 text-xs font-extrabold" style={{ backgroundColor: TIER_STYLE[tier].bg, color: TIER_STYLE[tier].fg }}>{TIER_STYLE[tier].label}</span>
                          {formatPrice(Math.round(unitPrice * qty))}
                        </p>
                      )}
                      {qty === 0 && product.wholesaleMinQty > 1 && product.wholesalePrice < product.retailPrice && (
                        <p className="text-xs text-ink-mute">Wholesale {formatPrice(product.wholesalePrice)} from {formatNum(product.wholesaleMinQty)} {product.unit}</p>
                      )}
                    </div>
                    <div className="col-span-2 flex items-center justify-end gap-1.5 sm:col-span-1">
                      <button type="button" onClick={() => setQty(product.id, qty - 1, max)} disabled={qty <= 0} aria-label={`One less ${product.name}`} className="grid h-11 w-11 place-items-center rounded-xl border-2 border-line bg-white text-ink-soft disabled:opacity-40"><Minus size={18} /></button>
                      <input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={max}
                        step="any"
                        value={qty || ''}
                        placeholder="0"
                        onChange={(event) => setQty(product.id, Number(event.target.value) || 0, max)}
                        className="h-11 w-20 rounded-xl border-2 border-line bg-white text-center text-[16px] font-bold focus:border-sprout focus:outline-none"
                        aria-label={`Quantity of ${product.name} in ${product.unit}`}
                      />
                      <button type="button" onClick={() => setQty(product.id, qty + 1, max)} disabled={qty >= max} aria-label={`One more ${product.name}`} className="grid h-11 w-11 place-items-center rounded-xl bg-leaf text-white disabled:opacity-40"><Plus size={18} /></button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="add-order-delivery" className="space-y-3">
            <StepTitle id="add-order-delivery" n={3} title="Delivery" hint={bulkOrder ? 'This order has bulk quantities, so it is delivered within a timeframe.' : 'Everyday orders go out in the morning or evening run.'} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={bulkOrder ? 'Delivery timeframe' : 'Delivery time'}>
                <Select value={deliveryWindow} onChange={(event) => setDeliveryWindow(event.target.value)}>
                  {windowChoices.map((value) => <option key={value} value={value}>{WINDOW_LABEL[value] ?? value}</option>)}
                </Select>
              </Field>
              <Field label="Address (optional)"><Input value={deliveryAddress} onChange={(event) => setDeliveryAddress(event.target.value)} placeholder="Street, area or landmark" /></Field>
            </div>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-bold text-ink">
              <input type="checkbox" checked={someoneElse} onChange={(event) => { setSomeoneElse(event.target.checked); if (!event.target.checked) { setRecipientName(''); setRecipientPhone(''); } }} className="h-5 w-5 accent-[#2E7D32]" />
              Someone else receives it
            </label>
            {someoneElse && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Recipient name"><Input value={recipientName} onChange={(event) => setRecipientName(event.target.value)} placeholder="Name" /></Field>
                <Field label="Recipient phone" hint="With country code, e.g. +255712345678"><Input type="tel" value={recipientPhone} onChange={(event) => setRecipientPhone(event.target.value)} placeholder="+255..." /></Field>
              </div>
            )}
          </section>

          <div className="sticky -bottom-5 -mx-5 -mb-5 space-y-3 border-t border-line bg-white/95 px-5 pb-5 pt-4 backdrop-blur sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6">
            {chosenLines.length > 0 ? (
              <div className="space-y-1.5 text-[15px]" aria-live="polite">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-ink">{chosenLines.length} item{chosenLines.length === 1 ? '' : 's'}</span>
                  {orderTiers.map((tier) => <span key={tier} className="rounded-full px-2 py-0.5 text-xs font-extrabold" style={{ backgroundColor: TIER_STYLE[tier].bg, color: TIER_STYLE[tier].fg }}>{TIER_STYLE[tier].label}</span>)}
                  {orderTiers.length > 1 && <span className="text-sm text-ink-mute">Mixed basket</span>}
                </div>
                <div className="flex justify-between text-ink-soft"><span>Items</span><span>{formatPrice(quote?.subtotal ?? localSubtotal)}</span></div>
                <div className="flex justify-between text-ink-soft"><span>Delivery</span><span>{quoteBusy ? 'Checking…' : quote?.delivery_fee == null ? '—' : quote.delivery_fee === 0 ? 'Free' : formatPrice(quote.delivery_fee)}</span></div>
                <div className="flex justify-between font-display text-lg font-extrabold"><span>Total, paid on delivery</span><span>{quote?.total != null ? formatPrice(quote.total) : formatPrice(localSubtotal)}</span></div>
                {quoteError && <p className="text-sm font-semibold text-[#C62828]">{quoteError}</p>}
              </div>
            ) : (
              <p className="text-[15px] text-ink-mute">Add at least one product to see the total.</p>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" disabled={savingOrder} onClick={() => setAddingOrder(false)}>Cancel</Button>
              <Button disabled={savingOrder || chosenLines.length === 0 || Boolean(quoteError)} onClick={() => void saveNewOrder()}>
                {savingOrder ? 'Creating order…' : 'Create order'}
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <Modal open={!!cancelling} onClose={() => { if (!busyOrderId) setCancelId(null); }} title="Cancel this order?">
        {cancelling && (
          <div className="space-y-4">
            <p className="text-lg text-ink-soft">
              Order <b className="text-ink">{cancelling.code}</b> will be cancelled and the customer is told. The items go back into your stock.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" disabled={busyOrderId !== null} onClick={() => setCancelId(null)}>Keep order</Button>
              <Button variant="danger" disabled={busyOrderId !== null} onClick={() => { void cancelOrder(); }}>{busyOrderId ? 'Cancelling…' : 'Yes, cancel it'}</Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

export default function OrdersPage() {
  return (
    <Guarded perm="orders.view">
      <Orders />
    </Guarded>
  );
}
