'use client';

import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { RemoveIcon } from '@/components/ui/RemoveIcon';
import { useCallback, useEffect, useState } from 'react';
import { Guarded, PageHeader, Panel } from '@/components/admin/Guard';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Fields';
import { fetchAdmin } from '@/lib/supabase';
import { useToast } from '@/lib/store';
import { userFacingMessage } from '@/lib/user-facing-error';

type Section = 'recommended' | 'special';
type Pick = { id: string; section: Section; match: string; position: number; active: boolean };
type ComboItem = { match: string; qty: number };
type Combo = { id?: string; name: string; description: string | null; items: ComboItem[]; position: number; active: boolean };

const SECTIONS: { id: Section; title: string }[] = [
  { id: 'recommended', title: 'Recommended' },
  { id: 'special', title: 'Special for you' },
];

/** Staff choose what the Highlights page shows. Names match a product ("Tomato") or one option ("Bell pepper - Red"). */
export default function HighlightsAdminPage() {
  return (
    <Guarded perm="catalog.manage">
      <HighlightsEditor />
    </Guarded>
  );
}

function PickList({ section, title, initial, onSaved }: { section: Section; title: string; initial: string[]; onSaved: () => void }) {
  const push = useToast((state) => state.push);
  const [items, setItems] = useState(initial);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => setItems(initial), [initial]);
  const move = (index: number, by: -1 | 1) => setItems((current) => {
    const next = [...current];
    const target = index + by;
    if (target < 0 || target >= next.length) return current;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });
  const save = async () => {
    setSaving(true);
    try {
      await fetchAdmin(`/admin/highlights/picks/${section}`, { method: 'PUT', body: JSON.stringify({ matches: items }) });
      push(`${title} saved.`);
      onSaved();
    } catch (error) {
      push(userFacingMessage(error, 'Could not save.'), 'bad');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Panel title={title} subtitle="Products show in this order. A product that is out of stock is skipped." action={<Button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>}>
      <ol className="space-y-1.5">
        {items.map((item, index) => (
          <li key={`${item}-${index}`} className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2">
            <span className="w-6 text-sm font-bold text-ink-mute">{index + 1}</span>
            <span className="flex-1 font-semibold text-ink">{item}</span>
            <button type="button" aria-label={`Move ${item} up`} onClick={() => move(index, -1)} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-leaf-soft"><ArrowUp size={16} /></button>
            <button type="button" aria-label={`Move ${item} down`} onClick={() => move(index, 1)} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-leaf-soft"><ArrowDown size={16} /></button>
            <button type="button" aria-label={`Remove ${item}`} onClick={() => setItems((current) => current.filter((_, i) => i !== index))} className="grid h-9 w-9 place-items-center rounded-lg text-red-700 hover:bg-red-50"><RemoveIcon size={16} /></button>
          </li>
        ))}
      </ol>
      <form className="mt-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); const value = draft.trim(); if (value && items.length < 40) { setItems((current) => [...current, value]); setDraft(''); } }}>
        <Input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Product, e.g. Tomato or Bell pepper - Red" maxLength={80} aria-label={`Add to ${title}`} className="flex-1" />
        <Button type="submit" variant="ghost"><Plus size={16} /> Add</Button>
      </form>
    </Panel>
  );
}

function ComboEditor({ combo, onSaved }: { combo: Combo; onSaved: () => void }) {
  const push = useToast((state) => state.push);
  const [value, setValue] = useState(combo);
  const [saving, setSaving] = useState(false);
  useEffect(() => setValue(combo), [combo]);
  const setItem = (index: number, patch: Partial<ComboItem>) => setValue((current) => ({ ...current, items: current.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) }));
  const save = async () => {
    const items = value.items.filter((item) => item.match.trim() && item.qty > 0).map((item) => ({ match: item.match.trim(), qty: item.qty }));
    if (!value.name.trim() || items.length < 2) { push('A combo needs a name and at least two products.', 'bad'); return; }
    setSaving(true);
    try {
      const body = JSON.stringify({ name: value.name.trim(), description: value.description?.trim() || null, items, position: value.position, active: value.active });
      if (value.id) await fetchAdmin(`/admin/highlights/combos/${value.id}`, { method: 'PATCH', body });
      else await fetchAdmin('/admin/highlights/combos', { method: 'POST', body });
      push('Combo saved.');
      onSaved();
    } catch (error) {
      push(userFacingMessage(error, 'Could not save the combo.'), 'bad');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
        <Input value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} placeholder="Combo name" maxLength={60} aria-label="Combo name" />
        <Input value={value.description ?? ''} onChange={(event) => setValue({ ...value, description: event.target.value })} placeholder="Short description" maxLength={200} aria-label="Combo description" />
        <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={value.active} onChange={(event) => setValue({ ...value, active: event.target.checked })} /> Shown</label>
      </div>
      <ul className="mt-3 space-y-1.5">
        {value.items.map((item, index) => (
          <li key={index} className="flex gap-2">
            <Input value={item.match} onChange={(event) => setItem(index, { match: event.target.value })} placeholder="Product" maxLength={80} aria-label="Product" className="flex-1" />
            <Input type="number" inputMode="decimal" min={0.25} step={0.25} value={item.qty} onChange={(event) => setItem(index, { qty: Number(event.target.value) })} aria-label="Amount" className="w-24" />
            <button type="button" aria-label="Remove product" onClick={() => setValue({ ...value, items: value.items.filter((_, i) => i !== index) })} className="grid h-11 w-11 place-items-center rounded-lg text-red-700 hover:bg-red-50"><RemoveIcon size={16} /></button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-ink-mute">The first product is the main one: the combo is hidden while it is out of stock. Amounts are in each product&apos;s own unit and are rounded so every item is worth at least TSh 500.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="ghost" onClick={() => setValue({ ...value, items: [...value.items, { match: '', qty: 1 }] })}><Plus size={16} /> Add product</Button>
        <Button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save combo'}</Button>
      </div>
    </div>
  );
}

function HighlightsEditor() {
  const push = useToast((state) => state.push);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    try {
      const data = await fetchAdmin<{ picks: Pick[]; combos: Combo[] }>('/admin/highlights');
      setPicks(data.picks);
      setCombos(data.combos);
      setLoaded(true);
    } catch (error) {
      push(userFacingMessage(error, 'Could not load highlights.'), 'bad');
    }
  }, [push]);
  useEffect(() => { void load(); }, [load]);
  const listFor = (section: Section) => picks.filter((pick) => pick.section === section && pick.active).sort((a, b) => a.position - b.position).map((pick) => pick.match);
  return (
    <>
      <PageHeader title="Highlights" subtitle="Choose the products and combos shoppers see on the Highlights page. Trending, Picked for you and Budget basics fill themselves from orders and prices." />
      {loaded && (
        <div className="space-y-6">
          <div className="grid gap-6 xl:grid-cols-2">
            {SECTIONS.map((section) => <PickList key={section.id} section={section.id} title={section.title} initial={listFor(section.id)} onSaved={() => void load()} />)}
          </div>
          <Panel title="Combos" subtitle="Ready baskets priced at today's prices." action={<Button variant="ghost" onClick={() => setCombos((current) => [...current, { name: '', description: null, items: [{ match: '', qty: 1 }, { match: '', qty: 1 }], position: current.length + 1, active: true }])}><Plus size={16} /> New combo</Button>}>
            <div className="space-y-3">
              {combos.map((combo, index) => <ComboEditor key={combo.id ?? `new-${index}`} combo={combo} onSaved={() => void load()} />)}
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}
