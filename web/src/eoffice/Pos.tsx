'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Banknote, CreditCard, Landmark, Minus, NotebookPen, PackagePlus, Plus, Printer, Search, Smartphone, Trash2, UserRound, Wallet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/format';
import { qtyText, send, tzs, useCached, type Hub, type Me } from './api';
import s from './eoffice.module.css';
import { Btn, Card, Chip, Empty, Field, inputClass, Notice, Rolling, Seg, Sheet, Title, ease } from './ui';

type CatalogEntry = { id: string; name: string; category: string; unit: string; retail_price: number; grade: string | null };
type Line = { key: string; catalog_product_id: string | null; name: string; unit: string; grade: string | null; qty: number; unit_price: number };
type Method = 'cash' | 'mobile_money' | 'card' | 'bank' | 'credit';
type Kind = 'cash_in' | 'cash_out' | 'expense' | 'stock_in' | 'wastage' | 'note';
type Today = {
  today: string;
  sales: { id: string; code: string; status: string; customer_name: string; subtotal: number; payment_method: Method | null; created_at: string; created_by_name: string }[];
  activities: { id: string; kind: Kind; amount: number | null; note: string; payment_method: Method | null; created_at: string; created_by_name: string }[];
  totals: { sales: number; count: number; by_method: Record<string, number>; cash: { drawer: number; cash_in: number; cash_out: number; expenses: number } };
};
type Receipt = { code: string | null; lines: Line[]; total: number; method: Method; received: number | null; customer: string; at: string; offline: boolean };

const METHODS: { value: Method; label: string; icon: typeof Banknote }[] = [
  { value: 'cash', label: 'Cash', icon: Banknote },
  { value: 'mobile_money', label: 'Mobile money', icon: Smartphone },
  { value: 'card', label: 'Card', icon: CreditCard },
  { value: 'bank', label: 'Bank', icon: Landmark },
  { value: 'credit', label: 'On credit', icon: UserRound },
];
const KINDS: { value: Kind; label: string; money: boolean }[] = [
  { value: 'cash_in', label: 'Cash in', money: true },
  { value: 'cash_out', label: 'Cash out', money: true },
  { value: 'expense', label: 'Expense', money: true },
  { value: 'stock_in', label: 'Stock received', money: false },
  { value: 'wastage', label: 'Wastage', money: false },
  { value: 'note', label: 'Note', money: false },
];
const KIND_LABEL = Object.fromEntries(KINDS.map((kind) => [kind.value, kind.label])) as Record<Kind, string>;
const METHOD_LABEL = Object.fromEntries(METHODS.map((method) => [method.value, method.label])) as Record<Method, string>;
const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const lineTotal = (line: Line) => Math.max(0, Math.round(line.qty * line.unit_price));

/** Point of sale for walk-in customers at a mall or store. Works offline: sales wait on the device and send later. */
export function Pos({ me, hub }: { me: Me; hub: Hub }) {
  const catalog = useCached<{ items: CatalogEntry[] }>('/eoffice/catalog');
  const [refresh, setRefresh] = useState(0);
  const today = useCached<Today>(`/eoffice/pos/today?hub_id=${hub.id}`, refresh);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [method, setMethod] = useState<Method>('cash');
  const [received, setReceived] = useState('');
  const [customer, setCustomer] = useState({ name: '', phone: '' });
  const [showCustomer, setShowCustomer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [custom, setCustom] = useState(false);
  const [logging, setLogging] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  const items = useMemo(() => catalog.data?.items ?? [], [catalog.data]);
  const categories = useMemo(() => [...new Set(items.map((item) => item.category))].sort(), [items]);
  const found = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((item) => (!category || item.category === category) && words.every((word) => `${item.name} ${item.grade ?? ''}`.toLowerCase().includes(word))).slice(0, 60);
  }, [items, query, category]);
  const total = lines.reduce((sum, line) => sum + lineTotal(line), 0);
  const change = method === 'cash' && received ? Number(received) - total : null;
  const count = lines.length;

  useEffect(() => { if (!count) setCartOpen(false); }, [count]);

  const add = (item: CatalogEntry) => {
    setLines((current) => {
      const existing = current.find((line) => line.catalog_product_id === item.id);
      if (existing) return current.map((line) => (line === existing ? { ...line, qty: line.qty + 1 } : line));
      return [...current, { key: newKey(), catalog_product_id: item.id, name: item.name, unit: item.unit, grade: item.grade, qty: 1, unit_price: item.retail_price }];
    });
    if (typeof navigator !== 'undefined') navigator.vibrate?.(8);
  };
  const update = (key: string, patch: Partial<Line>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  const remove = (key: string) => setLines((current) => current.filter((line) => line.key !== key));

  const charge = async () => {
    setError('');
    if (!lines.length) return;
    if (lines.some((line) => !(line.qty > 0) || lineTotal(line) < 1)) { setError('Each item needs a quantity and a price.'); return; }
    if (method === 'credit' && (!customer.name.trim() || !customer.phone.trim())) { setShowCustomer(true); setError('A sale on credit needs the customer’s name and phone number.'); return; }
    if (change !== null && change < 0) { setError(`Received is ${tzs(-change)} short.`); return; }
    setBusy(true);
    const offlineId = `pos-${newKey()}`;
    try {
      const result = await send<{ sale: { code: string } }>(`Store sale ${tzs(total)}`, '/eoffice/pos/sales', 'POST', {
        hub_id: hub.id, payment_method: method, offline_id: offlineId,
        customer: { name: customer.name.trim() || undefined, phone: customer.phone.trim() || undefined },
        lines: lines.map((line) => ({ catalog_product_id: line.catalog_product_id, name: line.name, unit: line.unit, grade: line.grade, qty: line.qty, unit_price: line.unit_price, line_total: lineTotal(line) })),
      });
      setReceipt({
        code: result.sent ? result.data.sale.code : null, lines, total, method, received: change !== null ? Number(received) : null,
        customer: customer.name.trim(), at: new Date().toISOString(), offline: !result.sent,
      });
      setLines([]); setReceived(''); setCustomer({ name: '', phone: '' }); setShowCustomer(false); setMethod('cash'); setCartOpen(false);
      setRefresh((value) => value + 1);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cart = (
    <div className="space-y-3">
      <AnimatePresence initial={false}>
        {lines.map((line) => (
          <motion.div key={line.key} layout initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24, height: 0 }} transition={{ duration: 0.25, ease }} className="rounded-[14px] border border-[#13201A]/10 bg-white p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 font-extrabold leading-tight">{line.name}{line.grade ? <span className="font-semibold text-[#3D4A42]"> · {line.grade}</span> : null}</p>
              <button type="button" onClick={() => remove(line.key)} aria-label={`Remove ${line.name}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#B3261E] hover:bg-[#FCEEEE]"><Trash2 size={17} /></button>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className="flex items-center rounded-full border border-[#13201A]/15">
                <button type="button" aria-label="Less" onClick={() => update(line.key, { qty: Math.max(0, +(line.qty - 1).toFixed(3)) })} className="grid h-10 w-10 place-items-center"><Minus size={16} /></button>
                <input inputMode="decimal" aria-label={`Quantity of ${line.name}`} className="w-14 bg-transparent text-center font-extrabold outline-none" value={qtyText(line.qty)} onChange={(event) => update(line.key, { qty: Number(event.target.value.replace(',', '.')) || 0 })} />
                <button type="button" aria-label="More" onClick={() => update(line.key, { qty: +(line.qty + 1).toFixed(3) })} className="grid h-10 w-10 place-items-center"><Plus size={16} /></button>
              </div>
              <span className="text-[13px] text-[#3D4A42]">{line.unit} ×</span>
              <input inputMode="numeric" aria-label={`Price of ${line.name}`} className="w-24 rounded-[10px] border border-[#13201A]/12 px-2 py-1.5 text-right font-bold" value={line.unit_price} onChange={(event) => update(line.key, { unit_price: Math.max(0, Math.round(Number(event.target.value.replace(/\D/g, '')) || 0)) })} />
              <span className="ml-auto font-extrabold">{tzs(lineTotal(line))}</span>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
      {!lines.length && <p className="rounded-[14px] border border-dashed border-[#13201A]/20 px-4 py-6 text-center text-[15px] text-[#3D4A42]">Tap items to start a sale.</p>}
      <button type="button" onClick={() => setCustom(true)} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[12px] text-[14px] font-bold text-[#1B5E20] hover:bg-[#E8F5E9]"><PackagePlus size={17} /> Item not in the list</button>

      {lines.length > 0 && (
        <>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Payment">
            {METHODS.map((item) => {
              const Icon = item.icon;
              const active = method === item.value;
              return (
                <button key={item.value} type="button" role="radio" aria-checked={active} onClick={() => setMethod(item.value)}
                  className={cn('relative flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-[14px] border text-[12px] font-extrabold transition', active ? 'border-[#2E7D32] text-white' : 'border-[#13201A]/12 bg-white text-[#13201A]')}>
                  {active && <motion.span layoutId="pos-method" className="absolute inset-0 rounded-[13px] bg-[#2E7D32]" transition={{ type: 'spring', damping: 26, stiffness: 320 }} />}
                  <Icon size={20} className="relative" /><span className="relative">{item.label}</span>
                </button>
              );
            })}
          </div>
          {method === 'cash' && (
            <Field label="Received (optional)">
              <input inputMode="numeric" className={inputClass()} value={received} onChange={(event) => setReceived(event.target.value.replace(/\D/g, ''))} placeholder={String(total)} />
            </Field>
          )}
          {change !== null && <p className={cn('text-[15px] font-extrabold', change < 0 ? 'text-[#B3261E]' : 'text-[#1B5E20]')}>{change < 0 ? `Short by ${tzs(-change)}` : `Change ${tzs(change)}`}</p>}
          <button type="button" onClick={() => setShowCustomer((value) => !value)} className="text-[14px] font-bold text-[#1B5E20] underline">{showCustomer ? 'Hide customer' : 'Add customer (optional)'}</button>
          {showCustomer && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Name"><input className={inputClass()} value={customer.name} onChange={(event) => setCustomer({ ...customer, name: event.target.value })} /></Field>
              <Field label="Phone"><input inputMode="tel" className={inputClass()} value={customer.phone} onChange={(event) => setCustomer({ ...customer, phone: event.target.value })} /></Field>
            </div>
          )}
          {error && <Notice tone="red">{error}</Notice>}
          <Btn className="w-full !min-h-[60px] text-[18px]" busy={busy} onClick={charge}>Charge {tzs(total)}</Btn>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      <Title kicker={`${hub.name} · Point of sale`} aside={<Btn tone="ghost" className="!min-h-[44px] text-[14px]" onClick={() => setLogging(true)}><NotebookPen size={16} /> Record</Btn>}>Store</Title>

      <TodayStrip data={today.data} />

      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <div className="space-y-3">
          <label className="relative block">
            <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#3D4A42]" aria-hidden />
            <input className={cn(inputClass(), 'pl-10')} placeholder="Find an item" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Find an item" />
          </label>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {['', ...categories].map((name) => (
              <button key={name || 'all'} type="button" onClick={() => setCategory(name)} className={cn('min-h-[38px] shrink-0 rounded-full border px-3.5 text-[13px] font-bold', category === name ? 'border-[#13201A] bg-[#13201A] text-[#FFD54F]' : 'border-[#13201A]/15 bg-white')}>{name || 'All'}</button>
            ))}
          </div>
          {catalog.error && !items.length && <Notice tone="sun">The item list is not on this device yet. Connect once to load it, or add items by hand.</Notice>}
          {catalog.loading && !items.length && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{Array.from({ length: 6 }, (_, index) => <div key={index} className="h-24 animate-pulse rounded-[16px] bg-[#EFEBDD]" />)}</div>}
          {items.length > 0 && !found.length && <Empty title="Nothing found">Try another word, or add it by hand.</Empty>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {found.map((item, index) => {
              const inCart = lines.find((line) => line.catalog_product_id === item.id);
              return (
                <motion.button key={item.id} type="button" onClick={() => add(item)} whileTap={{ scale: 0.95 }}
                  initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease, delay: Math.min(index, 12) * 0.02 }}
                  className={cn('relative flex min-h-[96px] flex-col justify-between rounded-[16px] border bg-white p-3 text-left transition', inCart ? 'border-[#2E7D32] shadow-[0_0_0_2px_rgba(46,125,50,0.18)]' : 'border-[#13201A]/10 hover:border-[#2E7D32]/50')}>
                  <span className="line-clamp-2 text-[15px] font-extrabold leading-tight">{item.name}</span>
                  <span className="text-[13px] text-[#3D4A42]"><b className="text-[#13201A]">{tzs(item.retail_price)}</b> / {item.unit}</span>
                  <AnimatePresence>{inCart && (
                    <motion.span key={inCart.qty} initial={{ scale: 0.4 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="absolute -right-1.5 -top-1.5 grid h-7 min-w-7 place-items-center rounded-full bg-[#FFD54F] px-1.5 text-[13px] font-extrabold text-[#13201A]">{qtyText(inCart.qty)}</motion.span>
                  )}</AnimatePresence>
                </motion.button>
              );
            })}
          </div>
        </div>

        <aside className="hidden lg:block">
          <Card className="sticky top-6">
            <p className={cn(s.serif, 'mb-3 text-[22px] font-bold')}>This sale</p>
            {cart}
          </Card>
        </aside>
      </div>

      <TodayLists data={today.data} />

      {/* Phone: the sale sits above the tab bar */}
      <AnimatePresence>
        {count > 0 && (
          <motion.button type="button" onClick={() => setCartOpen(true)} initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }}
            className="fixed inset-x-4 bottom-[88px] z-30 mx-auto flex min-h-[60px] max-w-md items-center justify-between rounded-[18px] bg-[#13201A] px-5 text-white shadow-2xl lg:hidden">
            <span className="font-bold">{count} item{count === 1 ? '' : 's'}</span>
            <span className="text-[18px] font-extrabold text-[#FFD54F]">Charge {tzs(total)}</span>
          </motion.button>
        )}
      </AnimatePresence>
      <Sheet open={cartOpen} onClose={() => setCartOpen(false)} title="This sale">{cart}</Sheet>

      <CustomItem open={custom} onClose={() => setCustom(false)} onAdd={(line) => { setLines((current) => [...current, line]); setCustom(false); }} />
      <RecordActivity open={logging} onClose={() => setLogging(false)} hub={hub} onSaved={() => setRefresh((value) => value + 1)} />
      <ReceiptSheet receipt={receipt} hub={hub} me={me} onClose={() => setReceipt(null)} />
    </div>
  );
}

function TodayStrip({ data }: { data?: Today }) {
  if (!data) return null;
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Card className="!p-3"><p className="text-[11px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Sold today</p><p className={cn(s.serif, 'text-[24px] font-bold')}><Rolling value={data.totals.sales} format={(v) => tzs(v)} /></p></Card>
      <Card className="!p-3"><p className="text-[11px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Sales</p><p className={cn(s.serif, 'text-[24px] font-bold')}>{data.totals.count}</p></Card>
      <Card className="!p-3"><p className="text-[11px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Cash drawer</p><p className={cn(s.serif, 'text-[24px] font-bold text-[#1B5E20]')}><Rolling value={data.totals.cash.drawer} format={(v) => tzs(v)} /></p></Card>
      <Card className="!p-3"><p className="text-[11px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Mobile and card</p><p className={cn(s.serif, 'text-[24px] font-bold')}>{tzs((data.totals.by_method.mobile_money ?? 0) + (data.totals.by_method.card ?? 0) + (data.totals.by_method.bank ?? 0))}</p></Card>
    </div>
  );
}

function TodayLists({ data }: { data?: Today }) {
  if (!data || (!data.sales.length && !data.activities.length)) return null;
  const rows = [
    ...data.sales.map((sale) => ({ id: sale.id, at: sale.created_at, who: sale.created_by_name, title: `${sale.code} · ${sale.customer_name}`, tag: METHOD_LABEL[sale.payment_method ?? 'cash'], amount: sale.subtotal, tone: sale.status === 'cancelled' ? 'red' as const : 'green' as const })),
    ...data.activities.map((item) => ({ id: item.id, at: item.created_at, who: item.created_by_name, title: item.note, tag: KIND_LABEL[item.kind], amount: item.amount, tone: item.kind === 'cash_in' ? 'green' as const : ['cash_out', 'expense', 'wastage'].includes(item.kind) ? 'sun' as const : 'plain' as const })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <section>
      <h2 className={cn(s.serif, 'mb-2 text-[24px] font-bold')}>Today on the floor</h2>
      <Card className="!p-0">
        <ul className="divide-y divide-[#13201A]/8">
          {rows.slice(0, 40).map((row) => (
            <li key={row.id} className="flex items-center gap-3 px-4 py-3">
              <span className="w-12 shrink-0 text-[13px] font-bold text-[#3D4A42]">{new Date(row.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' })}</span>
              <span className="min-w-0 flex-1"><span className="block truncate font-bold">{row.title}</span><span className="text-[12px] text-[#3D4A42]">{row.who}</span></span>
              <Chip tone={row.tone}>{row.tag}</Chip>
              {row.amount != null && <span className="w-24 shrink-0 text-right font-extrabold">{tzs(row.amount)}</span>}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

function CustomItem({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (line: Line) => void }) {
  const [form, setForm] = useState({ name: '', unit: 'piece', qty: '1', price: '' });
  useEffect(() => { if (open) setForm({ name: '', unit: 'piece', qty: '1', price: '' }); }, [open]);
  const ready = form.name.trim().length > 0 && Number(form.qty) > 0 && Number(form.price) > 0;
  return (
    <Sheet open={open} onClose={onClose} title="Add an item">
      <div className="space-y-3">
        <Field label="Item"><input className={inputClass()} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} autoFocus /></Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Quantity"><input inputMode="decimal" className={inputClass()} value={form.qty} onChange={(event) => setForm({ ...form, qty: event.target.value })} /></Field>
          <Field label="Unit"><input className={inputClass()} value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} /></Field>
          <Field label="Price each"><input inputMode="numeric" className={inputClass()} value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value.replace(/\D/g, '') })} /></Field>
        </div>
        <Btn className="w-full" disabled={!ready} onClick={() => onAdd({ key: newKey(), catalog_product_id: null, name: form.name.trim().slice(0, 120), unit: form.unit.trim().slice(0, 20) || 'piece', grade: null, qty: Number(form.qty.replace(',', '.')), unit_price: Number(form.price) })}>Add to sale</Btn>
      </div>
    </Sheet>
  );
}

function RecordActivity({ open, onClose, hub, onSaved }: { open: boolean; onClose: () => void; hub: Hub; onSaved: () => void }) {
  const [kind, setKind] = useState<Kind>('expense');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('cash');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'green' | 'red' | 'sun'; text: string } | null>(null);
  const money = KINDS.find((item) => item.value === kind)?.money ?? false;
  useEffect(() => { if (open) { setAmount(''); setNote(''); setMessage(null); } }, [open]);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await send(`${KIND_LABEL[kind]}${amount ? ` ${tzs(Number(amount))}` : ''}`, '/eoffice/activities', 'POST', {
        hub_id: hub.id, kind, note: note.trim(), amount: amount ? Number(amount) : null, payment_method: money ? method : null, offline_id: `act-${newKey()}`,
      });
      setMessage(result.sent ? { tone: 'green', text: 'Recorded.' } : { tone: 'sun', text: 'Saved on this device. It will be sent when you are back online.' });
      onSaved();
      setTimeout(onClose, 650);
    } catch (caught) {
      setMessage({ tone: 'red', text: (caught as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Record on the floor">
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {KINDS.map((item) => (
            <button key={item.value} type="button" onClick={() => setKind(item.value)} aria-pressed={kind === item.value}
              className={cn('min-h-[48px] rounded-[12px] border text-[14px] font-bold transition', kind === item.value ? 'border-[#13201A] bg-[#13201A] text-[#FFD54F]' : 'border-[#13201A]/15 bg-white')}>{item.label}</button>
          ))}
        </div>
        {money && (
          <>
            <Field label="Amount (TZS)"><input inputMode="numeric" className={inputClass()} value={amount} onChange={(event) => setAmount(event.target.value.replace(/\D/g, ''))} /></Field>
            <Seg label="activity-method" value={method === 'credit' ? 'cash' : method} onChange={(value) => setMethod(value)} options={[{ value: 'cash', label: 'Cash' }, { value: 'mobile_money', label: 'Mobile' }, { value: 'bank', label: 'Bank' }]} />
          </>
        )}
        <Field label={kind === 'stock_in' ? 'What came in' : kind === 'wastage' ? 'What was thrown away' : 'Note'}>
          <textarea rows={3} className={inputClass()} value={note} onChange={(event) => setNote(event.target.value)} placeholder={kind === 'expense' ? 'Transport to the market' : kind === 'stock_in' ? '20 kg tomatoes from the morning run' : ''} />
        </Field>
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <Btn className="w-full" busy={busy} disabled={note.trim().length < 2 || (money && !Number(amount))} onClick={save}><Wallet size={18} /> Save</Btn>
      </div>
    </Sheet>
  );
}

function ReceiptSheet({ receipt, hub, me, onClose }: { receipt: Receipt | null; hub: Hub; me: Me; onClose: () => void }) {
  return (
    <Sheet open={Boolean(receipt)} onClose={onClose} title="Sale complete">
      {receipt && (
        <div className="space-y-4">
          <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', damping: 16 }} className="mx-auto max-w-[340px] rounded-[16px] border border-dashed border-[#13201A]/25 bg-white p-5 font-mono text-[13px]" id="pos-receipt">
            <p className="text-center text-[16px] font-bold">Saplaya · {hub.name}</p>
            <p className="text-center">You order, We deliver</p>
            <p className="mt-2 text-center">{new Date(receipt.at).toLocaleString('en-GB', { timeZone: 'Africa/Dar_es_Salaam' })}</p>
            <p className="text-center">{receipt.code ?? 'Saved offline'}{receipt.customer ? ` · ${receipt.customer}` : ''}</p>
            <hr className="my-3 border-dashed border-[#13201A]/25" />
            {receipt.lines.map((line) => (
              <div key={line.key} className="flex justify-between gap-2"><span>{qtyText(line.qty)} {line.unit} {line.name}</span><span>{lineTotal(line).toLocaleString('en-US')}</span></div>
            ))}
            <hr className="my-3 border-dashed border-[#13201A]/25" />
            <div className="flex justify-between text-[15px] font-bold"><span>Total</span><span>{tzs(receipt.total)}</span></div>
            <div className="flex justify-between"><span>{METHOD_LABEL[receipt.method]}</span><span>{receipt.received ? tzs(receipt.received) : ''}</span></div>
            {receipt.received ? <div className="flex justify-between"><span>Change</span><span>{tzs(receipt.received - receipt.total)}</span></div> : null}
            <p className="mt-3 text-center">Served by {me.name.split(' ')[0]}. Thank you.</p>
          </motion.div>
          {receipt.offline && <Notice tone="sun">No signal: the sale is saved on this device and will be sent automatically.</Notice>}
          <div className="grid grid-cols-2 gap-2">
            <Btn tone="ghost" onClick={() => window.print()}><Printer size={18} /> Print</Btn>
            <Btn onClick={onClose}>New sale</Btn>
          </div>
        </div>
      )}
    </Sheet>
  );
}
