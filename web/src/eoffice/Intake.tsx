'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Camera, ClipboardPaste, Minus, PenLine, Plus, Search, Send, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/format';
import { api, ApiError, OfflineError, qtyText, tzs, useCached, type Hub, type Me } from './api';
import s from './eoffice.module.css';
import { Btn, Card, Chip, Field, inputClass, Notice, Seg, Title, ease, listItem } from './ui';

type CatalogEntry = { id: string; name: string; category: string; unit: string; retail_price: number; min_order_qty: number; grade: string | null };
type DraftLine = {
  raw: string; name: string; unit: string; grade: string | null; qty: number | null; budget_tzs: number | null;
  catalog_product_id: string | null; category: string; unit_price: number | null; line_total: number | null;
  micro: boolean; off_catalog: boolean; flags: string[];
};
type Draft = {
  customer: { name: string | null; phone: string | null; area: string | null; address: string | null };
  delivery: { date: string | null; window: 'morning' | 'evening' | null };
  notes: string | null; lines: DraftLine[]; missing: string[]; questions: { field: string; question: string }[];
};
type Line = {
  key: string; raw?: string; catalog_product_id: string | null; name: string; unit: string; grade: string | null;
  qty: string; unit_price: string; line_total: string; totalTouched: boolean; min_order_qty: number; flags: string[];
};
type Saved = { quote: { id: string; code: string; status: string; subtotal: number; delivery_fee: number; customer_name: string; customer_phone: string; delivery_date: string; delivery_window: string; lines: { name: string; qty: number; unit: string; line_total: number }[] } };

const FLAG_TEXT: Record<string, string> = {
  quantity: 'Check quantity', unit: 'Check unit', off_catalog: 'Not in catalog', unit_differs: 'Unit differs', below_100: 'Under 100 TZS', price: 'Set a price',
};
let keySeq = 0;
const newKey = () => `l${++keySeq}`;

function fromDraft(line: DraftLine, catalog: CatalogEntry[]): Line {
  const entry = catalog.find((item) => item.id === line.catalog_product_id);
  return {
    key: newKey(), raw: line.raw, catalog_product_id: line.catalog_product_id, name: line.name, unit: line.unit, grade: line.grade,
    qty: line.qty === null ? '' : qtyText(line.qty), unit_price: line.unit_price === null ? '' : String(line.unit_price),
    line_total: line.line_total === null ? '' : String(line.line_total), totalTouched: line.budget_tzs !== null && line.qty !== null,
    min_order_qty: entry?.min_order_qty ?? 0, flags: line.flags,
  };
}

async function shrinkPhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL('image/jpeg', 0.84);
  return { media_type: 'image/jpeg' as const, data: url.slice(url.indexOf(',') + 1), preview: url };
}

function tomorrow(today: string) {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function Intake({ me, hub }: { me: Me; hub: Hub }) {
  const catalogState = useCached<{ items: CatalogEntry[] }>('/eoffice/catalog');
  const catalog = useMemo(() => catalogState.data?.items ?? [], [catalogState.data]);
  const [mode, setMode] = useState<'paste' | 'photo' | 'hand'>('paste');
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ media_type: 'image/jpeg'; data: string; preview: string } | null>(null);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', email: '', area: '', address: '', date: tomorrow(me.today), window: 'morning' as 'morning' | 'evening', fee: String(hub.default_delivery_fee), notes: '' });
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Saved['quote'] | null>(null);
  const [extraction, setExtraction] = useState<unknown>(null);
  const [search, setSearch] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const editing = draft !== null || mode === 'hand';
  const missing = new Set(draft?.missing ?? []);

  const read = async () => {
    setError('');
    setReading(true);
    try {
      const result = await api<{ draft: Draft; extraction: unknown; delivery_fee: number }>('/eoffice/intake', {
        method: 'POST', body: { hub_id: hub.id, ...(text.trim() ? { text } : {}), ...(photo ? { image: { media_type: photo.media_type, data: photo.data } } : {}) },
      });
      const d = result.draft;
      setDraft(d);
      setExtraction(result.extraction);
      setForm((current) => ({
        ...current,
        name: d.customer.name ?? '', phone: d.customer.phone ?? '', area: d.customer.area ?? '', address: d.customer.address ?? '',
        date: d.delivery.date && d.delivery.date >= me.today ? d.delivery.date : current.date,
        window: d.delivery.window ?? current.window, notes: d.notes ?? '', fee: String(result.delivery_fee),
      }));
      setLines(d.lines.map((line) => fromDraft(line, catalog)));
    } catch (caught) {
      setError(caught instanceof OfflineError ? 'Smart intake needs a connection. Enter the order by hand, or try again when you have signal.' : (caught as Error).message);
    } finally {
      setReading(false);
    }
  };

  const update = (key: string, patch: Partial<Line>) => setLines((current) => current.map((line) => {
    if (line.key !== key) return line;
    const next = { ...line, ...patch };
    if (!next.totalTouched && ('qty' in patch || 'unit_price' in patch)) {
      const qty = Number(next.qty); const price = Number(next.unit_price);
      next.line_total = qty > 0 && price >= 0 && next.unit_price !== '' ? String(Math.round(qty * price)) : '';
    }
    return next;
  }));

  const addFromCatalog = (entry: CatalogEntry) => {
    setLines((current) => [...current, {
      key: newKey(), catalog_product_id: entry.id, name: entry.name, unit: entry.unit, grade: entry.grade, qty: '1',
      unit_price: String(entry.retail_price), line_total: String(entry.retail_price), totalTouched: false, min_order_qty: entry.min_order_qty, flags: [],
    }]);
    setSearch('');
  };
  const addOffCatalog = () => {
    setLines((current) => [...current, { key: newKey(), catalog_product_id: null, name: search.trim(), unit: 'piece', grade: null, qty: '1', unit_price: '', line_total: '', totalTouched: false, min_order_qty: 0, flags: ['off_catalog', 'price'] }]);
    setSearch('');
  };
  const matches = search.trim().length >= 2
    ? catalog.filter((entry) => `${entry.name} ${entry.grade ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 6)
    : [];

  const subtotal = lines.reduce((sum, line) => sum + (Number(line.line_total) || 0), 0);
  const problems: string[] = [];
  if (form.name.trim().length < 2) problems.push('customer name');
  if (form.phone.replace(/\D/g, '').length < 7) problems.push('phone number');
  if (form.area.trim().length < 2) problems.push('delivery area');
  if (!lines.length) problems.push('at least one item');
  lines.forEach((line, index) => {
    if (!(Number(line.qty) > 0)) problems.push(`quantity on line ${index + 1}`);
    if (!(Number(line.line_total) >= 100)) problems.push(`a total of at least 100 TZS on line ${index + 1}`);
    if (!line.name.trim() || !line.unit.trim()) problems.push(`name and unit on line ${index + 1}`);
  });

  const save = async (accept: boolean) => {
    if (problems.length) { setError(`Still needed: ${problems.slice(0, 4).join(', ')}${problems.length > 4 ? '…' : ''}.`); return; }
    setError('');
    setSaving(true);
    try {
      const result = await api<Saved>('/eoffice/quotes', {
        method: 'POST',
        body: {
          hub_id: hub.id, accept,
          customer: { name: form.name.trim(), phone: form.phone.trim(), email: form.email.trim() || null, area: form.area.trim(), address: form.address.trim() || null },
          delivery: { date: form.date, window: form.window },
          delivery_fee: form.fee === '' ? null : Math.max(0, Math.round(Number(form.fee) || 0)),
          source: photo ? 'image' : draft ? 'text' : 'manual', source_text: text.trim() || null,
          ai_extraction: extraction ?? undefined, notes: form.notes.trim() || null,
          lines: lines.map((line) => ({
            catalog_product_id: line.catalog_product_id, name: line.name.trim(), unit: line.unit.trim(), grade: line.grade,
            qty: Number(line.qty), unit_price: Math.round(Number(line.unit_price) || 0), line_total: Math.round(Number(line.line_total)),
          })),
        },
      });
      setSaved(result.quote);
    } catch (caught) {
      setError(caught instanceof OfflineError ? 'No connection. Your quotation is still here; save again when you have signal.' : (caught as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    setSaved(null); setDraft(null); setMode('paste'); setText(''); setPhoto(null); setLines([]); setExtraction(null); setError('');
    setForm({ name: '', phone: '', email: '', area: '', address: '', date: tomorrow(me.today), window: 'morning', fee: String(hub.default_delivery_fee), notes: '' });
  };

  if (saved) return <SavedQuote quote={saved} onNext={reset} />;

  return (
    <div>
      <Title kicker={`${hub.name} · Smart intake`}>Take an order</Title>
      {!editing && (
        <>
          <Seg label="How the order came in" value={mode} onChange={setMode} options={[{ value: 'paste', label: 'Message' }, { value: 'photo', label: 'Photo' }, { value: 'hand', label: 'By hand' }]} />
          <AnimatePresence mode="wait">
            <motion.div key={mode} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.3, ease }} className="mt-4 space-y-3">
              {mode === 'paste' && (
                <Card>
                  <Field label="Paste the customer's message" hint="WhatsApp, SMS or shorthand in Swahili or English, e.g. “Mama Neema 0754… Kisasa, nyanya kilo 2, sukuma ya 500, kesho asubuhi”.">
                    <textarea value={text} onChange={(event) => setText(event.target.value)} rows={7} className={cn(inputClass(), 'resize-y leading-relaxed')} placeholder="Paste here" />
                  </Field>
                  <div className="mt-3 flex gap-2">
                    <Btn tone="ghost" onClick={async () => { try { setText(await navigator.clipboard.readText()); } catch { /* permission refused */ } }}><ClipboardPaste size={18} /> Paste</Btn>
                    <Btn className="flex-1" onClick={read} busy={reading} disabled={!text.trim() || !me.intake_ready}><PenLine size={18} /> Read the order</Btn>
                  </div>
                </Card>
              )}
              {mode === 'photo' && (
                <Card>
                  <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    try { setPhoto(await shrinkPhoto(file)); } catch { setError('That photo could not be opened. Try another one.'); }
                  }} />
                  {photo ? (
                    <motion.img initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} src={photo.preview} alt="The handwritten order" className="max-h-80 w-full rounded-[14px] border border-[#13201A]/15 object-contain" />
                  ) : (
                    <button type="button" onClick={() => fileRef.current?.click()} className="grid min-h-48 w-full place-items-center rounded-[14px] border-2 border-dashed border-[#2E7D32]/40 bg-[#F6FAF4] text-[#1B5E20]">
                      <span className="grid place-items-center gap-2 font-bold"><Camera size={34} /> Take or choose a photo</span>
                    </button>
                  )}
                  <Field label="Anything to add (optional)">
                    <input value={text} onChange={(event) => setText(event.target.value)} className={cn(inputClass(), 'mt-1')} placeholder="e.g. customer phone if not on the paper" />
                  </Field>
                  <div className="mt-3 flex gap-2">
                    {photo && <Btn tone="ghost" onClick={() => fileRef.current?.click()}><Camera size={18} /> Retake</Btn>}
                    <Btn className="flex-1" onClick={read} busy={reading} disabled={!photo || !me.intake_ready}><PenLine size={18} /> Read the photo</Btn>
                  </div>
                </Card>
              )}
              {!me.intake_ready && <Notice tone="sun">Smart intake is not switched on yet. Use “By hand”.</Notice>}
            </motion.div>
          </AnimatePresence>
          {reading && <ReadingRule />}
        </>
      )}

      {error && <div className="mt-3"><Notice tone="red">{error}</Notice></div>}

      {editing && (
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease }} className="mt-4 space-y-4">
          {draft && draft.questions.length > 0 && (
            <Notice tone="sun">
              <p className="mb-1 font-extrabold">Please check before saving</p>
              <ul className="list-disc space-y-0.5 pl-5 font-medium">{draft.questions.map((question) => <li key={question.field + question.question}>{question.question}</li>)}</ul>
            </Notice>
          )}
          <Card>
            <h2 className={cn(s.serif, 'mb-3 text-[24px] font-bold')}>Customer</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" missing={missing.has('customer.name')}><input className={inputClass(missing.has('customer.name') && !form.name)} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="off" /></Field>
              <Field label="Phone" missing={missing.has('customer.phone')}><input className={inputClass(missing.has('customer.phone') && !form.phone)} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" autoComplete="off" /></Field>
              <Field label="Area" missing={missing.has('customer.area')}><input className={inputClass(missing.has('customer.area') && !form.area)} value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} placeholder="e.g. Kisasa" /></Field>
              <Field label="Address or landmark"><input className={inputClass()} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
            </div>
          </Card>
          <Card>
            <h2 className={cn(s.serif, 'mb-3 text-[24px] font-bold')}>Delivery</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Day" missing={missing.has('delivery.date')}><input type="date" min={me.today} className={inputClass(missing.has('delivery.date'))} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
              <Field label="Time" missing={missing.has('delivery.window')}><Seg label="Delivery time" value={form.window} onChange={(window) => setForm({ ...form, window })} options={[{ value: 'morning', label: 'Morning' }, { value: 'evening', label: 'Evening' }]} /></Field>
              <Field label="Delivery fee (TZS)" hint="Shown apart from product margin."><input inputMode="numeric" className={inputClass()} value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value.replace(/[^\d]/g, '') })} /></Field>
            </div>
          </Card>
          <Card>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className={cn(s.serif, 'text-[24px] font-bold')}>Items</h2>
              <span className="text-[14px] font-bold text-[#3D4A42]">{lines.length} {lines.length === 1 ? 'line' : 'lines'}</span>
            </div>
            <ul className="space-y-3">
              <AnimatePresence initial={false}>
                {lines.map((line, index) => {
                  const micro = line.catalog_product_id ? Number(line.qty) > 0 && Number(line.qty) < line.min_order_qty : false;
                  const small = Number(line.line_total) > 0 && Number(line.line_total) < 1000;
                  return (
                    <motion.li key={line.key} layout custom={index} variants={listItem} initial="hidden" animate="show" exit={{ opacity: 0, x: -40, transition: { duration: 0.2 } }} className="rounded-[14px] border border-[#13201A]/12 bg-[#FCFBF7] p-3">
                      {line.raw && <p className="mb-2 text-[13px] italic text-[#3D4A42]">“{line.raw}”</p>}
                      <div className="flex gap-2">
                        <input aria-label={`Item ${index + 1} name`} className={cn(inputClass(), 'flex-1 font-bold')} value={line.name} onChange={(e) => update(line.key, { name: e.target.value })} />
                        <button type="button" aria-label={`Remove ${line.name}`} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))} className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-[14px] border border-[#B3261E]/30 text-[#B3261E]"><Trash2 size={19} /></button>
                      </div>
                      <div className="mt-2 grid grid-cols-[1.3fr_0.9fr_1fr] gap-2">
                        <div className="flex items-center rounded-[14px] border-[1.5px] border-[#13201A]/22 bg-white">
                          <button type="button" aria-label="Less" className="grid h-[49px] w-10 place-items-center" onClick={() => update(line.key, { qty: qtyText(Math.max(0, (Number(line.qty) || 0) - 1)) })}><Minus size={16} /></button>
                          <input aria-label="Quantity" inputMode="decimal" className={cn('w-full min-w-0 bg-transparent text-center text-[17px] font-bold outline-none', line.flags.includes('quantity') && !line.qty && 'bg-[#FFF6D6]')} value={line.qty} onChange={(e) => update(line.key, { qty: e.target.value.replace(/[^\d.]/g, '') })} />
                          <button type="button" aria-label="More" className="grid h-[49px] w-10 place-items-center" onClick={() => update(line.key, { qty: qtyText((Number(line.qty) || 0) + 1) })}><Plus size={16} /></button>
                        </div>
                        <input aria-label="Unit" className={inputClass(line.flags.includes('unit') && !line.unit)} value={line.unit} onChange={(e) => update(line.key, { unit: e.target.value })} />
                        <input aria-label="Price per unit (TZS)" inputMode="numeric" placeholder="Price" className={inputClass(line.flags.includes('price') && !line.unit_price)} value={line.unit_price} onChange={(e) => update(line.key, { unit_price: e.target.value.replace(/[^\d]/g, '') })} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-1.5">
                          {!line.catalog_product_id && <Chip tone="sun">Off-catalog</Chip>}
                          {(micro || small) && <Chip tone="green">Micro order</Chip>}
                          {line.flags.filter((flag) => !['off_catalog'].includes(flag)).map((flag) => <Chip key={flag}>{FLAG_TEXT[flag] ?? flag}</Chip>)}
                        </div>
                        <label className="flex items-center gap-2 text-[14px] font-bold">
                          Line total
                          <input aria-label="Line total (TZS)" inputMode="numeric" className={cn(inputClass(Number(line.line_total) < 100), '!min-h-[44px] w-32 text-right font-extrabold')} value={line.line_total} onChange={(e) => update(line.key, { line_total: e.target.value.replace(/[^\d]/g, ''), totalTouched: true })} />
                        </label>
                      </div>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
            <div className="relative mt-3">
              <Search size={18} className="pointer-events-none absolute left-4 top-[17px] text-[#3D4A42]" />
              <input className={cn(inputClass(), '!pl-11')} placeholder="Add an item: search the catalog" value={search} onChange={(e) => setSearch(e.target.value)} />
              {search.trim().length >= 2 && (
                <div className="mt-2 overflow-hidden rounded-[14px] border border-[#13201A]/15 bg-white">
                  {matches.map((entry) => (
                    <button key={entry.id} type="button" onClick={() => addFromCatalog(entry)} className="flex min-h-[52px] w-full items-center justify-between gap-3 border-b border-[#13201A]/8 px-4 text-left last:border-0 hover:bg-[#F6FAF4]">
                      <span className="font-bold">{entry.name}{entry.grade ? <span className="font-medium text-[#3D4A42]"> · {entry.grade}</span> : null}</span>
                      <span className="shrink-0 text-[14px] font-semibold text-[#3D4A42]">{tzs(entry.retail_price)}/{entry.unit}</span>
                    </button>
                  ))}
                  <button type="button" onClick={addOffCatalog} className="flex min-h-[52px] w-full items-center gap-2 px-4 text-left font-bold text-[#1B5E20] hover:bg-[#FFF8E1]">
                    <Plus size={18} /> Add “{search.trim()}” as an off-catalog item
                  </button>
                </div>
              )}
            </div>
          </Card>
          <Field label="Notes for the team"><textarea rows={2} className={inputClass()} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>

          <div className="sticky bottom-[88px] z-20">
            <Card className="!p-3">
              <div className="mb-2 flex items-baseline justify-between px-1">
                <span className="text-[14px] font-bold text-[#3D4A42]">Items {tzs(subtotal)} + delivery {tzs(Number(form.fee) || 0)}</span>
                <span className={cn(s.serif, 'text-[26px] font-bold')}>{tzs(subtotal + (Number(form.fee) || 0))}</span>
              </div>
              <div className="flex gap-2">
                <Btn tone="ghost" className="flex-1" onClick={() => save(false)} busy={saving}>Save quotation</Btn>
                <Btn className="flex-1" onClick={() => save(true)} busy={saving}>Customer agreed</Btn>
              </div>
            </Card>
          </div>
          <button type="button" className="mx-auto block min-h-[44px] text-[15px] font-bold text-[#3D4A42] underline" onClick={reset}>Start again</button>
        </motion.div>
      )}
    </div>
  );
}

function ReadingRule() {
  return (
    <div className="mt-5 overflow-hidden rounded-[14px] border border-[#13201A]/12 bg-white p-4" role="status">
      <p className={cn(s.serif, 'text-[22px] font-bold')}>Reading the order…</p>
      <div className="mt-3 space-y-2">
        {[0, 1, 2].map((row) => (
          <motion.div key={row} className="h-3 rounded-full bg-[#E3F1E4]" initial={{ scaleX: 0.15, originX: 0 }} animate={{ scaleX: [0.15, 1, 0.15] }} transition={{ duration: 1.6, repeat: Infinity, delay: row * 0.2, ease: 'easeInOut' }} />
        ))}
      </div>
    </div>
  );
}

function SavedQuote({ quote, onNext }: { quote: Saved['quote']; onNext: () => void }) {
  const message = [
    `Saplaya quotation ${quote.code}`,
    ...quote.lines.map((line) => `${line.name}: ${qtyText(Number(line.qty))} ${line.unit} = ${tzs(line.line_total)}`),
    `Delivery: ${tzs(quote.delivery_fee)}`,
    `Total: ${tzs(quote.subtotal + quote.delivery_fee)}`,
    `${quote.delivery_window === 'morning' ? 'Morning' : 'Evening'} delivery on ${quote.delivery_date}.`,
    'You order, We deliver.',
  ].join('\n');
  const phone = quote.customer_phone.replace(/\D/g, '').replace(/^0/, '255');
  return (
    <div className="pt-6 text-center">
      <motion.div
        initial={{ scale: 2.2, rotate: -24, opacity: 0 }}
        animate={{ scale: 1, rotate: -6, opacity: 1 }}
        transition={{ type: 'spring', damping: 11, stiffness: 180 }}
        className={cn(s.stamp, 'mx-auto inline-block !text-[16px] text-[#2E7D32]')}
      >
        {quote.status === 'accepted' ? 'Accepted' : 'Quoted'}
      </motion.div>
      <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35, duration: 0.5, ease }} className={cn(s.serif, 'mt-5 text-[44px] font-bold leading-none')}>{quote.code}</motion.h1>
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.55 }} className="mt-2 text-[17px] text-[#3D4A42]">
        {quote.customer_name} · {tzs(quote.subtotal + quote.delivery_fee)}
      </motion.p>
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7, ease }} className="mx-auto mt-8 grid max-w-sm gap-2">
        <a href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-[14px] bg-[#FFD54F] px-5 font-bold text-[#13201A]"><Send size={18} /> Send quotation on WhatsApp</a>
        <Btn onClick={onNext}><Plus size={18} /> Next order</Btn>
      </motion.div>
    </div>
  );
}
