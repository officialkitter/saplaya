'use client';

import { userFacingMessage } from '@/lib/user-facing-error';
import { motion } from 'framer-motion';
import { BookOpen, Percent, Plus, Save, TicketPercent, TrendingUp } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Guarded, PageHeader, Panel } from '@/components/admin/Guard';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Fields';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/format';
import { DEFAULT_PRICING, priceSteps, type OnlinePricing } from '@/lib/online-pricing';
import { useToast } from '@/lib/store';
import { fetchAdmin } from '@/lib/supabase';

type PreviewRow = { id: string; name: string; category: string; unit: string; store: number; online: number; change_pct: number };
type Preview = { categories: string[]; rows: PreviewRow[] };
type PromoCode = {
  id: string; code: string; title: string; notes: string | null; kind: 'percent' | 'amount' | 'free_delivery'; value: number;
  max_discount: number | null; min_subtotal: number; starts_at: string | null; ends_at: string | null; max_uses: number | null;
  per_customer_limit: number; first_order_only: boolean; channels: ('web' | 'app' | 'assisted')[]; active: boolean;
  uses: number; discount_given: number; created_by_name: string | null;
};

const TABS = [
  { id: 'pricing', label: 'Online pricing', icon: Percent },
  { id: 'promos', label: 'Promo codes', icon: TicketPercent },
  { id: 'guide', label: 'How it works', icon: BookOpen },
] as const;
type Tab = (typeof TABS)[number]['id'];

const tzs = (value: number) => `TZS ${Math.round(value).toLocaleString('en-US')}`;
const toLocalInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);

/** A clear on/off switch: green when on. */
function Switch({ on, onChange, label }: { on: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn('relative h-8 w-14 shrink-0 rounded-full transition', on ? 'bg-leaf' : 'bg-[#CFD8DC]')}
    >
      <motion.span layout transition={{ type: 'spring', stiffness: 500, damping: 32 }} className={cn('absolute top-1 h-6 w-6 rounded-full bg-white shadow', on ? 'right-1' : 'left-1')} />
    </button>
  );
}

function Rule({ title, hint, on, onToggle, children }: { title: string; hint: string; on: boolean; onToggle: (value: boolean) => void; children?: React.ReactNode }) {
  return (
    <div className={cn('rounded-2xl border p-4 transition', on ? 'border-leaf/30 bg-white' : 'border-line bg-white/60')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-base font-extrabold">{title}</h3>
          <p className="text-sm text-ink-mute">{hint}</p>
        </div>
        <Switch on={on} onChange={onToggle} label={title} />
      </div>
      {on && children && <div className="mt-3 grid gap-3">{children}</div>}
    </div>
  );
}

function PricingTab() {
  const push = useToast((s) => s.push);
  const [saved, setSaved] = useState<OnlinePricing | null>(null);
  const [draft, setDraft] = useState<OnlinePricing>(DEFAULT_PRICING);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [example, setExample] = useState(1034);
  const [onlyJumps, setOnlyJumps] = useState(false);

  useEffect(() => {
    let active = true;
    fetchAdmin<{ online_pricing: OnlinePricing } & Preview>('/admin/pricing')
      .then((result) => {
        if (!active) return;
        setSaved(result.online_pricing);
        setDraft(result.online_pricing);
        setPreview({ categories: result.categories, rows: result.rows });
      })
      .catch((cause) => { if (active) setError(userFacingMessage(cause, 'Could not load pricing.')); });
    return () => { active = false; };
  }, []);

  const dirty = saved !== null && JSON.stringify(saved) !== JSON.stringify(draft);
  // Re-price the table a moment after each change, before anything is saved.
  useEffect(() => {
    if (!saved || !dirty) return;
    const timer = window.setTimeout(() => {
      fetchAdmin<Preview>('/admin/pricing/preview', { method: 'POST', body: JSON.stringify({ online_pricing: draft }) })
        .then(setPreview)
        .catch(() => undefined);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [draft, dirty, saved]);

  const set = useCallback(<K extends keyof OnlinePricing>(key: K, value: Partial<OnlinePricing[K]>) => {
    setDraft((current) => ({ ...current, [key]: { ...current[key], ...value } }));
  }, []);

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await fetchAdmin<{ online_pricing: OnlinePricing }>('/admin/pricing', { method: 'PUT', body: JSON.stringify({ online_pricing: draft }) });
      setSaved(result.online_pricing);
      setDraft(result.online_pricing);
      push('Online prices updated. The website and app show them now.');
    } catch (cause) {
      setError(userFacingMessage(cause, 'Could not save pricing.'));
    } finally {
      setBusy(false);
    }
  };

  const categories = preview?.categories ?? [];
  const { steps, final } = priceSteps(example, draft);
  const rows = useMemo(() => (preview?.rows ?? []).filter((row) => !onlyJumps || row.change_pct > 25), [preview, onlyJumps]);
  const jumps = (preview?.rows ?? []).filter((row) => row.change_pct > 25).length;

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="grid content-start gap-3">
        <Rule title="Online markup" hint="Added to the store price on the website and the app. Store, office and point-of-sale prices stay as entered." on={draft.markup.enabled} onToggle={(enabled) => set('markup', { enabled })}>
          <Field label="Markup (%)"><Input type="number" min={0} max={100} step={0.5} value={draft.markup.percent} onChange={(event) => set('markup', { percent: Number(event.target.value) })} /></Field>
        </Rule>
        <Rule title="Clean round prices" hint="Online prices are rounded up so they end in 00 (1,034 becomes 1,200). A customer buying 1 or 10 pays the same clean price per unit." on={draft.round.enabled} onToggle={(enabled) => set('round', { enabled })}>
          <Field label="Round up to the next">
            <Select value={draft.round.to} onChange={(event) => set('round', { to: Number(event.target.value) as OnlinePricing['round']['to'] })}>
              {[50, 100, 500, 1000].map((step) => <option key={step} value={step}>{step.toLocaleString('en-US')} TZS</option>)}
            </Select>
          </Field>
        </Rule>
        <Rule title="Market adjustment" hint="For seasons, shortages and price swings at the market. Raise or lower online prices for everything, or for one category, without editing each product." on={draft.season.enabled} onToggle={(enabled) => set('season', { enabled })}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="All products (%)" hint="Use a minus to lower, e.g. -5"><Input type="number" min={-50} max={100} step={0.5} value={draft.season.percent} onChange={(event) => set('season', { percent: Number(event.target.value) })} /></Field>
            <Field label="Reason (staff only)"><Input value={draft.season.note} maxLength={200} placeholder="Short rains, tomato shortage" onChange={(event) => set('season', { note: event.target.value })} /></Field>
          </div>
          {categories.length > 0 && (
            <div>
              <p className="mb-1.5 text-sm font-bold">Per category, on top (%)</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {categories.map((category) => (
                  <label key={category} className="flex items-center justify-between gap-2 rounded-xl bg-[#F6F8F3] px-3 py-2 text-sm font-bold">
                    <span className="truncate">{category}</span>
                    <input
                      type="number" min={-50} max={100} step={0.5}
                      value={draft.season.categories[category] ?? ''}
                      placeholder="0"
                      onChange={(event) => {
                        const next = { ...draft.season.categories };
                        if (event.target.value === '' || Number(event.target.value) === 0) delete next[category]; else next[category] = Number(event.target.value);
                        set('season', { categories: next });
                      }}
                      className="w-20 rounded-lg border border-line px-2 py-1 text-right"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
        </Rule>
        <Rule title="Offer" hint="A discount shoppers see as a struck-through price. Use it to stay ahead of the market and reward loyal customers." on={draft.offer.enabled} onToggle={(enabled) => set('offer', { enabled })}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Discount (%)"><Input type="number" min={0} max={90} step={0.5} value={draft.offer.percent} onChange={(event) => set('offer', { percent: Number(event.target.value) })} /></Field>
            <Field label="Name shoppers see"><Input value={draft.offer.label} maxLength={60} placeholder="Weekend fresh deal" onChange={(event) => set('offer', { label: event.target.value })} /></Field>
            <Field label="Starts (optional)"><Input type="datetime-local" value={toLocalInput(draft.offer.starts_at)} onChange={(event) => set('offer', { starts_at: fromLocalInput(event.target.value) })} /></Field>
            <Field label="Ends (optional)"><Input type="datetime-local" value={toLocalInput(draft.offer.ends_at)} onChange={(event) => set('offer', { ends_at: fromLocalInput(event.target.value) })} /></Field>
          </div>
          {categories.length > 0 && (
            <div>
              <p className="mb-1.5 text-sm font-bold">Only these categories <span className="font-normal text-ink-mute">(none chosen = everything)</span></p>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((category) => {
                  const chosen = draft.offer.categories.includes(category);
                  return (
                    <button key={category} type="button" aria-pressed={chosen}
                      onClick={() => set('offer', { categories: chosen ? draft.offer.categories.filter((item) => item !== category) : [...draft.offer.categories, category] })}
                      className={cn('rounded-full px-3 py-1.5 text-sm font-bold ring-1 transition', chosen ? 'bg-leaf text-white ring-leaf' : 'bg-white text-ink ring-line hover:ring-leaf')}>
                      {category}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </Rule>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/90 p-3 shadow-lift backdrop-blur">
          <p className="text-sm font-bold text-ink-soft">{dirty ? 'Not saved yet. The table shows what shoppers would pay.' : 'Saved. Shoppers see these prices.'}</p>
          <div className="flex gap-2">
            {dirty && <Button variant="ghost" onClick={() => saved && setDraft(saved)}>Undo</Button>}
            <Button icon={<Save size={17} />} disabled={!dirty || busy} onClick={() => void save()}>{busy ? 'Saving...' : 'Save prices'}</Button>
          </div>
        </div>
      </div>

      <div className="grid content-start gap-4">
        <Panel title="Worked example" subtitle="How one store price becomes the online price.">
          <Field label="Store price (TZS)"><Input type="number" min={1} value={example} onChange={(event) => setExample(Math.max(1, Number(event.target.value) || 1))} /></Field>
          <ol className="mt-3 grid gap-1.5 text-sm">
            {steps.map((step, index) => (
              <li key={step.label} className={cn('flex justify-between gap-3 rounded-xl px-3 py-2', index === steps.length - 1 ? 'bg-leaf text-white font-extrabold' : 'bg-[#F6F8F3]')}>
                <span>{step.label}</span><span>{index === steps.length - 1 ? tzs(final) : step.value.toLocaleString('en-US', { maximumFractionDigits: 1 })}</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-sm text-ink-mute">In the store, the eOffice and the point of sale this item stays {tzs(example)}.</p>
        </Panel>
        <Panel
          title="Every product, store vs online"
          subtitle={jumps ? `${jumps} cheap item${jumps === 1 ? '' : 's'} rise more than 25% online because of rounding. Consider a 50 TZS step or a new store price.` : 'No item rises more than 25% online.'}
          action={<label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={onlyJumps} onChange={(event) => setOnlyJumps(event.target.checked)} /> Big jumps only</label>}
        >
          <div className="max-h-[32rem] overflow-auto rounded-xl border border-line">
            <table className="w-full min-w-[30rem] text-sm">
              <thead className="sticky top-0 bg-white text-left text-xs uppercase tracking-wide text-ink-mute">
                <tr><th className="px-3 py-2">Product</th><th className="px-3 py-2 text-right">Store</th><th className="px-3 py-2 text-right">Online</th><th className="px-3 py-2 text-right">Change</th></tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className={cn('border-t border-line', row.change_pct > 25 && 'bg-sun-soft')}>
                    <td className="px-3 py-2"><span className="font-bold">{row.name}</span><span className="block text-xs text-ink-mute">{row.category} · per {row.unit}</span></td>
                    <td className="px-3 py-2 text-right tabular-nums">{row.store.toLocaleString('en-US')}</td>
                    <td className="px-3 py-2 text-right font-extrabold tabular-nums text-leaf-deep">{row.online.toLocaleString('en-US')}</td>
                    <td className={cn('px-3 py-2 text-right tabular-nums font-bold', row.change_pct > 25 ? 'text-[#B26A00]' : row.change_pct < 0 ? 'text-red-700' : 'text-ink-soft')}>{row.change_pct > 0 ? '+' : ''}{row.change_pct}%</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-ink-mute">{preview ? 'Nothing to show.' : 'Loading prices...'}</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}

const EMPTY_PROMO = {
  code: '', title: '', notes: '', kind: 'percent' as PromoCode['kind'], value: 10, max_discount: '', min_subtotal: 0,
  starts_at: '', ends_at: '', max_uses: '', per_customer_limit: 1, first_order_only: false, channels: ['web', 'app'] as PromoCode['channels'], active: true,
};

function promoSummary(promo: Pick<PromoCode, 'kind' | 'value' | 'max_discount' | 'min_subtotal'>) {
  const what = promo.kind === 'percent' ? `${promo.value}% off items` : promo.kind === 'amount' ? `${tzs(promo.value)} off` : 'Free delivery';
  return [what, promo.max_discount ? `up to ${tzs(promo.max_discount)}` : '', promo.min_subtotal ? `on ${tzs(promo.min_subtotal)} or more` : ''].filter(Boolean).join(', ');
}

function PromosTab() {
  const push = useToast((s) => s.push);
  const [codes, setCodes] = useState<PromoCode[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_PROMO);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    fetchAdmin<PromoCode[]>('/admin/promo-codes').then(setCodes).catch((cause) => setError(userFacingMessage(cause, 'Could not load promo codes.')));
  }, []);
  useEffect(load, [load]);

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      await fetchAdmin('/admin/promo-codes', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          notes: form.notes.trim() || null,
          max_discount: form.max_discount === '' ? null : Number(form.max_discount),
          max_uses: form.max_uses === '' ? null : Number(form.max_uses),
          starts_at: fromLocalInput(form.starts_at),
          ends_at: fromLocalInput(form.ends_at),
          value: form.kind === 'free_delivery' ? 0 : Number(form.value),
        }),
      });
      push(`Promo code ${form.code.toUpperCase()} is live.`);
      setOpen(false);
      setForm(EMPTY_PROMO);
      load();
    } catch (cause) {
      setError(userFacingMessage(cause, 'Could not save the promo code.'));
    } finally {
      setBusy(false);
    }
  };
  const toggle = async (promo: PromoCode) => {
    try {
      await fetchAdmin(`/admin/promo-codes/${promo.id}`, { method: 'PATCH', body: JSON.stringify({ active: !promo.active }) });
      load();
    } catch (cause) {
      push(userFacingMessage(cause, 'Could not change the promo code.'));
    }
  };
  const remove = async (promo: PromoCode) => {
    if (!window.confirm(promo.uses ? `${promo.code} has been used, so it will be switched off and kept for the records.` : `Delete ${promo.code}?`)) return;
    try {
      await fetchAdmin(`/admin/promo-codes/${promo.id}`, { method: 'DELETE' });
      load();
    } catch (cause) {
      push(userFacingMessage(cause, 'Could not delete the promo code.'));
    }
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-ink-soft">Codes work on the website and the app. Each code is checked when the shopper applies it and again inside the order, so limits can never be passed.</p>
        <Button icon={<Plus size={17} />} onClick={() => { setForm(EMPTY_PROMO); setOpen(true); }}>New promo code</Button>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {(codes ?? []).map((promo) => {
          const ended = promo.ends_at && Date.parse(promo.ends_at) <= Date.now();
          const full = promo.max_uses !== null && promo.uses >= promo.max_uses;
          const state = !promo.active ? 'Off' : ended ? 'Ended' : full ? 'Used up' : promo.starts_at && Date.parse(promo.starts_at) > Date.now() ? 'Scheduled' : 'Live';
          return (
            <article key={promo.id} className={cn('relative overflow-hidden rounded-3xl border bg-white p-4 shadow-soft', state === 'Live' ? 'border-leaf/30' : 'border-line opacity-90')}>
              <span aria-hidden className="absolute -right-6 -top-6 h-20 w-20 rounded-full bg-sun/30" />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-lg font-extrabold tracking-widest text-leaf-deep">{promo.code}</p>
                  <p className="truncate text-sm font-bold">{promo.title}</p>
                </div>
                <span className={cn('relative rounded-full px-2.5 py-1 text-xs font-extrabold', state === 'Live' ? 'bg-leaf text-white' : state === 'Scheduled' ? 'bg-sun text-ink' : 'bg-[#ECEFF1] text-ink-soft')}>{state}</span>
              </div>
              <p className="mt-2 text-sm">{promoSummary(promo)}</p>
              <p className="mt-1 text-xs text-ink-mute">
                {promo.first_order_only ? 'First order only. ' : ''}{promo.per_customer_limit === 1 ? 'Once per customer. ' : `${promo.per_customer_limit} times per customer. `}
                {promo.channels.map((channel) => (channel === 'assisted' ? 'team orders' : channel === 'app' ? 'app' : 'website')).join(', ')}.
                {promo.ends_at ? ` Ends ${new Date(promo.ends_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.` : ''}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-center">
                <div className="rounded-2xl bg-[#F6F8F3] p-2"><p className="text-lg font-extrabold">{promo.uses}{promo.max_uses ? <span className="text-sm text-ink-mute"> / {promo.max_uses}</span> : null}</p><p className="text-xs text-ink-mute">Orders</p></div>
                <div className="rounded-2xl bg-[#F6F8F3] p-2"><p className="text-lg font-extrabold">{tzs(promo.discount_given)}</p><p className="text-xs text-ink-mute">Given</p></div>
              </div>
              {promo.notes && <p className="mt-2 rounded-xl bg-sun-soft p-2 text-xs text-ink-soft">{promo.notes}</p>}
              <div className="mt-3 flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm font-bold"><Switch on={promo.active} onChange={() => void toggle(promo)} label={`${promo.code} on or off`} /> {promo.active ? 'On' : 'Off'}</label>
                <button type="button" onClick={() => void remove(promo)} className="rounded-full px-3 py-1.5 text-sm font-bold text-ink-mute ring-1 ring-line transition hover:bg-[#C62828] hover:text-white hover:ring-[#C62828]">Remove</button>
              </div>
            </article>
          );
        })}
      </div>
      {codes && !codes.length && <p className="rounded-3xl border border-dashed border-line bg-white p-8 text-center text-ink-mute">No promo codes yet. Create one to reward loyal customers or win new ones.</p>}

      <Modal open={open} onClose={() => setOpen(false)} title="New promo code" wide>
        <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void create(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Code" hint="3 to 20 letters and numbers, e.g. KARIBU10"><Input required value={form.code} maxLength={20} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} className="font-mono tracking-widest" /></Field>
            <Field label="Name shoppers see"><Input required value={form.title} maxLength={80} placeholder="Welcome to Saplaya" onChange={(event) => setForm({ ...form, title: event.target.value })} /></Field>
            <Field label="Type">
              <Select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as PromoCode['kind'] })}>
                <option value="percent">Percent off items</option>
                <option value="amount">Fixed amount off</option>
                <option value="free_delivery">Free delivery</option>
              </Select>
            </Field>
            {form.kind !== 'free_delivery' && (
              <Field label={form.kind === 'percent' ? 'Percent off (1 to 90)' : 'Amount off (TZS)'}><Input type="number" required min={form.kind === 'percent' ? 1 : 100} max={form.kind === 'percent' ? 90 : undefined} value={form.value} onChange={(event) => setForm({ ...form, value: Number(event.target.value) })} /></Field>
            )}
            <Field label="Most it can take off (TZS, optional)"><Input type="number" min={100} value={form.max_discount} onChange={(event) => setForm({ ...form, max_discount: event.target.value })} /></Field>
            <Field label="Smallest basket (TZS)"><Input type="number" min={0} value={form.min_subtotal} onChange={(event) => setForm({ ...form, min_subtotal: Number(event.target.value) })} /></Field>
            <Field label="Starts (optional)"><Input type="datetime-local" value={form.starts_at} onChange={(event) => setForm({ ...form, starts_at: event.target.value })} /></Field>
            <Field label="Ends (optional)"><Input type="datetime-local" value={form.ends_at} onChange={(event) => setForm({ ...form, ends_at: event.target.value })} /></Field>
            <Field label="Total orders allowed (optional)"><Input type="number" min={1} value={form.max_uses} onChange={(event) => setForm({ ...form, max_uses: event.target.value })} /></Field>
            <Field label="Times per customer"><Input type="number" min={1} max={100} value={form.per_customer_limit} onChange={(event) => setForm({ ...form, per_customer_limit: Number(event.target.value) })} /></Field>
          </div>
          <div className="flex flex-wrap gap-4 text-sm font-bold">
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.first_order_only} onChange={(event) => setForm({ ...form, first_order_only: event.target.checked })} /> First order only</label>
            {(['web', 'app', 'assisted'] as const).map((channel) => (
              <label key={channel} className="flex items-center gap-2">
                <input type="checkbox" checked={form.channels.includes(channel)} onChange={(event) => setForm({ ...form, channels: event.target.checked ? [...form.channels, channel] : form.channels.filter((item) => item !== channel) })} />
                {channel === 'web' ? 'Website' : channel === 'app' ? 'App' : 'Team orders'}
              </label>
            ))}
          </div>
          <Field label="Staff note (optional, never shown to shoppers)"><Input value={form.notes} maxLength={500} placeholder="Radio campaign, December" onChange={(event) => setForm({ ...form, notes: event.target.value })} /></Field>
          <p className="rounded-xl bg-[#F6F8F3] p-3 text-sm">Shoppers get: <strong>{promoSummary({ kind: form.kind, value: Number(form.value), max_discount: form.max_discount === '' ? null : Number(form.max_discount), min_subtotal: form.min_subtotal })}</strong>.</p>
          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !form.code || !form.title || !form.channels.length}>{busy ? 'Saving...' : 'Create code'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function GuideTab() {
  const items = [
    ['Two prices for every product', 'The price you enter in the catalog is the store price. The eOffice, the point of sale and orders the team places for a customer use it exactly. The website and the app show the online price, worked out from the store price by the rules on the Online pricing tab.'],
    ['Online markup', 'Covers the cost of running online orders. It is 10% unless you change it, and can be switched off at any time. Shoppers never see the word markup, only the final price.'],
    ['Clean round prices', 'Online prices are always rounded up to the next 100 TZS (or the step you choose), so every price ends in 00. Because the price per unit is round, a shopper buying one or many always gets a round total. Check the table for cheap items that jump a lot because of rounding.'],
    ['Market adjustment', 'When the season or the market moves prices (rains, shortages, a buying mistake), raise or lower online prices for everything or for one category with one number. Turn it off when the market settles. Store prices are not touched.'],
    ['Offers', 'A percentage off, for everything or chosen categories, between the dates you set. Shoppers see the old price struck through. Use it to answer a competitor or to thank loyal customers. Offers end on their own at the end date.'],
    ['Promo codes', 'Codes a shopper types at checkout: percent off items, a fixed amount off, or free delivery. You choose the smallest basket, the most it can take off, the dates, how many orders in total and how many per customer, first orders only, and where it works (website, app, team orders). Discounts are rounded down to 100 TZS so totals stay round.'],
    ['Limits that hold', 'The code is checked when applied and again inside the order itself, so it cannot be used more than allowed even if many people try at once. Orders that are cancelled give their use back. A used code cannot be deleted, only switched off, so receipts and reports keep it.'],
    ['Where the discount shows', 'On the checkout total, the receipt and invoice emailed to the customer, the admin order drawer, the eOffice order (as a note and in totals) and on the packing slip, so the driver collects the right amount.'],
    ['Locations on every order', 'Shoppers must share their location before placing an order. Each order keeps two pins: where it goes and where the shopper was. If they differ, the shopper probably ordered for someone else. Both pins are on the order drawer for platform staff only.'],
    ['Farm privacy', 'Farms see a first name and the neighbourhood, enough to pack. Only the farm driver carrying the order sees the address, the pin and the phone number, and only while it is being packed or on the way.'],
    ['What customers read', 'Customers see the full rules of promo codes and offers only on the Promotions page linked in the site footer, next to the privacy policy. Nothing on this page is shown to them.'],
  ];
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {items.map(([title, text], index) => (
        <article key={title} className="rounded-3xl bg-white p-5 shadow-soft">
          <p className="flex items-center gap-2 font-display text-base font-extrabold"><span className="grid h-7 w-7 place-items-center rounded-full bg-sun text-sm text-ink">{index + 1}</span>{title}</p>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{text}</p>
        </article>
      ))}
    </div>
  );
}

export default function PricingPage() {
  const [tab, setTab] = useState<Tab>('pricing');
  return (
    <Guarded perm="settings.manage">
      <PageHeader title="Pricing and promotions" subtitle="Online prices, market adjustments, offers and promo codes, in one place." />
      {/* Hanging tabs on a gold rail. */}
      <nav aria-label="Pricing sections" className="relative mb-6 flex gap-2 overflow-x-auto px-1 pb-3 [scrollbar-width:none]">
        <span aria-hidden className="absolute inset-x-0 top-0 h-1.5 rounded-full bg-gradient-to-r from-sun-deep via-sun to-sun-deep" />
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <motion.button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={active ? 'page' : undefined}
              animate={{ y: active ? 6 : 0 }}
              className={cn('relative mt-1.5 inline-flex shrink-0 items-center gap-2 rounded-b-2xl px-4 pb-2.5 pt-3 text-sm font-extrabold shadow-soft transition', active ? 'bg-leaf-deep text-sun' : 'bg-white/80 text-ink-soft backdrop-blur hover:text-leaf-deep')}
            >
              <span aria-hidden className={cn('absolute -top-1.5 left-1/2 h-3 w-1 -translate-x-1/2 rounded-full', active ? 'bg-sun-deep' : 'bg-sun')} />
              <Icon size={16} aria-hidden /> {label}
            </motion.button>
          );
        })}
        <span className="ml-auto hidden items-center gap-1.5 self-center text-sm font-bold text-ink-mute sm:inline-flex"><TrendingUp size={15} aria-hidden /> Store prices never change here</span>
      </nav>
      {tab === 'pricing' && <PricingTab />}
      {tab === 'promos' && <PromosTab />}
      {tab === 'guide' && <GuideTab />}
    </Guarded>
  );
}
