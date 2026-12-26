'use client';

import { ArrowDown, ArrowUp, Check, Eye, EyeOff, Plus, Search, Trash2, Users, Wand2 } from 'lucide-react';
import { RemoveIcon } from '@/components/ui/RemoveIcon';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Guarded, PageHeader, Panel } from '@/components/admin/Guard';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Fields';
import { fetchAdmin } from '@/lib/supabase';
import { useToast } from '@/lib/store';
import { cn } from '@/lib/format';
import { userFacingMessage } from '@/lib/user-facing-error';

type Section = 'recommended' | 'special';
type Pick = { id: string; section: Section; match: string; position: number; active: boolean };
type ComboItem = { match: string; qty: number };
type Combo = { id?: string; key: string; name: string; description: string | null; items: ComboItem[]; position: number; active: boolean };
type Option = { name: string; kind: 'product' | 'option'; category: string; unit: string; price: number; stock: number; image_url: string | null };
type Preview = { shown: boolean; total: number; missing: string[]; main_missing: boolean; lines: { name: string; qty: number; unit: string; total: number; image_url: string | null }[] };
type Meal = { template: string; name: string; description: string; items: ComboItem[]; preview: Preview };
type Suggestions = { people: number; meals: Meal[]; picks: Record<Section, string[]> };

const SECTIONS: { id: Section; title: string; hint: string }[] = [
  { id: 'recommended', title: 'Recommended', hint: 'Everyday staples shoppers buy every week.' },
  { id: 'special', title: 'Special for you', hint: 'Something fresh and a little different.' },
];
const PEOPLE = [1, 2, 4, 6, 10];
const tzs = (value: number) => `TSh ${Math.round(value).toLocaleString('en')}`;
const newKey = () => Math.random().toString(36).slice(2);
const qtyText = (qty: number, unit: string) => `${Number.isInteger(qty) ? qty : qty.toFixed(2).replace(/0$/, '')} ${unit}`;

/** Staff choose what the Highlights page shows, from a searchable list of what is in stock. */
export default function HighlightsAdminPage() {
  return (
    <Guarded perm="catalog.manage">
      <HighlightsEditor />
    </Guarded>
  );
}

function Thumb({ src, name, size = 36 }: { src: string | null; name: string; size?: number }) {
  return (
    <span className="grid shrink-0 place-items-center overflow-hidden rounded-lg bg-leaf-soft text-[10px] font-bold text-leaf-deep" style={{ width: size, height: size }}>
      {src
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={src} alt="" className="h-full w-full object-contain" loading="lazy" />
        : name.slice(0, 2)}
    </span>
  );
}

/** Type to search, then click: every product and option that Highlights can show, with photo and price. */
function ProductPicker({ options, onPick, exclude = [], placeholder = 'Search products to add', autoFocus = false }: {
  options: Option[]; onPick: (name: string) => void; exclude?: string[]; placeholder?: string; autoFocus?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const taken = useMemo(() => new Set(exclude.map((name) => name.toLowerCase())), [exclude]);
  const results = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return options
      .filter((option) => !taken.has(option.name.toLowerCase()))
      .filter((option) => words.every((word) => `${option.name} ${option.category}`.toLowerCase().includes(word)))
      .slice(0, 30);
  }, [options, query, taken]);
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const choose = (name: string) => { onPick(name); setQuery(''); setOpen(false); };
  return (
    <div ref={box} className="relative">
      <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute" />
      <Input
        value={query}
        autoFocus={autoFocus}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); if (results[0]) choose(results[0].name); }
          if (event.key === 'Escape') setOpen(false);
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="pl-9"
      />
      {open && (
        <ul role="listbox" className="absolute z-30 mt-1 max-h-80 w-full overflow-auto rounded-xl border border-line bg-white p-1 shadow-xl">
          {results.length ? results.map((option) => (
            <li key={option.name}>
              <button type="button" role="option" aria-selected={false} onClick={() => choose(option.name)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-leaf-soft">
                <Thumb src={option.image_url} name={option.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink">{option.name}</span>
                  <span className="block truncate text-xs text-ink-mute">{option.kind === 'product' ? 'Best-value option' : 'This option only'} · {option.category}</span>
                </span>
                <span className="shrink-0 text-right text-xs">
                  <span className="block font-bold text-leaf-deep">{tzs(option.price)}/{option.unit}</span>
                  <span className={cn('block', option.stock > 0 ? 'text-ink-mute' : 'font-bold text-red-700')}>{option.stock > 0 ? `${option.stock.toLocaleString('en')} in stock` : 'Out of stock'}</span>
                </span>
              </button>
            </li>
          )) : <li className="px-3 py-3 text-sm text-ink-mute">No product found. Check it is listed and in stock on the Products page.</li>}
        </ul>
      )}
    </div>
  );
}

function PickList({ section, options, initial, suggested, onSaved }: { section: (typeof SECTIONS)[number]; options: Option[]; initial: string[]; suggested: string[]; onSaved: () => void }) {
  const push = useToast((state) => state.push);
  const [items, setItems] = useState(initial);
  const [saving, setSaving] = useState(false);
  useEffect(() => setItems(initial), [initial]);
  const byName = useMemo(() => new Map(options.map((option) => [option.name.toLowerCase(), option])), [options]);
  const dirty = items.join('|') !== initial.join('|');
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
      await fetchAdmin(`/admin/highlights/picks/${section.id}`, { method: 'PUT', body: JSON.stringify({ matches: items }) });
      push(`${section.title} saved. Shoppers see it within a minute.`);
      onSaved();
    } catch (error) {
      push(userFacingMessage(error, 'Could not save.'), 'bad');
    } finally {
      setSaving(false);
    }
  };
  const fill = () => {
    const have = new Set(items.map((item) => item.toLowerCase()));
    const extra = suggested.filter((name) => !have.has(name.toLowerCase()));
    if (!extra.length) { push('Everything we would suggest is already on the list.'); return; }
    setItems((current) => [...current, ...extra].slice(0, 40));
    push(`Added ${extra.length} in-stock product${extra.length === 1 ? '' : 's'}. Review, then save.`);
  };
  return (
    <Panel
      title={section.title}
      subtitle={section.hint}
      action={(
        <div className="flex gap-2">
          <Button variant="ghost" onClick={fill}><Wand2 size={16} /> Fill for me</Button>
          <Button onClick={() => void save()} disabled={saving || !dirty}>{saving ? 'Saving…' : dirty ? 'Save' : 'Saved'}</Button>
        </div>
      )}
    >
      <ProductPicker options={options} exclude={items} onPick={(name) => setItems((current) => (current.length < 40 ? [...current, name] : current))} />
      {items.length ? (
        <ol className="mt-3 space-y-1.5">
          {items.map((item, index) => {
            const option = byName.get(item.toLowerCase());
            const out = !option || option.stock <= 0;
            return (
              <li key={`${item}-${index}`} className={cn('flex items-center gap-2 rounded-xl border bg-white px-2 py-1.5', out ? 'border-red-200 bg-red-50/40' : 'border-line')}>
                <span className="w-5 text-center text-sm font-bold text-ink-mute">{index + 1}</span>
                <Thumb src={option?.image_url ?? null} name={item} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink">{item}</span>
                  <span className={cn('block text-xs', out ? 'font-bold text-red-700' : 'text-ink-mute')}>{out ? 'Not in stock: hidden from shoppers until it is' : `${tzs(option?.price ?? 0)}/${option?.unit ?? ''}`}</span>
                </span>
                <button type="button" aria-label={`Move ${item} up`} onClick={() => move(index, -1)} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-leaf-soft"><ArrowUp size={16} /></button>
                <button type="button" aria-label={`Move ${item} down`} onClick={() => move(index, 1)} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-leaf-soft"><ArrowDown size={16} /></button>
                <button type="button" aria-label={`Remove ${item}`} onClick={() => setItems((current) => current.filter((_, i) => i !== index))} className="grid h-9 w-9 place-items-center rounded-lg text-red-700 hover:bg-red-50"><RemoveIcon size={16} /></button>
              </li>
            );
          })}
        </ol>
      ) : <p className="mt-3 rounded-xl bg-milk px-3 py-4 text-sm text-ink-mute">Nothing here yet. Search above, or press Fill for me to start with what is in stock.</p>}
    </Panel>
  );
}

function ComboCard({ combo, options, preview, onChange, onSaved, onRemoved }: {
  combo: Combo; options: Option[]; preview: Preview | undefined; onChange: (combo: Combo) => void; onSaved: () => void; onRemoved: () => void;
}) {
  const push = useToast((state) => state.push);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(Boolean(combo.id));
  const byName = useMemo(() => new Map(options.map((option) => [option.name.toLowerCase(), option])), [options]);
  const update = (patch: Partial<Combo>) => { setSaved(false); onChange({ ...combo, ...patch }); };
  const setItem = (index: number, patch: Partial<ComboItem>) => update({ items: combo.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) });
  const save = async () => {
    const items = combo.items.filter((item) => item.match.trim() && item.qty > 0).map((item) => ({ match: item.match.trim(), qty: item.qty }));
    if (!combo.name.trim() || items.length < 2) { push('A combo needs a name and at least two products.', 'bad'); return; }
    setSaving(true);
    try {
      const body = JSON.stringify({ name: combo.name.trim(), description: combo.description?.trim() || null, items, position: combo.position, active: combo.active });
      if (combo.id) await fetchAdmin(`/admin/highlights/combos/${combo.id}`, { method: 'PATCH', body });
      else await fetchAdmin('/admin/highlights/combos', { method: 'POST', body });
      setSaved(true);
      push(`${combo.name.trim()} saved.`);
      onSaved();
    } catch (error) {
      push(userFacingMessage(error, 'Could not save the combo.'), 'bad');
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!combo.id) { onRemoved(); return; }
    if (!window.confirm(`Delete the combo "${combo.name}"? Shoppers will no longer see it.`)) return;
    try {
      await fetchAdmin(`/admin/highlights/combos/${combo.id}`, { method: 'DELETE' });
      push('Combo deleted.');
      onRemoved();
    } catch (error) {
      push(userFacingMessage(error, 'Could not delete the combo.'), 'bad');
    }
  };
  const status = !combo.active ? { text: 'Hidden', tone: 'bg-milk text-ink-mute' }
    : preview?.main_missing ? { text: `Not showing: ${combo.items[0]?.match || 'the main product'} is out of stock`, tone: 'bg-red-50 text-red-700' }
      : preview && !preview.shown ? { text: 'Not showing: needs two products in stock', tone: 'bg-red-50 text-red-700' }
        : { text: 'Live on Highlights', tone: 'bg-leaf-soft text-leaf-deep' };
  return (
    <article className="rounded-2xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-start gap-2">
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_1.4fr]">
          <Input value={combo.name} onChange={(event) => update({ name: event.target.value })} placeholder="Combo name, e.g. Pilau pot for 4" maxLength={60} aria-label="Combo name" />
          <Input value={combo.description ?? ''} onChange={(event) => update({ description: event.target.value })} placeholder="Short description" maxLength={200} aria-label="Combo description" />
        </div>
        <span className={cn('rounded-full px-3 py-1 text-xs font-bold', status.tone)}>{status.text}</span>
      </div>

      <ul className="mt-3 space-y-1.5">
        {combo.items.map((item, index) => {
          const option = byName.get(item.match.toLowerCase());
          const line = preview?.lines.find((entry) => entry.name.toLowerCase() === item.match.toLowerCase()) ?? (option ? preview?.lines.find((entry) => entry.name.toLowerCase().startsWith(item.match.toLowerCase())) : undefined);
          const missing = preview?.missing.some((name) => name.toLowerCase() === item.match.toLowerCase());
          return (
            <li key={index} className={cn('flex items-center gap-2 rounded-xl border px-2 py-1.5', missing ? 'border-red-200 bg-red-50/40' : 'border-line')}>
              <Thumb src={option?.image_url ?? line?.image_url ?? null} name={item.match || '?'} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-ink">{item.match}{index === 0 && <span className="ml-2 rounded bg-sun-soft px-1.5 text-[10px] font-bold uppercase text-ink">Main</span>}</span>
                <span className={cn('block text-xs', missing ? 'font-bold text-red-700' : 'text-ink-mute')}>
                  {missing ? 'Out of stock: left out for now' : line ? `${qtyText(line.qty, line.unit)} · ${tzs(line.total)}` : option ? `${tzs(option.price)}/${option.unit}` : ''}
                </span>
              </span>
              <Input type="number" inputMode="decimal" min={0.25} step={0.25} value={item.qty} onChange={(event) => setItem(index, { qty: Number(event.target.value) })} aria-label={`Amount of ${item.match}`} className="w-20" />
              <span className="w-10 text-xs text-ink-mute">{option?.unit ?? ''}</span>
              <button type="button" aria-label={`Make ${item.match} the main product`} title="Make main" disabled={index === 0} onClick={() => update({ items: [item, ...combo.items.filter((_, i) => i !== index)] })} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-leaf-soft disabled:opacity-30"><ArrowUp size={16} /></button>
              <button type="button" aria-label={`Remove ${item.match}`} onClick={() => update({ items: combo.items.filter((_, i) => i !== index) })} className="grid h-9 w-9 place-items-center rounded-lg text-red-700 hover:bg-red-50"><RemoveIcon size={16} /></button>
            </li>
          );
        })}
      </ul>
      <div className="mt-2">
        <ProductPicker options={options} exclude={combo.items.map((item) => item.match)} placeholder="Add a product to this combo" onPick={(name) => update({ items: [...combo.items, { match: name, qty: 1 }].slice(0, 20) })} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <p className="mr-auto text-sm text-ink-soft">
          Today’s price <span className="font-display text-lg font-extrabold text-leaf-deep">{preview ? tzs(preview.total) : '…'}</span>
          <span className="ml-1 text-xs text-ink-mute">· amounts are rounded so each item is worth at least TSh 500</span>
        </p>
        <Button variant="ghost" onClick={() => update({ active: !combo.active })}>{combo.active ? <><EyeOff size={16} /> Hide</> : <><Eye size={16} /> Show</>}</Button>
        <Button variant="ghost" onClick={() => void remove()}><Trash2 size={16} /> Delete</Button>
        <Button onClick={() => void save()} disabled={saving || saved}>{saving ? 'Saving…' : saved ? <><Check size={16} /> Saved</> : 'Save combo'}</Button>
      </div>
    </article>
  );
}

/** One tap makes a whole meal combo from what is in stock, sized for the household. */
function ComboGenerator({ suggestions, people, setPeople, loading, onAdd, taken }: {
  suggestions: Suggestions | null; people: number; setPeople: (people: number) => void; loading: boolean; onAdd: (meal: Meal) => void; taken: Set<string>;
}) {
  return (
    <Panel title="Make a combo in one tap" subtitle="Ready meals built from today’s stock. Pick how many people, then add the ones you like and save.">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-sm font-bold text-ink"><Users size={16} aria-hidden /> For</span>
        {PEOPLE.map((size) => (
          <button key={size} type="button" onClick={() => setPeople(size)} aria-pressed={people === size} className={cn('min-h-10 rounded-full px-4 text-sm font-bold transition', people === size ? 'bg-leaf text-white' : 'bg-milk text-ink hover:bg-leaf-soft')}>
            {size === 1 ? '1 person' : `${size} people`}
          </button>
        ))}
      </div>
      {loading && !suggestions ? <p className="mt-4 text-sm text-ink-mute">Looking at today’s stock…</p> : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {(suggestions?.meals ?? []).map((meal) => {
            const added = taken.has(meal.name.toLowerCase());
            return (
              <li key={meal.template} className="flex flex-col rounded-2xl border border-line bg-white p-3">
                <div className="flex -space-x-2">
                  {meal.preview.lines.slice(0, 5).map((line) => <span key={line.name} className="rounded-lg ring-2 ring-white"><Thumb src={line.image_url} name={line.name} size={40} /></span>)}
                </div>
                <p className="mt-2 font-display font-extrabold text-ink">{meal.name}</p>
                <p className="line-clamp-2 text-xs text-ink-mute">{meal.preview.lines.map((line) => line.name).join(', ')}</p>
                <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                  <span className="font-extrabold text-leaf-deep">{tzs(meal.preview.total)}</span>
                  <Button variant={added ? 'ghost' : 'primary'} disabled={added} onClick={() => onAdd(meal)}>{added ? <><Check size={16} /> Added</> : <><Plus size={16} /> Add</>}</Button>
                </div>
              </li>
            );
          })}
          {suggestions && !suggestions.meals.length && <li className="text-sm text-ink-mute">Not enough in stock for a full meal right now.</li>}
        </ul>
      )}
    </Panel>
  );
}

function HighlightsEditor() {
  const push = useToast((state) => state.push);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [options, setOptions] = useState<Option[]>([]);
  const [previews, setPreviews] = useState<Record<string, Preview>>({});
  const [people, setPeople] = useState(4);
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const [data, list] = await Promise.all([
        fetchAdmin<{ picks: Pick[]; combos: Omit<Combo, 'key'>[] }>('/admin/highlights'),
        fetchAdmin<Option[]>('/admin/highlights/options').catch(() => [] as Option[]),
      ]);
      setPicks(data.picks);
      // Keep combos still being written, and drop the saved copies they replace.
      setCombos((current) => [...data.combos.map((combo) => ({ ...combo, key: combo.id ?? newKey() })), ...current.filter((combo) => !combo.id && !data.combos.some((saved) => saved.name === combo.name.trim()))]);
      setOptions(list);
      setLoaded(true);
    } catch (error) {
      push(userFacingMessage(error, 'Could not load highlights.'), 'bad');
    }
  }, [push]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    let live = true;
    setSuggesting(true);
    fetchAdmin<Suggestions>(`/admin/highlights/suggestions?people=${people}`)
      .then((result) => { if (live) setSuggestions(result); })
      .catch(() => { if (live) setSuggestions(null); })
      .finally(() => { if (live) setSuggesting(false); });
    return () => { live = false; };
  }, [people, options.length]);

  // Price every combo as it is edited, a moment after typing stops.
  const priceKey = JSON.stringify(combos.map((combo) => combo.items));
  useEffect(() => {
    if (!combos.length) return;
    const timer = window.setTimeout(() => {
      fetchAdmin<{ combos: Preview[] }>('/admin/highlights/preview', {
        method: 'POST',
        body: JSON.stringify({ combos: combos.map((combo) => combo.items.filter((item) => item.match.trim() && item.qty > 0)) }),
      })
        .then((result) => setPreviews(Object.fromEntries(combos.map((combo, index) => [combo.key, result.combos[index]]))))
        .catch(() => {});
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceKey]);

  const listFor = useCallback((section: Section) => picks.filter((pick) => pick.section === section && pick.active).sort((a, b) => a.position - b.position).map((pick) => pick.match), [picks]);
  const lists = useMemo(() => ({ recommended: listFor('recommended'), special: listFor('special') }), [listFor]);
  const taken = useMemo(() => new Set(combos.map((combo) => combo.name.trim().toLowerCase())), [combos]);
  const live = combos.filter((combo) => combo.id && combo.active && previews[combo.key]?.shown).length;

  const addMeal = (meal: Meal) => {
    setCombos((current) => [{ key: newKey(), name: meal.name, description: meal.description, items: meal.items, position: 0, active: true }, ...current]);
    push(`${meal.name} added below. Check it, then press Save combo.`);
  };

  return (
    <>
      <PageHeader title="Highlights" subtitle="Choose what shoppers see on the Highlights page. Trending, Picked for you and Budget basics fill themselves from orders and prices." />
      {loaded ? (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Recommended" value={`${lists.recommended.length} products`} />
            <Stat label="Special for you" value={`${lists.special.length} products`} />
            <Stat label="Combos live" value={`${live} of ${combos.filter((combo) => combo.id).length}`} />
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            {SECTIONS.map((section) => (
              <PickList key={section.id} section={section} options={options} initial={lists[section.id]} suggested={suggestions?.picks[section.id] ?? []} onSaved={() => void load()} />
            ))}
          </div>
          <ComboGenerator suggestions={suggestions} people={people} setPeople={setPeople} loading={suggesting} onAdd={addMeal} taken={taken} />
          <Panel
            title="Your combos"
            subtitle="Ready baskets priced at today’s prices. The first product is the main one: without it in stock the combo is hidden."
            action={<Button variant="ghost" onClick={() => setCombos((current) => [{ key: newKey(), name: '', description: null, items: [], position: 0, active: true }, ...current])}><Plus size={16} /> Start from scratch</Button>}
          >
            {combos.length ? (
              <div className="space-y-3">
                {combos.map((combo) => (
                  <ComboCard
                    key={combo.key}
                    combo={combo}
                    options={options}
                    preview={previews[combo.key]}
                    onChange={(next) => setCombos((current) => current.map((item) => (item.key === combo.key ? next : item)))}
                    onSaved={() => void load()}
                    onRemoved={() => setCombos((current) => current.filter((item) => item.key !== combo.key))}
                  />
                ))}
              </div>
            ) : <p className="text-sm text-ink-mute">No combos yet. Use Make a combo in one tap above.</p>}
          </Panel>
        </div>
      ) : <div className="h-64 animate-pulse rounded-3xl bg-leaf-soft" aria-label="Loading highlights" />}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white px-4 py-3">
      <p className="text-xs font-bold uppercase tracking-wider text-ink-mute">{label}</p>
      <p className="font-display text-xl font-extrabold text-ink">{value}</p>
    </div>
  );
}
