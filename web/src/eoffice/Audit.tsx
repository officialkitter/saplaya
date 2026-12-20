'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Building2, ChevronDown, ClipboardList, Download, Globe2, Inbox, Search, ShoppingBasket, Store, Truck, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cn } from '@/lib/format';
import { downloadCsv, tzs, useCached, type Hub, type Me } from './api';
import { channelOf, filterTrail, groupTrail, sentence, type AuditEntry, type Channel, type Story, type StoryKind } from './audit-story';
import s from './eoffice.module.css';
import { Btn, Empty, inputClass, Notice, Seg, ease } from './ui';

const CHANNELS: { id: Channel | 'all'; label: string; dot: string }[] = [
  { id: 'all', label: 'Everything', dot: '#13201A' },
  { id: 'online', label: 'Online', dot: '#1E88E5' },
  { id: 'store', label: 'Store', dot: '#FFB300' },
  { id: 'office', label: 'Office', dot: '#2E7D32' },
  { id: 'market', label: 'Market', dot: '#8D6E63' },
  { id: 'road', label: 'Road', dot: '#13201A' },
];
const DOT: Record<Channel, string> = { online: '#1E88E5', store: '#FFB300', office: '#2E7D32', market: '#8D6E63', road: '#13201A', system: '#9AA39C' };
const ICON: Record<StoryKind, typeof Inbox> = { order: ClipboardList, sale: Store, run: ShoppingBasket, floor: Wallet, intake: Inbox, setup: Building2 };

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' });

/** The audit trail as days and stories: what happened to each order, sale and market run. */
export function AuditTrail({ me, hub }: { me: Me; hub: Hub }) {
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const [channel, setChannel] = useState<Channel | 'all'>('all');
  const [query, setQuery] = useState('');
  const audit = useCached<{ entries: AuditEntry[] }>(`/eoffice/audit?hub_id=${hub.id}&days=${days}`);
  const entries = useMemo(() => audit.data?.entries ?? [], [audit.data]);
  const counts = useMemo(() => {
    const result: Partial<Record<Channel | 'all', number>> = { all: entries.length };
    for (const entry of entries) { const key = channelOf(entry); result[key] = (result[key] ?? 0) + 1; }
    return result;
  }, [entries]);
  const shown = useMemo(() => filterTrail(entries, channel, query), [entries, channel, query]);
  const grouped = useMemo(() => groupTrail(shown, me.today), [shown, me.today]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className={cn(s.serif, 'text-[28px] font-bold')}>Activity</h2>
          <p className="text-[14px] text-[#3D4A42]">Everything that happened at {hub.name}: online, in store, at the office, the market and on the road.</p>
        </div>
        <Btn tone="ghost" className="!min-h-[44px] text-[14px]" disabled={!shown.length} onClick={() => downloadCsv(`saplaya-activity-${hub.code}-${me.today}.csv`, [
          ['Time', 'Where', 'Who', 'What', 'Reference', 'Seal'],
          ...shown.map((entry) => [new Date(entry.at).toISOString(), channelOf(entry), entry.actor_name, sentence(entry), String(entry.detail?.code ?? entry.detail?.order ?? ''), entry.hash.slice(0, 16)]),
        ])}><Download size={16} /> Export</Btn>
      </div>

      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <label className="relative block">
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#3D4A42]" aria-hidden />
          <input className={cn(inputClass(), 'pl-10')} placeholder="Search a name, order or item" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search activity" />
        </label>
        <Seg label="audit-period" value={days} onChange={setDays} options={[{ value: '1', label: 'Today' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }]} />
      </div>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Where it happened">
        {CHANNELS.map((item) => {
          const active = channel === item.id;
          return (
            <button key={item.id} type="button" role="tab" aria-selected={active} onClick={() => setChannel(item.id)}
              className={cn('relative inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-full border px-3.5 text-[14px] font-bold transition', active ? 'border-[#13201A] text-white' : 'border-[#13201A]/15 bg-white text-[#13201A]')}>
              {active && <motion.span layoutId="audit-channel" className="absolute inset-0 rounded-full bg-[#13201A]" transition={{ type: 'spring', damping: 26, stiffness: 320 }} />}
              <span className="relative h-2.5 w-2.5 rounded-full" style={{ background: item.id === 'all' ? '#FFD54F' : item.dot }} aria-hidden />
              <span className="relative">{item.label}</span>
              <span className={cn('relative text-[12px]', active ? 'text-[#FFD54F]' : 'text-[#3D4A42]')}>{counts[item.id] ?? 0}</span>
            </button>
          );
        })}
      </div>

      {audit.error && <Notice tone="red">{audit.error}</Notice>}
      {audit.loading && !audit.data && <div className="space-y-3">{[0, 1, 2].map((key) => <div key={key} className="h-24 animate-pulse rounded-[18px] bg-[#EFEBDD]" />)}</div>}
      {audit.data && !grouped.length && <Empty title={query || channel !== 'all' ? 'Nothing matches' : 'A quiet day'}>{query || channel !== 'all' ? 'Try another filter.' : 'New activity shows here as it happens.'}</Empty>}

      <div className="space-y-7">
        {grouped.map((day, dayIndex) => (
          <motion.div key={day.date} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease, delay: Math.min(dayIndex, 4) * 0.06 }}>
            <div className="sticky top-[60px] z-10 -mx-1 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[#FAF8F1]/90 px-1 py-2 backdrop-blur lg:top-0">
              <h3 className={cn(s.serif, 'text-[21px] font-bold')}>{day.label}</h3>
              <div className="flex items-center gap-3 text-[13px] font-bold text-[#3D4A42]">
                <span className="flex items-center gap-1" aria-label="Events by place">
                  {(Object.entries(day.byChannel) as [Channel, number][]).map(([key, value]) => (
                    <span key={key} className="inline-flex items-center gap-1" title={key}><span className="h-2 w-2 rounded-full" style={{ background: DOT[key] }} />{value}</span>
                  ))}
                </span>
                {day.sales > 0 && <span className="rounded-full bg-[#FFF6D6] px-2.5 py-1 text-[#8D6E00]">Store {tzs(day.sales)}</span>}
              </div>
            </div>
            <ol className="space-y-3">
              {day.stories.map((story, index) => <StoryCard key={story.key} story={story} index={index} />)}
            </ol>
          </motion.div>
        ))}
      </div>
      {entries.length > 0 && <p className="text-center text-[12px] text-[#3D4A42]">Every entry is sealed to the one before it and cannot be changed.</p>}
    </section>
  );
}

function StoryCard({ story, index }: { story: Story; index: number }) {
  const [open, setOpen] = useState(story.steps.length <= 3);
  const Icon = ICON[story.kind];
  const lead = story.channels[0] ?? 'system';
  const steps = open ? story.steps : story.steps.slice(0, 3);
  return (
    <motion.li initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease, delay: Math.min(index, 8) * 0.04 }} className={cn(s.card, 'overflow-hidden')}>
      <div className="flex items-start gap-3 p-4 pb-2">
        <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full text-white" style={{ background: DOT[lead] }}>
          <Icon size={20} />
          {story.channels.includes('online') && lead !== 'online' && <Globe2 size={14} className="absolute -bottom-0.5 -right-0.5 rounded-full bg-white p-[1px] text-[#1E88E5]" />}
          {story.channels.includes('road') && lead !== 'road' && <Truck size={14} className="absolute -right-0.5 -top-0.5 rounded-full bg-white p-[1px] text-[#13201A]" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate text-[17px] font-extrabold">{story.title}</p>
            <span className="shrink-0 text-[13px] font-bold text-[#3D4A42]">{time(story.last)}</span>
          </div>
          <p className="truncate text-[13px] text-[#3D4A42]">
            {story.steps.length} {story.steps.length === 1 ? 'step' : 'steps'} · {story.people.slice(0, 3).join(', ')}{story.people.length > 3 ? ` +${story.people.length - 3}` : ''}
            {story.amount > 0 && <> · <b className="text-[#13201A]">{tzs(story.amount)}</b></>}
          </p>
        </div>
      </div>
      <ul className="relative mx-4 mb-3 space-y-2 border-l-2 border-dashed border-[#13201A]/12 pl-4">
        <AnimatePresence initial={false}>
          {steps.map((entry) => (
            <motion.li key={entry.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="relative">
              <span className="absolute -left-[23px] top-[7px] h-3 w-3 rounded-full border-2 border-white" style={{ background: DOT[channelOf(entry)] }} aria-hidden />
              <p className="text-[15px] leading-snug">{sentence(entry)}</p>
              <p className="text-[12px] text-[#3D4A42]">{time(entry.at)} · {entry.actor_name}</p>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {story.steps.length > 3 && (
        <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="flex min-h-[44px] w-full items-center justify-center gap-1 border-t border-[#13201A]/8 text-[14px] font-bold text-[#1B5E20]">
          {open ? 'Show less' : `Show ${story.steps.length - 3} more`}
          <motion.span animate={{ rotate: open ? 180 : 0 }}><ChevronDown size={16} /></motion.span>
        </button>
      )}
    </motion.li>
  );
}
