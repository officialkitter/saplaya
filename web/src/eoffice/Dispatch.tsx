'use client';

import { motion } from 'framer-motion';
import { Check, MapPin, Navigation, Phone, Printer } from 'lucide-react';
import { DeliveryGuide } from '@/components/delivery/DeliveryGuide';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/format';
import { qtyText, send, tzs, useCached, type Hub, type Me } from './api';
import s from './eoffice.module.css';
import { nextActions, STATUS } from './Quotes';
import { Btn, Chip, Empty, Notice, Title, ease } from './ui';

type Batch = { id: string; batch_date: string; run: string; status: string };
type Slip = {
  id: string; code: string; status: string; customer_name: string; customer_phone: string; delivery_area: string; delivery_address: string | null;
  delivery_window: string; delivery_fee: number; subtotal: number; total: number; discount?: number;
  destination?: { lat: number; lng: number } | null; directions?: string | null; source?: string;
  items: { line_id: string; name: string; unit: string; grade: string | null; qty: number; line_total: number }[];
};
type Slips = { slips: Slip[]; dispatch: { delivery_area: string; delivery_window: string; quote_ids: string[]; stops: number; cash_to_collect: number }[] };

export function Dispatch({ me, hub, batchId: initial }: { me: Me; hub: Hub; batchId: string | null }) {
  const batches = useCached<{ batches: Batch[] }>(`/eoffice/batches?hub_id=${hub.id}`);
  const ready = (batches.data?.batches ?? []).filter((batch) => batch.status === 'split');
  const [batchId, setBatchId] = useState<string | null>(initial);
  useEffect(() => { if (!batchId && ready[0]) setBatchId(ready[0].id); }, [batchId, ready]);
  const [refresh, setRefresh] = useState(0);
  const slips = useCached<Slips>(batchId ? `/eoffice/batches/${batchId}/slips` : null, refresh);

  return (
    <div>
      <Title kicker={`${hub.name} · Packing and delivery`} aside={<button type="button" onClick={() => window.print()} className={cn(s.noPrint, 'grid h-12 w-12 place-items-center rounded-full border border-[#13201A]/15 bg-white')} aria-label="Print packing slips"><Printer size={20} /></button>}>
        Packing slips
      </Title>
      {ready.length > 1 && (
        <div className={cn(s.noPrint, '-mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-1')}>
          {ready.map((batch) => (
            <button key={batch.id} type="button" onClick={() => setBatchId(batch.id)} className={cn('min-h-[44px] shrink-0 rounded-full border-[1.5px] px-4 text-[14px] font-bold', batch.id === batchId ? 'border-[#2E7D32] bg-[#2E7D32] text-white' : 'border-[#13201A]/15 bg-white')}>
              {batch.batch_date} {batch.run}
            </button>
          ))}
        </div>
      )}
      {slips.stale && <Notice tone="sun">Offline: showing the slips saved on this phone.</Notice>}
      {(batches.error || slips.error) && <Notice tone="red">{batches.error ?? slips.error}</Notice>}
      {!batchId && !batches.loading && <Empty title="No slips yet">When a market run is fully bought, split it in Market and the slips appear here.</Empty>}
      {slips.data && (
        <div className="space-y-6">
          {slips.data.dispatch.map((queue, queueIndex) => (
            <section key={`${queue.delivery_window}-${queue.delivery_area}`}>
              <div className="mb-2 flex items-end justify-between gap-2">
                <h2 className={cn(s.serif, 'flex items-center gap-2 text-[26px] font-bold')}><MapPin size={20} className="text-[#2E7D32]" /> {queue.delivery_area}</h2>
                <p className="text-right text-[13px] font-bold text-[#3D4A42]">{queue.stops} stop{queue.stops === 1 ? '' : 's'} · {queue.delivery_window}<br />collect {tzs(queue.cash_to_collect)}</p>
              </div>
              <div className="space-y-4">
                {queue.quote_ids.map((id, index) => {
                  const slip = slips.data!.slips.find((item) => item.id === id);
                  return slip ? <SlipCard key={id} slip={slip} me={me} index={queueIndex * 4 + index} onChanged={() => setRefresh((value) => value + 1)} /> : null;
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function SlipCard({ slip, me, index, onChanged }: { slip: Slip; me: Me; index: number; onChanged: () => void }) {
  const storageKey = `saplaya.eoffice.packed.${slip.id}`;
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [guide, setGuide] = useState(false);
  useEffect(() => {
    try { setTicked(JSON.parse(window.localStorage.getItem(storageKey) ?? '{}')); } catch { /* fresh */ }
  }, [storageKey]);
  const tick = (lineId: string) => setTicked((current) => {
    const next = { ...current, [lineId]: !current[lineId] };
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });
  const allTicked = slip.items.every((item) => ticked[item.line_id]);

  const move = async (to: string, label: string) => {
    setBusy(to);
    setMessage('');
    try {
      const result = await send(`${slip.code}: ${label}`, `/eoffice/quotes/${slip.id}/status`, 'POST', { status: to });
      setMessage(result.sent ? '' : 'Saved on this phone; it will be sent when you are back online.');
      onChanged();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy('');
    }
  };

  return (
    <motion.article
      initial={{ opacity: 0, y: 28, rotateX: -18 }}
      animate={{ opacity: 1, y: 0, rotateX: 0 }}
      transition={{ delay: Math.min(index, 10) * 0.07, duration: 0.6, ease }}
      style={{ transformPerspective: 900 }}
      className={cn(s.card, s.slip, 'overflow-hidden !p-0')}
    >
      <div className="flex items-start justify-between gap-3 bg-[#13201A] px-4 py-3 text-white">
        <div>
          <p className="text-[12px] font-extrabold tracking-[0.2em] text-[#FFD54F]">{slip.code}</p>
          <p className="text-[20px] font-extrabold">{slip.customer_name}</p>
          {slip.delivery_address && <p className="text-[14px] text-white/80">{slip.delivery_address}</p>}
        </div>
        <Chip tone={STATUS[slip.status]?.tone === 'ink' ? 'sun' : STATUS[slip.status]?.tone}>{STATUS[slip.status]?.label ?? slip.status}</Chip>
      </div>
      <ul className="divide-y divide-[#13201A]/8 px-2">
        {slip.items.map((item) => (
          <li key={item.line_id}>
            <button type="button" onClick={() => tick(item.line_id)} aria-pressed={Boolean(ticked[item.line_id])} className="flex min-h-[54px] w-full items-center gap-3 px-2 text-left">
              <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-[9px] border-2 transition', ticked[item.line_id] ? 'border-[#2E7D32] bg-[#2E7D32] text-white' : 'border-[#13201A]/25')}>
                {ticked[item.line_id] && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}><Check size={18} strokeWidth={3} /></motion.span>}
              </span>
              <span className={cn('flex-1 text-[17px]', ticked[item.line_id] && 'text-[#3D4A42] line-through decoration-[#2E7D32] decoration-2')}>
                <b>{qtyText(item.qty)} {item.unit}</b> {item.name}{item.grade ? ` (${item.grade})` : ''}
              </span>
              <span className="shrink-0 text-[15px] font-bold">{tzs(item.line_total)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className={s.tear} aria-hidden />
      <div className="flex items-center justify-between gap-3 bg-[#FAF8F1] px-4 py-3">
        <a href={`tel:${slip.customer_phone}`} className="inline-flex min-h-[44px] items-center gap-2 font-bold text-[#1B5E20]"><Phone size={17} /> {slip.customer_phone}</a>
        <p className="text-right"><span className="block text-[12px] font-bold text-[#3D4A42]">incl. delivery {tzs(slip.delivery_fee)}{slip.discount ? `, promo -${tzs(slip.discount)}` : ''}</span><span className={cn(s.serif, 'text-[24px] font-bold')}>{tzs(slip.total)}</span></p>
      </div>
      <div className={cn(s.noPrint, 'grid gap-2 px-4 pb-4')}>
        {slip.destination && (
          guide
            ? <DeliveryGuide compact destination={slip.destination} name={slip.customer_name} directions={slip.directions} />
            : <Btn tone="ghost" onClick={() => setGuide(true)}><Navigation size={17} /> Guide me there</Btn>
        )}
        {!slip.destination && slip.directions && <p className="rounded-[12px] bg-[#FFF8E1] px-3 py-2 text-[15px]"><b>Landmarks:</b> {slip.directions}</p>}
        {message && <Notice tone="sun">{message}</Notice>}
        {nextActions(slip.status, me.perms, slip.source).filter((action) => action.to !== 'cancelled').map((action) => (
          <Btn key={action.to} tone={action.tone === 'danger' ? 'ghost' : action.tone} busy={busy === action.to} disabled={action.to === 'packed' && !allTicked} onClick={() => move(action.to, action.label)}>
            {action.to === 'packed' && !allTicked ? 'Tick every item to mark packed' : action.label}
          </Btn>
        ))}
      </div>
    </motion.article>
  );
}
