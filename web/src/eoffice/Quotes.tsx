'use client';

import { motion } from 'framer-motion';
import { Download, MessageSquareText, Phone, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/format';
import { downloadCsv, qtyText, send, tzs, useCached, type Hub, type Me, type Perm } from './api';
import { MessageComposer } from './Message';
import { WhereTo } from './Where';
import s from './eoffice.module.css';
import { Btn, Chip, Empty, Field, inputClass, listItem, Notice, Seg, Sheet, Title } from './ui';

type QuoteRow = {
  id: string; code: string; status: string; customer_name: string; customer_phone: string; delivery_area: string;
  delivery_window: string; delivery_date: string; subtotal: number; delivery_fee: number; discount?: number | null; source: string; order_id?: string | null; created_at: string; created_by_name: string;
  eoffice_quote_lines?: { count: number }[];
};
type QuoteDetail = QuoteRow & { delivery_address: string | null; notes: string | null; destination?: { lat: number; lng: number } | null; directions?: string | null; lines: { id: string; name: string; unit: string; grade: string | null; qty: number; line_total: number; micro: boolean; off_catalog: boolean }[] };

export const STATUS: Record<string, { label: string; tone: 'plain' | 'green' | 'sun' | 'red' | 'ink' }> = {
  quoted: { label: 'Quoted', tone: 'plain' },
  accepted: { label: 'Accepted', tone: 'sun' },
  procuring: { label: 'At the market', tone: 'sun' },
  procured: { label: 'Bought', tone: 'green' },
  packed: { label: 'Packed', tone: 'green' },
  dispatched: { label: 'On the road', tone: 'ink' },
  delivered: { label: 'Delivered', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'red' },
};

const FILTERS = {
  open: { label: 'Open', statuses: 'quoted,accepted' },
  moving: { label: 'In progress', statuses: 'procuring,procured,packed,dispatched' },
  done: { label: 'Done', statuses: 'delivered,cancelled' },
  all: { label: 'All', statuses: '' },
};

/** The next steps a person may take on a quotation, by status and role. */
export function nextActions(status: string, perms: Perm[], source?: string) {
  const can = (perm: Perm) => perms.includes(perm);
  const actions: { to: string; label: string; tone: 'green' | 'ghost' | 'danger' | 'sun' }[] = [];
  if (status === 'quoted' && can('eoffice.intake')) actions.push({ to: 'accepted', label: 'Customer agreed', tone: 'green' });
  if ((status === 'quoted' || status === 'accepted') && can('eoffice.intake')) actions.push({ to: 'cancelled', label: 'Cancel', tone: 'danger' });
  if (status === 'procured' && can('eoffice.dispatch')) actions.push({ to: 'packed', label: 'Packed', tone: 'green' });
  // Website and app orders the farms supplied can be packed without a market run.
  if (status === 'accepted' && source === 'platform' && can('eoffice.dispatch')) actions.push({ to: 'packed', label: 'Packed (farm supplied)', tone: 'ghost' });
  if (status === 'packed' && can('eoffice.dispatch')) actions.push({ to: 'dispatched', label: 'Out for delivery', tone: 'sun' });
  if (status === 'dispatched' && can('eoffice.dispatch')) actions.push({ to: 'delivered', label: 'Delivered', tone: 'green' });
  return actions;
}

export function Quotes({ me, hub }: { me: Me; hub: Hub }) {
  const [filter, setFilter] = useState<keyof typeof FILTERS>('open');
  const [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [origin, setOrigin] = useState<'' | 'platform' | 'office'>('');
  useEffect(() => { const timer = setTimeout(() => setQ(search.trim()), 300); return () => clearTimeout(timer); }, [search]);
  const params = new URLSearchParams({ hub_id: hub.id, status: FILTERS[filter].statuses, ...(q ? { q } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), ...(origin ? { origin } : {}) });
  const list = useCached<{ quotes: QuoteRow[] }>(`/eoffice/quotes?${params}`, refresh);
  const [openId, setOpenId] = useState<string | null>(null);
  const quotes = list.data?.quotes ?? [];

  return (
    <div>
      <Title kicker={hub.name} aside={quotes.length > 0 && (
        <Btn tone="ghost" className="!min-h-[44px] text-[14px]" onClick={() => downloadCsv(`saplaya-quotations-${hub.code}-${me.today}.csv`, [
          ['Code', 'Status', 'Customer', 'Phone', 'Area', 'Delivery date', 'Window', 'Items (TZS)', 'Delivery (TZS)', 'Total (TZS)', 'Source', 'Taken by', 'Created'],
          ...quotes.map((row) => [row.code, STATUS[row.status]?.label ?? row.status, row.customer_name, row.customer_phone, row.delivery_area, row.delivery_date, row.delivery_window, row.subtotal, row.delivery_fee, row.subtotal + row.delivery_fee - (row.discount ?? 0), row.source, row.created_by_name, new Date(row.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Dar_es_Salaam' })]),
        ])}><Download size={16} /> Export CSV</Btn>
      )}>Quotations</Title>
      <div className="mb-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-[1fr_auto_auto_auto] lg:items-end">
        <label className="relative block sm:col-span-3 lg:col-span-1">
          <span className="sr-only">Search quotations</span>
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#3D4A42]" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by code, name, phone or area" className={cn(inputClass(), '!pl-11')} />
        </label>
        <Field label="Delivery from"><input type="date" className={inputClass()} value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></Field>
        <Field label="to"><input type="date" className={inputClass()} value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></Field>
        <Field label="Came from">
          <select className={inputClass()} value={origin} onChange={(event) => setOrigin(event.target.value as typeof origin)}>
            <option value="">Everywhere</option>
            <option value="platform">Website and app orders</option>
            <option value="office">Taken in the office</option>
          </select>
        </Field>
      </div>
      <Seg label="Show" value={filter} onChange={setFilter} options={Object.entries(FILTERS).map(([value, f]) => ({ value: value as keyof typeof FILTERS, label: f.label }))} />
      <div className="mt-4 space-y-3">
        {list.stale && <Notice tone="sun">Offline: this is the list saved on this device.</Notice>}
        {list.error && <Notice tone="red">{list.error}</Notice>}
        {!list.loading && !quotes.length && !list.error && <Empty title={q || from || to ? 'No quotations match' : 'Nothing here'} />}
        {quotes.length > 0 && <p className="text-[13px] font-bold text-[#3D4A42]">{quotes.length}{quotes.length === 200 ? '+' : ''} quotation{quotes.length === 1 ? '' : 's'}</p>}
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {quotes.map((quote, index) => (
          <motion.button
            key={quote.id}
            type="button"
            custom={index}
            variants={listItem}
            initial="hidden"
            animate="show"
            onClick={() => setOpenId(quote.id)}
            className={cn(s.card, 'block w-full p-4 text-left active:scale-[0.99]')}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-[13px] font-extrabold tracking-wider text-[#1B5E20]">{quote.code}{quote.source === 'platform' && <span className="rounded-full bg-[#E8F5E9] px-2 py-0.5 text-[11px] font-bold tracking-normal text-[#1B5E20]">Website / app order</span>}</p>
                <p className="truncate text-[19px] font-extrabold">{quote.customer_name}</p>
                <p className="text-[14px] text-[#3D4A42]">{quote.delivery_area} · {quote.delivery_date} {quote.delivery_window}</p>
              </div>
              <div className="shrink-0 text-right">
                <Chip tone={STATUS[quote.status]?.tone}>{STATUS[quote.status]?.label ?? quote.status}</Chip>
                <p className={cn(s.serif, 'mt-1 text-[22px] font-bold')}>{tzs(quote.subtotal + quote.delivery_fee - (quote.discount ?? 0))}</p>
              </div>
            </div>
          </motion.button>
        ))}
      </div>
      <QuoteSheet id={openId} perms={me.perms} onClose={() => setOpenId(null)} onChanged={() => setRefresh((value) => value + 1)} />
    </div>
  );
}

export function QuoteSheet({ id, perms, onClose, onChanged }: { id: string | null; perms: Perm[]; onClose: () => void; onChanged: () => void }) {
  const detail = useCached<{ quote: QuoteDetail }>(id ? `/eoffice/quotes/${id}` : null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ tone: 'green' | 'red' | 'sun'; text: string } | null>(null);
  const [writing, setWriting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [gone, setGone] = useState<string[]>([]);
  const quote = detail.data?.quote;
  const lines = (quote?.lines ?? []).filter((line) => !gone.includes(line.id));
  const canEditItems = Boolean(quote) && quote!.source !== 'pos' && ['quoted', 'accepted'].includes(quote!.status)
    && (perms.includes('eoffice.intake') || perms.includes('eoffice.manage')) && lines.length > 1;

  const removeItems = async () => {
    if (!quote || !picked.length) return;
    const names = lines.filter((line) => picked.includes(line.id)).map((line) => line.name).join(', ');
    if (!window.confirm(`Remove ${names} from ${quote.code}? The total is recalculated and the change is kept on record.`)) return;
    setBusy('remove');
    setMessage(null);
    try {
      const result = await send(`${quote.code}: remove ${picked.length} item${picked.length === 1 ? '' : 's'}`, `/eoffice/quotes/${quote.id}/lines/remove`, 'POST', { line_ids: picked });
      setGone((current) => [...current, ...picked]);
      setPicked([]);
      setEditing(false);
      setMessage(result.sent ? { tone: 'green', text: `Removed ${names}. The new total is on the quotation.` } : { tone: 'sun', text: 'Saved on this phone. The items are removed when you are back online.' });
      onChanged();
    } catch (error) {
      setMessage({ tone: 'red', text: (error as Error).message });
    } finally {
      setBusy('');
    }
  };

  const move = async (to: string, label: string) => {
    if (!quote) return;
    if (to === 'cancelled' && !window.confirm(`Cancel ${quote.code}? It stays on record as cancelled.`)) return;
    setBusy(to);
    setMessage(null);
    try {
      const result = await send(`${quote.code}: ${label}`, `/eoffice/quotes/${quote.id}/status`, 'POST', { status: to });
      setMessage(result.sent ? { tone: 'green', text: `${quote.code} marked ${label.toLowerCase()}.` } : { tone: 'sun', text: 'Saved on this phone. It will be sent when you are back online.' });
      onChanged();
      if (result.sent) setTimeout(onClose, 700);
    } catch (error) {
      setMessage({ tone: 'red', text: (error as Error).message });
    } finally {
      setBusy('');
    }
  };

  return (
    <Sheet wide open={Boolean(id)} onClose={() => { setMessage(null); setWriting(false); setEditing(false); setPicked([]); setGone([]); onClose(); }} title={quote?.code ?? 'Quotation'}>
      {!quote && detail.loading && <p className="py-6 text-center font-semibold text-[#3D4A42]">Opening…</p>}
      {detail.error && <Notice tone="red">{detail.error}</Notice>}
      {quote && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-[20px] font-extrabold">{quote.customer_name}</p>
              <p className="text-[15px] text-[#3D4A42]">{quote.delivery_area}{quote.delivery_address ? ` · ${quote.delivery_address}` : ''}</p>
              <p className="text-[15px] text-[#3D4A42]">{quote.delivery_date}, {quote.delivery_window}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <a href={`tel:${quote.customer_phone}`} className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border-[1.5px] border-[#2E7D32]/40 px-4 font-bold text-[#1B5E20]"><Phone size={18} /> Call</a>
              <button type="button" onClick={() => setWriting((value) => !value)} aria-expanded={writing} className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border-[1.5px] border-[#2E7D32]/40 px-4 font-bold text-[#1B5E20]"><MessageSquareText size={18} /> Message</button>
            </div>
          </div>
          <Chip tone={STATUS[quote.status]?.tone}>{STATUS[quote.status]?.label ?? quote.status}</Chip>
          {writing && <div className="rounded-[14px] border border-[#13201A]/12 bg-[#FCFBF7] p-3"><MessageComposer quoteId={quote.id} phone={quote.customer_phone} /></div>}
          {quote.status !== 'cancelled' && (
            <WhereTo key={quote.id} quoteId={quote.id} code={quote.code} name={quote.customer_name} platform={quote.source === 'platform'} canEdit={perms.includes('eoffice.intake') || perms.includes('eoffice.dispatch')} initial={{ destination: quote.destination ?? null, directions: quote.directions ?? null }} />
          )}
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-extrabold uppercase tracking-[0.18em] text-[#1B5E20]">{lines.length} item{lines.length === 1 ? '' : 's'}</p>
            {canEditItems && (
              <button type="button" onClick={() => { setEditing((value) => !value); setPicked([]); }} aria-pressed={editing} className="rounded-full border border-[#13201A]/15 bg-white px-3.5 py-1.5 text-[14px] font-extrabold hover:border-[#1B5E20]">
                {editing ? 'Done' : 'Edit items'}
              </button>
            )}
          </div>
          <ul className="divide-y divide-[#13201A]/10 rounded-[14px] border border-[#13201A]/12 bg-[#FCFBF7]">
            {lines.map((line) => (
              <li key={line.id} className={cn('flex items-center justify-between gap-3 px-4 py-3 transition-colors', editing && 'cursor-pointer hover:bg-[#FFF3F2]', picked.includes(line.id) && 'bg-[#FDECEA]')}
                onClick={editing ? () => setPicked((current) => current.includes(line.id) ? current.filter((value) => value !== line.id) : current.length + 1 >= lines.length ? current : [...current, line.id]) : undefined}>
                {editing && (
                  <span role="checkbox" aria-checked={picked.includes(line.id)} aria-label={`Remove ${line.name}`} className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition', picked.includes(line.id) ? 'border-[#C62828] bg-[#C62828] text-white' : 'border-[#13201A]/25 bg-white')}>
                    {picked.includes(line.id) && <span className="h-0.5 w-3 rounded bg-white" />}
                  </span>
                )}
                <span className={cn('min-w-0 flex-1', picked.includes(line.id) && 'text-[#7A1A14] line-through decoration-2')}>
                  <span className="font-bold">{line.name}</span>
                  <span className="text-[#3D4A42]"> · {qtyText(Number(line.qty))} {line.unit}</span>
                  {line.off_catalog && <span className="ml-2"><Chip tone="sun">Off-catalog</Chip></span>}
                  {line.micro && <span className="ml-2"><Chip tone="green">Micro</Chip></span>}
                </span>
                <span className="shrink-0 font-bold">{tzs(line.line_total)}</span>
              </li>
            ))}
            <li className="flex justify-between px-4 py-3 text-[#3D4A42]"><span>Delivery</span><span className="font-bold">{tzs(quote.delivery_fee)}</span></li>
            <li className="flex justify-between px-4 py-3"><span className="font-extrabold">Total</span><span className={cn(s.serif, 'text-[24px] font-bold')}>{tzs(lines.reduce((sum, line) => sum + Number(line.line_total), 0) + quote.delivery_fee)}</span></li>
          </ul>
          {editing && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[14px] text-[#3D4A42]">Tap the items the customer no longer wants. At least one item stays; to drop everything, cancel the order.</p>
              <button type="button" disabled={!picked.length || busy === 'remove'} onClick={removeItems}
                className="inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-[#C62828]/50 bg-white px-5 font-extrabold text-[#B3261E] transition hover:bg-[#C62828] hover:text-white active:bg-[#B3261E] active:text-white disabled:opacity-40 disabled:hover:bg-white disabled:hover:text-[#B3261E]">
                {busy === 'remove' ? 'Removing…' : picked.length ? `Remove ${picked.length} item${picked.length === 1 ? '' : 's'}` : 'Choose items to remove'}
              </button>
            </div>
          )}
          {quote.notes && <p className="rounded-[14px] bg-[#FFF8E1] px-4 py-3 text-[15px]">{quote.notes}</p>}
          <p className="text-[13px] text-[#3D4A42]">Taken by {quote.created_by_name} · {new Date(quote.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Dar_es_Salaam' })}</p>
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          {quote.source === 'platform' && (
            <div className="flex flex-col gap-3 rounded-[14px] border border-[#2E7D32]/30 bg-[#F1F8F2] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[15px]"><span className="font-extrabold">Website / app order{quote.order_id ? ` ${quote.order_id.slice(0, 8).toUpperCase()}` : ''}.</span> Run it here like any order: market, packing, dispatch. Each step reaches the customer and the admin panel.</p>
              {perms.includes('eoffice.manage') || perms.includes('eoffice.dispatch') ? <a href="/admin/orders" className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] border-[1.5px] border-[#2E7D32]/40 px-4 text-[15px] font-bold text-[#1B5E20]">Open in admin</a> : null}
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {nextActions(quote.status, perms, quote.source).map((action) => (
              <Btn key={action.to} tone={action.tone} busy={busy === action.to} onClick={() => move(action.to, action.label)}>{action.label}</Btn>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}

