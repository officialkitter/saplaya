'use client';

import { motion } from 'framer-motion';
import { Building2, Download, KeyRound, Laptop, LocateFixed, LogOut, MapPin, Plus, ShieldCheck, UserRound } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/format';
import { getSupabase } from '@/lib/supabase';
import { api, clearCache, devicePosition, flushOutbox, nearestMall, useOnline, useOutbox, type Mall, type Me, type Perm } from './api';
import s from './eoffice.module.css';
import { Btn, Card, Chip, Field, Notice, Seg, Sheet, Title, inputClass } from './ui';

const PERM_TEXT: Record<Perm, string> = {
  'eoffice.intake': 'Take orders and write to customers',
  'eoffice.procure': 'Run market buying and log prices',
  'eoffice.approve': 'Approve prices below the margin floor',
  'eoffice.dispatch': 'Pack and deliver orders',
  'eoffice.ledger': 'See the books and the audit trail',
  'eoffice.manage': 'Manage malls and their rules',
};

function Section({ icon: Icon, title, children, aside }: { icon: typeof UserRound; title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className={cn(s.serif, 'flex items-center gap-2 text-[24px] font-bold')}><Icon size={20} className="text-[#1B5E20]" /> {title}</h2>
        {aside}
      </div>
      {children}
    </Card>
  );
}

export function Settings({ me, mall, onMall, onReload }: { me: Me; mall: Mall | null; onMall: (id: string, save: boolean) => void; onReload: () => void }) {
  const malls = me.malls ?? me.hubs;
  const online = useOnline();
  const outbox = useOutbox();
  const [locating, setLocating] = useState(false);
  const [locNote, setLocNote] = useState<{ tone: 'green' | 'sun' | 'red'; text: string } | null>(null);
  const [idle, setIdle] = useState(String(me.idle_minutes ?? 30));
  const [saved, setSaved] = useState('');

  const detect = async () => {
    setLocating(true);
    setLocNote(null);
    const point = await devicePosition();
    setLocating(false);
    if (!point) { setLocNote({ tone: 'sun', text: 'Your location is off or was not allowed. Choose your mall from the list.' }); return; }
    const best = nearestMall(malls, point);
    if (!best) { setLocNote({ tone: 'sun', text: 'None of your malls has a location yet. Choose from the list.' }); return; }
    onMall(best.mall.id, true);
    setLocNote({ tone: 'green', text: `You are about ${Math.round(best.distance)} km from ${best.mall.name}. It is now your primary mall.` });
  };

  const saveIdle = async (value: string) => {
    setIdle(value);
    try { await api('/eoffice/settings', { method: 'PUT', body: { idle_minutes: Number(value) } }); setSaved('Saved'); onReload(); } catch (error) { setSaved((error as Error).message); }
    setTimeout(() => setSaved(''), 2000);
  };

  return (
    <div className="space-y-4">
      <Title kicker="Your account">Settings</Title>

      <Section icon={MapPin} title="Work location">
        <p className="mb-3 text-[15px] text-[#3D4A42]">Your primary mall opens first on every device. You can switch to another mall you have access to at any time.</p>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Primary mall">
            <select className={inputClass()} value={mall?.id ?? ''} onChange={(event) => onMall(event.target.value, true)}>
              {malls.map((item) => <option key={item.id} value={item.id}>{item.name} · {[item.district_name, item.region_name].filter(Boolean).join(', ')}</option>)}
            </select>
          </Field>
          <Btn tone="ghost" busy={locating} onClick={() => void detect()}><LocateFixed size={18} /> Use my location</Btn>
        </div>
        {me.primary_source === 'assigned' && <p className="mt-2 text-[13px] text-[#3D4A42]">Chosen from your assigned work area.</p>}
        {locNote && <div className="mt-3"><Notice tone={locNote.tone}>{locNote.text}</Notice></div>}
        <div className="mt-4">
          <p className="mb-1.5 text-[14px] font-bold">Your work areas</p>
          <div className="flex flex-wrap gap-2">
            {me.scope?.mode === 'global' ? <Chip tone="green">All areas</Chip> : (me.scope?.areas.length ? me.scope.areas.map((area) => <Chip key={area}>{area}</Chip>) : <Chip tone="sun">None assigned</Chip>)}
          </div>
        </div>
      </Section>

      <Section icon={UserRound} title="Profile and access">
        <dl className="grid gap-x-6 gap-y-2 text-[15px] sm:grid-cols-2">
          <div><dt className="text-[13px] font-bold text-[#3D4A42]">Name</dt><dd className="font-bold">{me.name}</dd></div>
          <div><dt className="text-[13px] font-bold text-[#3D4A42]">Role</dt><dd className="font-bold">{me.role}</dd></div>
          {me.job_title && <div><dt className="text-[13px] font-bold text-[#3D4A42]">Job title</dt><dd className="font-bold">{me.job_title}</dd></div>}
          {me.department && <div><dt className="text-[13px] font-bold text-[#3D4A42]">Department</dt><dd className="font-bold">{me.department}</dd></div>}
          {me.email && <div className="sm:col-span-2"><dt className="text-[13px] font-bold text-[#3D4A42]">Work email</dt><dd className="font-bold">{me.email}</dd></div>}
        </dl>
        <p className="mb-1.5 mt-4 text-[14px] font-bold">You can</p>
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {me.perms.map((perm) => <li key={perm} className="flex items-center gap-2 text-[15px]"><ShieldCheck size={16} className="shrink-0 text-[#2E7D32]" /> {PERM_TEXT[perm]}</li>)}
        </ul>
        <p className="mt-3 text-[13px] text-[#3D4A42]">Your role, access and work areas are set by an administrator in the Saplaya admin panel under Team.</p>
      </Section>

      <Section icon={KeyRound} title="Security">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Sign me out after no activity for" hint={saved || undefined}>
            <select className={inputClass()} value={idle} onChange={(event) => void saveIdle(event.target.value)}>
              {[15, 30, 60, 120, 240].map((value) => <option key={value} value={value}>{value < 60 ? `${value} minutes` : `${value / 60} hour${value === 60 ? '' : 's'}`}</option>)}
            </select>
          </Field>
          <Btn tone="danger" onClick={() => getSupabase().auth.signOut()}><LogOut size={18} /> Sign out</Btn>
        </div>
      </Section>

      <Section icon={Laptop} title="This device">
        <div className="flex flex-wrap items-center gap-2 text-[15px]">
          <Chip tone={online ? 'green' : 'sun'}>{online ? 'Online' : 'Offline'}</Chip>
          <span className="text-[#3D4A42]">{outbox.pending ? `${outbox.pending} change${outbox.pending === 1 ? '' : 's'} waiting to send` : 'Nothing waiting to send'}</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn tone="ghost" disabled={!online || !outbox.pending} onClick={() => void flushOutbox()}>Send waiting changes</Btn>
          <Btn tone="ghost" onClick={async () => { await clearCache(); setSaved('Saved data cleared'); onReload(); }}>Clear saved data</Btn>
          <a href="/e-office/android" className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] bg-[#2E7D32] px-4 text-[15px] font-extrabold text-white"><Download size={17} /> Android app</a>
          <a href="/e-office/install" className="inline-flex min-h-[48px] items-center rounded-[14px] px-4 text-[15px] font-bold text-[#1B5E20] underline underline-offset-4">iPhone and computer</a>
        </div>
      </Section>

      {me.perms.includes('eoffice.manage') && <MallAdmin malls={me.all_malls ?? malls} onChanged={onReload} />}
    </div>
  );
}

// ---------- Managers: malls on the platform's locations ----------

type Place = { code: string; name: string };
function usePlaces(path: string | null) {
  const [items, setItems] = useState<Place[]>([]);
  useEffect(() => {
    if (!path) { setItems([]); return; }
    let live = true;
    const base = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
    fetch(`${base}${path}`).then((response) => (response.ok ? response.json() : [])).then((rows: Place[]) => { if (live) setItems(rows); }).catch(() => {});
    return () => { live = false; };
  }, [path]);
  return items;
}

type MallForm = { code: string; name: string; country_code: string; region_code: string; district_name: string; address: string; phone: string; morning_cutoff: string; margin_floor_pct: string; default_delivery_fee: string; active: boolean };
const blank: MallForm = { code: '', name: '', country_code: 'TZ', region_code: '', district_name: '', address: '', phone: '', morning_cutoff: '10:00', margin_floor_pct: '15', default_delivery_fee: '0', active: true };

function MallAdmin({ malls, onChanged }: { malls: Mall[]; onChanged: () => void }) {
  const [editing, setEditing] = useState<Mall | 'new' | null>(null);
  return (
    <Section icon={Building2} title="Malls" aside={<Btn tone="ghost" className="!min-h-[44px] text-[14px]" onClick={() => setEditing('new')}><Plus size={16} /> New mall</Btn>}>
      <ul className="divide-y divide-[#13201A]/10">
        {malls.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => setEditing(item)} className="flex w-full items-center justify-between gap-3 py-3 text-left">
              <span className="min-w-0">
                <span className="block font-bold">{item.name} <span className="text-[13px] font-extrabold tracking-wider text-[#1B5E20]">{item.code}</span></span>
                <span className="text-[13px] text-[#3D4A42]">{[item.district_name, item.region_name, item.country_code].filter(Boolean).join(', ')} · cutoff {item.morning_cutoff} · floor {item.margin_floor_pct}%</span>
              </span>
              <Chip tone={item.active ? 'green' : 'plain'}>{item.active ? 'Open' : 'Closed'}</Chip>
            </button>
          </li>
        ))}
      </ul>
      <Sheet wide open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'New mall' : editing?.name ?? ''}>
        {editing && <MallEditor mall={editing === 'new' ? null : editing} onDone={() => { setEditing(null); onChanged(); }} />}
      </Sheet>
    </Section>
  );
}

function MallEditor({ mall, onDone }: { mall: Mall | null; onDone: () => void }) {
  const [form, setForm] = useState<MallForm>(mall ? {
    code: mall.code, name: mall.name, country_code: mall.country_code ?? 'TZ', region_code: mall.region_code ?? '', district_name: mall.district_name ?? '',
    address: mall.address ?? '', phone: mall.phone ?? '', morning_cutoff: mall.morning_cutoff, margin_floor_pct: String(mall.margin_floor_pct),
    default_delivery_fee: String(mall.default_delivery_fee), active: mall.active,
  } : blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const countries = usePlaces(mall ? null : '/locations/countries');
  const regions = usePlaces(mall ? null : `/locations/countries/${form.country_code}/regions`);
  const districts = usePlaces(!mall && form.region_code ? `/locations/countries/${form.country_code}/regions/${encodeURIComponent(form.region_code)}/districts` : null);
  const set = (patch: Partial<MallForm>) => setForm((current) => ({ ...current, ...patch }));

  const save = async () => {
    setBusy(true);
    setError('');
    const rules = {
      name: form.name.trim(), address: form.address.trim() || null, phone: form.phone.trim() || null,
      morning_cutoff: form.morning_cutoff, margin_floor_pct: Number(form.margin_floor_pct), default_delivery_fee: Math.round(Number(form.default_delivery_fee) || 0),
    };
    try {
      if (mall) await api(`/eoffice/malls/${mall.id}`, { method: 'PATCH', body: { ...rules, active: form.active } });
      else await api('/eoffice/malls', { method: 'POST', body: { ...rules, code: form.code.trim().toUpperCase(), country_code: form.country_code, region_code: form.region_code, district_name: form.district_name || null } });
      onDone();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <Field label="Name"><input className={inputClass()} value={form.name} onChange={(event) => set({ name: event.target.value })} placeholder="e.g. Arusha mall" /></Field>
        <Field label="Code"><input className={inputClass()} value={form.code} disabled={Boolean(mall)} maxLength={6} onChange={(event) => set({ code: event.target.value.toUpperCase().replace(/[^A-Z]/g, '') })} placeholder="ARU" /></Field>
      </div>
      {mall ? (
        <p className="text-[14px] text-[#3D4A42]"><MapPin size={14} className="mr-1 inline" />{[mall.district_name, mall.region_name, mall.country_code].filter(Boolean).join(', ')}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Country">
            <select className={inputClass()} value={form.country_code} onChange={(event) => set({ country_code: event.target.value, region_code: '', district_name: '' })}>
              {(countries.length ? countries : [{ code: 'TZ', name: 'Tanzania' }]).map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
            </select>
          </Field>
          <Field label="Region">
            <select className={inputClass()} value={form.region_code} onChange={(event) => set({ region_code: event.target.value, district_name: '' })}>
              <option value="">Choose…</option>
              {regions.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
            </select>
          </Field>
          <Field label="District (optional)">
            <select className={inputClass()} value={form.district_name} disabled={!districts.length} onChange={(event) => set({ district_name: event.target.value })}>
              <option value="">Whole region</option>
              {districts.map((item) => <option key={item.code} value={item.name}>{item.name}</option>)}
            </select>
          </Field>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Address or landmark"><input className={inputClass()} value={form.address} onChange={(event) => set({ address: event.target.value })} /></Field>
        <Field label="Office phone"><input className={inputClass()} inputMode="tel" value={form.phone} onChange={(event) => set({ phone: event.target.value })} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Morning cutoff"><input type="time" className={inputClass()} value={form.morning_cutoff} onChange={(event) => set({ morning_cutoff: event.target.value })} /></Field>
        <Field label="Margin floor (%)" hint="Below this a supervisor approves."><input inputMode="decimal" className={inputClass()} value={form.margin_floor_pct} onChange={(event) => set({ margin_floor_pct: event.target.value.replace(/[^\d.]/g, '') })} /></Field>
        <Field label="Usual delivery fee (TZS)"><input inputMode="numeric" className={inputClass()} value={form.default_delivery_fee} onChange={(event) => set({ default_delivery_fee: event.target.value.replace(/[^\d]/g, '') })} /></Field>
      </div>
      {mall && <Seg label="Status" value={form.active ? 'open' : 'closed'} onChange={(value) => set({ active: value === 'open' })} options={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }]} />}
      {!mall && <p className="text-[13px] text-[#3D4A42]">Staff see this mall when their work area in Admin → Team covers its region.</p>}
      {error && <Notice tone="red">{error}</Notice>}
      <Btn className="w-full" busy={busy} disabled={!form.name.trim() || (!mall && (!form.region_code || form.code.length < 2))} onClick={() => void save()}>{mall ? 'Save changes' : 'Open the mall'}</Btn>
      <p className="text-[12px] text-[#3D4A42]">Every change is recorded in the audit trail.</p>
    </motion.div>
  );
}
