'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Link2, ShieldAlert, ShieldCheck, Download } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/format';
import { api, downloadCsv, tzs, useCached, type Hub, type Me } from './api';
import s from './eoffice.module.css';
import { Btn, Card, Empty, Field, inputClass, listItem, Notice, Rolling, Title, ease } from './ui';

type Day = { date: string; orders: number; micro_orders: number; booked_sales: number; delivery_fees: number; bought_sales: number; market_cost: number; gross_profit: number; margin_pct: number | null };
type LedgerData = { days: Day[]; totals: Omit<Day, 'date'>; engine: string };
type AuditEntry = { id: number; at: string; actor_name: string; action: string; entity: string; entity_id: string; detail: Record<string, unknown>; hash: string };
type Verify = { ok: boolean; checked: number; first_bad_id: number | null; reason: string | null; engine: string };

const ACTION: Record<string, string> = {
  'quote.create': 'made a quotation', 'quote.create_accepted': 'took an accepted order', 'quote.accepted': 'marked a quotation accepted',
  'quote.cancelled': 'cancelled a quotation', 'quote.packed': 'packed an order', 'quote.dispatched': 'sent an order out', 'quote.delivered': 'delivered an order',
  'intake.read': 'read an order with Smart intake', 'batch.start': 'started a market run', 'price.set': 'entered market prices',
  'price.approve': 'approved a low-margin price', 'item.procured': 'marked an item bought', 'item.unprocured': 'unmarked an item',
  'batch.split': 'split a run into packing slips', 'hub.update': 'changed mall settings', 'mall.update': 'changed mall settings', 'mall.create': 'opened a new mall', 'quote.message': 'wrote to a customer', 'settings.primary_mall': 'changed their primary mall',
};

function daysAgo(today: string, days: number) {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export function Ledger({ me, hub }: { me: Me; hub: Hub }) {
  const [from, setFrom] = useState(daysAgo(me.today, 6));
  const [to, setTo] = useState(me.today);
  const ledger = useCached<LedgerData>(me.perms.includes('eoffice.ledger') ? `/eoffice/ledger?hub_id=${hub.id}&from=${from}&to=${to}` : null);
  const audit = useCached<{ entries: AuditEntry[] }>(me.perms.includes('eoffice.ledger') ? `/eoffice/audit?hub_id=${hub.id}` : null);
  const totals = ledger.data?.totals;
  const best = Math.max(1, ...(ledger.data?.days ?? []).map((day) => day.bought_sales));

  return (
    <div className="space-y-6">
      <Title kicker={`${hub.name} · Books`} aside={ledger.data && (
        <Btn tone="ghost" className="!min-h-[44px] text-[14px]" onClick={() => downloadCsv(`saplaya-ledger-${hub.code}-${from}-to-${to}.csv`, [
          ['Date', 'Orders', 'Micro orders', 'Booked sales (TZS)', 'Delivery fees (TZS)', 'Bought sales (TZS)', 'Market cost (TZS)', 'Gross profit (TZS)', 'Margin %'],
          ...ledger.data!.days.map((day) => [day.date, day.orders, day.micro_orders, day.booked_sales, day.delivery_fees, day.bought_sales, day.market_cost, day.gross_profit, day.margin_pct === null ? '' : day.margin_pct.toFixed(1)]),
        ])}><Download size={16} /> Export CSV</Btn>
      )}>Ledger</Title>
      {me.perms.includes('eoffice.ledger') && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field label="From"><input type="date" className={inputClass()} value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></Field>
            <Field label="To"><input type="date" className={inputClass()} value={to} min={from} onChange={(event) => setTo(event.target.value)} /></Field>
          </div>
          {ledger.error && <Notice tone="red">{ledger.error}</Notice>}
          {totals && (
            <Card>
              <div className="grid grid-cols-2 gap-4">
                <Stat label="Gross profit" value={totals.gross_profit} big tone={totals.gross_profit < 0 ? 'red' : 'green'} />
                <div>
                  <p className="text-[12px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Margin</p>
                  <p className={cn(s.serif, 'text-[40px] font-bold leading-none')}>{totals.margin_pct === null ? '-' : <><Rolling value={totals.margin_pct} format={(v) => v.toFixed(1)} />%</>}</p>
                </div>
                <Stat label="Orders booked" value={totals.booked_sales} />
                <Stat label="Market cost" value={totals.market_cost} />
                <Stat label="Delivery fees (separate)" value={totals.delivery_fees} />
                <div><p className="text-[12px] font-extrabold uppercase tracking-wider text-[#3D4A42]">Orders</p><p className={cn(s.serif, 'text-[26px] font-bold')}>{totals.orders} <span className="text-[15px] font-semibold text-[#3D4A42]">({totals.micro_orders} micro)</span></p></div>
              </div>
            </Card>
          )}
          {ledger.data && !ledger.data.days.length && <Empty title="No trading in these days" />}
          {ledger.data && ledger.data.days.length > 0 && (
            <Card className="!p-0">
              <ul className="divide-y divide-[#13201A]/8">
                {ledger.data.days.map((day, index) => (
                  <motion.li key={day.date} custom={index} variants={listItem} initial="hidden" animate="show" className="px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-extrabold">{new Date(`${day.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                      <span className="text-[15px] font-bold">{tzs(day.gross_profit)} <span className="text-[#3D4A42]">· {day.margin_pct ?? '-'}%</span></span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#EFEBDD]">
                      <motion.div className="h-full rounded-full bg-[#2E7D32]" initial={{ width: 0 }} animate={{ width: `${(day.bought_sales / best) * 100}%` }} transition={{ duration: 0.8, ease, delay: index * 0.05 }} />
                    </div>
                    <p className="mt-1 text-[13px] text-[#3D4A42]">{day.orders} orders · bought {tzs(day.bought_sales)} for {tzs(day.market_cost)}</p>
                  </motion.li>
                ))}
              </ul>
            </Card>
          )}

          <section>
            <div className="mb-2 flex items-end justify-between gap-3">
              <h2 className={cn(s.serif, 'text-[28px] font-bold')}>Audit trail</h2>
              <VerifyButton />
            </div>
            <p className="mb-3 text-[14px] text-[#3D4A42]">Every change is written here and cannot be edited or deleted. Each line is sealed with the one before it.</p>
            {audit.error && <Notice tone="red">{audit.error}</Notice>}
            <ol className="relative space-y-2 border-l-2 border-dashed border-[#2E7D32]/35 pl-4">
              {(audit.data?.entries ?? []).slice(0, 60).map((entry, index) => (
                <motion.li key={entry.id} custom={index} variants={listItem} initial="hidden" animate="show" className="relative">
                  <span className="absolute -left-[23px] top-2 h-3 w-3 rounded-full border-2 border-[#2E7D32] bg-[#FAF8F1]" aria-hidden />
                  <p className="text-[15px]"><b>{entry.actor_name}</b> {ACTION[entry.action] ?? entry.action}{typeof entry.detail?.code === 'string' ? ` ${entry.detail.code}` : ''}{typeof entry.detail?.item === 'string' ? `: ${entry.detail.item}` : ''}</p>
                  <p className="font-mono text-[11px] text-[#3D4A42]">{new Date(entry.at).toLocaleString('en-GB', { timeZone: 'Africa/Dar_es_Salaam' })} · seal {entry.hash.slice(0, 10)}</p>
                </motion.li>
              ))}
            </ol>
          </section>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, big, tone }: { label: string; value: number; big?: boolean; tone?: 'green' | 'red' }) {
  return (
    <div>
      <p className="text-[12px] font-extrabold uppercase tracking-wider text-[#3D4A42]">{label}</p>
      <p className={cn(s.serif, big ? 'text-[40px] leading-none' : 'text-[24px]', 'font-bold', tone === 'green' && 'text-[#1B5E20]', tone === 'red' && 'text-[#B3261E]')}>
        <Rolling value={value} />
      </p>
    </div>
  );
}

function VerifyButton() {
  const [result, setResult] = useState<Verify | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setBusy(true);
    setError('');
    setResult(null);
    try { setResult(await api<Verify>('/eoffice/audit/verify')); } catch (caught) { setError((caught as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="text-right">
      <Btn tone="ghost" className="!min-h-[44px] text-[14px]" busy={busy} onClick={run}><Link2 size={16} /> Check the seals</Btn>
      <AnimatePresence>
        {result && (
          <motion.p initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className={cn('mt-1 inline-flex items-center gap-1 text-[13px] font-extrabold', result.ok ? 'text-[#1B5E20]' : 'text-[#B3261E]')}>
            {result.ok ? <ShieldCheck size={16} /> : <ShieldAlert size={16} />}
            {result.ok ? `${result.checked} entries intact` : `Broken at entry ${result.first_bad_id}`}
          </motion.p>
        )}
      </AnimatePresence>
      {error && <p className="mt-1 text-[13px] font-bold text-[#B3261E]">{error}</p>}
    </div>
  );
}
