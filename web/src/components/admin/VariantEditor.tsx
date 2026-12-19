'use client';

import { Plus } from 'lucide-react';
import { RemoveIcon } from '@/components/ui/RemoveIcon';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Fields';
import { Modal } from '@/components/ui/Modal';
import { fetchAdmin } from '@/lib/supabase';
import { useToast } from '@/lib/store';
import { userFacingMessage } from '@/lib/user-facing-error';

/** Drawer settings stored on a catalog product. */
export type VariantFields = {
  family_id?: string | null;
  color?: 'red' | 'green' | 'yellow' | 'orange' | 'purple' | 'white' | 'black' | 'brown' | 'mixed' | null;
  variety?: string | null;
  tier?: 'essential' | 'classic' | 'premium' | null;
  grade?: 'A' | 'B' | 'C' | null;
  origin?: string | null;
  size_class?: 'small' | 'medium' | 'large' | null;
  cultivation?: 'organic' | 'conventional' | null;
  condition?: 'fresh' | 'dried' | null;
  ripeness?: 'ripe' | 'ready_soon' | 'green' | null;
  /** Options admin added, e.g. { Cut: "Sliced" }. */
  custom_options?: Record<string, string> | null;
  /** Percentage over the product's base price; null keeps a fixed price. */
  price_percent?: number | string | null;
  retail_price?: number;
  min_order_qty?: number | string | null;
  pack_options?: { label: string; qty: number; kind: 'piece' | 'bundle' | 'weight' }[] | null;
};

type LevelPercents = { classic?: number | null; premium?: number | null };
type Family = { id: string; name: string; local_name: string | null; base_retail_price?: number | null; base_unit?: string | null; package_percentages?: LevelPercents | null };
type Extra = { name: string; value: string };
const MAX_EXTRA = 6;
const MAX_PERCENT = 1000;
const MIN_PERCENT = -90;
const formatTZS = (value: number) => `TZS ${Math.round(value).toLocaleString('en')}`;
const optionPrice = (base: number, percent: number) => Math.max(2, Math.round((base * (100 + percent)) / 100));
type Pack = { label: string; qty: string; kind: 'piece' | 'bundle' | 'weight' };
type Tiers = { essential?: number; classic?: number; premium?: number };

const NEW_FAMILY = '__new__';
const blank = (value: string) => (value.trim() ? value.trim() : null);

/**
 * "Cabinet and drawer" settings for one catalog product: which family it belongs to, the
 * options that tell it apart, the pack sizes shoppers can pick, and the minimum order.
 */
export function VariantEditor({ item, onClose, onSaved, onRepriced }: {
  item: ({ id: string; name: string; unit: string; category: string } & VariantFields) | null;
  onClose: () => void;
  onSaved: (id: string, fields: VariantFields) => void;
  /** Called after a base price change repriced options, so the list can reload. */
  onRepriced?: () => void;
}) {
  const { push } = useToast();
  const [families, setFamilies] = useState<Family[]>([]);
  const [tiers, setTiers] = useState<Tiers>({});
  const [familyId, setFamilyId] = useState('');
  const [newFamily, setNewFamily] = useState({ name: '', local_name: '' });
  const [fields, setFields] = useState({ color: '', variety: '', tier: '', grade: '', origin: '', size_class: '', cultivation: '', condition: '', ripeness: '', min_order_qty: '' });
  const [packs, setPacks] = useState<Pack[]>([]);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [percent, setPercent] = useState('');
  const [basePrice, setBasePrice] = useState('');
  const [levels, setLevels] = useState({ classic: '', premium: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!item) return;
    setFamilyId(item.family_id ?? '');
    setNewFamily({ name: '', local_name: '' });
    setFields({
      color: item.color ?? '',
      variety: item.variety ?? '',
      tier: item.tier ?? '',
      grade: item.grade ?? '',
      origin: item.origin ?? '',
      size_class: item.size_class ?? '',
      cultivation: item.cultivation ?? '',
      condition: item.condition ?? '',
      ripeness: item.ripeness ?? '',
      min_order_qty: item.min_order_qty == null ? '' : String(item.min_order_qty),
    });
    setPacks((item.pack_options ?? []).map((pack) => ({ label: pack.label, qty: String(pack.qty), kind: pack.kind })));
    setExtras(Object.entries(item.custom_options ?? {}).map(([name, value]) => ({ name, value: String(value) })));
    setPercent(item.price_percent == null || item.price_percent === '' ? '' : String(Number(Number(item.price_percent).toFixed(2))));
    void fetchAdmin<{ items: Family[]; tier_min_order_value: Tiers }>('/admin/families')
      .then((result) => {
        setFamilies(result.items);
        setTiers(result.tier_min_order_value ?? {});
        const own = result.items.find((family) => family.id === item.family_id);
        setBasePrice(own?.base_retail_price ? String(own.base_retail_price) : '');
        setLevels({
          classic: own?.package_percentages?.classic == null ? '' : String(own.package_percentages.classic),
          premium: own?.package_percentages?.premium == null ? '' : String(own.package_percentages.premium),
        });
      })
      .catch((error: unknown) => push(userFacingMessage(error, 'Could not load product families.'), 'bad'));
  }, [item, push]);

  if (!item) return <Modal open={false} onClose={onClose} title="Options"><span /></Modal>;

  const family = families.find((entry) => entry.id === familyId) ?? null;
  const familyBase = family?.base_retail_price ?? null;
  const baseUnit = family?.base_unit ?? item.unit;
  const sameUnit = baseUnit === item.unit;
  const percentValue = percent.trim() === '' ? null : Number(percent);
  const percentValid = percentValue === null || (Number.isFinite(percentValue) && percentValue >= MIN_PERCENT && percentValue <= MAX_PERCENT);
  const previewPrice = familyBase && percentValue !== null && percentValid && sameUnit ? optionPrice(familyBase, percentValue) : null;
  const originalPercent = item.price_percent == null || item.price_percent === '' ? null : Number(item.price_percent);
  const set = (key: keyof typeof fields) => (event: { target: { value: string } }) => setFields((current) => ({ ...current, [key]: event.target.value }));

  const save = async () => {
    const minimum = fields.min_order_qty.trim() ? Number(fields.min_order_qty) : null;
    if (minimum !== null && (!Number.isFinite(minimum) || minimum <= 0)) {
      push('Enter a minimum order above zero, or leave it empty.', 'bad');
      return;
    }
    const packOptions = packs.filter((pack) => pack.label.trim() || pack.qty.trim()).map((pack) => ({ label: pack.label.trim(), qty: Number(pack.qty), kind: pack.kind }));
    if (packOptions.some((pack) => !pack.label || !Number.isFinite(pack.qty) || pack.qty <= 0)) {
      push(`Give each pack a name and a size above zero in ${item.unit}.`, 'bad');
      return;
    }
    if (new Set(packOptions.map((pack) => pack.qty)).size !== packOptions.length) {
      push('Each pack size must be different.', 'bad');
      return;
    }
    const extraOptions = extras.filter((extra) => extra.name.trim() || extra.value.trim());
    if (extraOptions.some((extra) => !extra.name.trim() || !extra.value.trim())) {
      push('Give each extra option a name and a value, for example Cut and Sliced.', 'bad');
      return;
    }
    if (new Set(extraOptions.map((extra) => extra.name.trim().toLocaleLowerCase('en'))).size !== extraOptions.length) {
      push('Each extra option needs its own name.', 'bad');
      return;
    }
    if (!percentValid) {
      push(`Use an option percentage from ${MIN_PERCENT} to ${MAX_PERCENT}.`, 'bad');
      return;
    }
    const percentChanged = percentValue !== originalPercent && (percentValue === null || (familyBase !== null && sameUnit));
    setSaving(true);
    try {
      let family: string | null = familyId || null;
      if (familyId === NEW_FAMILY) {
        if (newFamily.name.trim().length < 2) throw new Error('Enter the family name, for example Apple.');
        const created = await fetchAdmin<Family>('/admin/families', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: newFamily.name.trim(), local_name: blank(newFamily.local_name), category: item.category || null }),
        });
        family = created.id;
        setFamilies((current) => [...current, created]);
      }
      const body: VariantFields = {
        family_id: family,
        color: (blank(fields.color) as VariantFields['color']) ?? null,
        variety: blank(fields.variety),
        tier: (blank(fields.tier) as VariantFields['tier']) ?? null,
        grade: (blank(fields.grade) as VariantFields['grade']) ?? null,
        origin: blank(fields.origin),
        size_class: (blank(fields.size_class) as VariantFields['size_class']) ?? null,
        cultivation: (blank(fields.cultivation) as VariantFields['cultivation']) ?? null,
        condition: (blank(fields.condition) as VariantFields['condition']) ?? null,
        ripeness: (blank(fields.ripeness) as VariantFields['ripeness']) ?? null,
        custom_options: Object.fromEntries(extraOptions.map((extra) => [extra.name.trim(), extra.value.trim()])),
        min_order_qty: minimum,
        pack_options: packOptions.length ? packOptions : null,
        ...(percentChanged && family === null ? {} : percentChanged ? { price_percent: percentValue } : {}),
      };
      const saved = await fetchAdmin<{ retail_price?: number; price_percent?: number | string | null }>(`/admin/catalog/${item.id}/variant`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      onSaved(item.id, { ...body, ...(saved?.retail_price ? { retail_price: saved.retail_price } : {}), price_percent: saved?.price_percent ?? body.price_percent ?? item.price_percent ?? null });
      push(`Options saved for ${item.name}.`, 'good');
      onClose();
    } catch (error) {
      push(userFacingMessage(error, 'Could not save these options.'), 'bad');
    } finally {
      setSaving(false);
    }
  };

  const saveBasePrice = async () => {
    const value = Number(basePrice.replace(/[^\d]/g, ''));
    if (!family || !Number.isSafeInteger(value) || value < 2) {
      push('Enter a base price of at least TZS 2.', 'bad');
      return;
    }
    setSaving(true);
    try {
      const result = await fetchAdmin<{ family: Family; repriced: number }>(`/admin/families/${family.id}/base-price`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base_retail_price: value, base_unit: baseUnit }),
      });
      setFamilies((current) => current.map((entry) => (entry.id === family.id ? { ...entry, ...result.family } : entry)));
      push(result.repriced ? `Base price saved. ${result.repriced} option${result.repriced === 1 ? '' : 's'} repriced.` : 'Base price saved.', 'good');
      onRepriced?.();
    } catch (error) {
      push(userFacingMessage(error, 'Could not save the base price.'), 'bad');
    } finally {
      setSaving(false);
    }
  };

  const saveLevels = async () => {
    if (!family) return;
    const parse = (value: string) => (value.trim() === '' ? null : Number(value));
    const body = { classic: parse(levels.classic), premium: parse(levels.premium) };
    if (Object.values(body).some((value) => value !== null && (!Number.isInteger(value) || value < 0 || value > MAX_PERCENT))) {
      push(`Use whole percentages from 0 to ${MAX_PERCENT}, or leave empty for the platform percentage.`, 'bad');
      return;
    }
    setSaving(true);
    try {
      const saved = await fetchAdmin<Family>(`/admin/families/${family.id}/package-percentages`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      setFamilies((current) => current.map((entry) => (entry.id === family.id ? { ...entry, ...saved } : entry)));
      push(`Packaging percentages saved for ${family.name}.`, 'good');
    } catch (error) {
      push(userFacingMessage(error, 'Could not save the packaging percentages.'), 'bad');
    } finally {
      setSaving(false);
    }
  };

  const saveTiers = async () => {
    setSaving(true);
    try {
      const result = await fetchAdmin<{ tier_min_order_value: Tiers }>('/admin/tier-minimums', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tiers),
      });
      setTiers(result.tier_min_order_value);
      push('Class minimums saved.', 'good');
    } catch (error) {
      push(userFacingMessage(error, 'Could not save class minimums.'), 'bad');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={() => { if (!saving) onClose(); }} title={`Options for ${item.name}`} wide>
      <div className="space-y-5">
        <Field label="Product family" hint="Groups the options shoppers compare, for example Apple / Tufaha.">
          <Select value={familyId} onChange={(event) => setFamilyId(event.target.value)}>
            <option value="">No family (sold on its own)</option>
            {families.map((family) => <option key={family.id} value={family.id}>{family.name}</option>)}
            <option value={NEW_FAMILY}>New family…</option>
          </Select>
        </Field>
        {familyId === NEW_FAMILY && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Family name (English)"><Input value={newFamily.name} onChange={(event) => setNewFamily({ ...newFamily, name: event.target.value })} placeholder="Apple" /></Field>
            <Field label="Other name for search (optional)" hint="Never shown to shoppers. Helps people who type it, e.g. Tufaha, find Apple."><Input value={newFamily.local_name} onChange={(event) => setNewFamily({ ...newFamily, local_name: event.target.value })} placeholder="Tufaha" /></Field>
          </div>
        )}

        {family && (
          <section className="rounded-2xl border-2 border-leaf/30 bg-leaf-soft/40 p-4" aria-labelledby="option-price-title">
            <h3 id="option-price-title" className="font-display text-base font-extrabold text-ink">Price</h3>
            <p className="mt-1 text-sm text-ink-soft">
              {family.name} has one base price per {baseUnit}. Each option adds or takes off a percentage. Wholesale, bulk and farm listings follow the new price.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <Field label={`Base price for ${family.name} (per ${baseUnit})`} hint="Changes the price of every option priced by percentage.">
                <Input inputMode="numeric" value={basePrice} onChange={(event) => setBasePrice(event.target.value)} placeholder="1000" />
              </Field>
              <Button variant="soft" disabled={saving || !basePrice.trim() || Number(basePrice.replace(/[^\d]/g, '')) === familyBase} onClick={() => void saveBasePrice()}>Save base price</Button>
            </div>
            {sameUnit ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2 sm:items-end">
                <Field
                  label="This option's percentage"
                  hint={`From ${MIN_PERCENT}% to +${MAX_PERCENT.toLocaleString('en')}%. Leave empty to keep a fixed price.`}
                  error={percentValid ? undefined : `Use ${MIN_PERCENT} to ${MAX_PERCENT}.`}
                >
                  <Input inputMode="decimal" value={percent} onChange={(event) => setPercent(event.target.value)} placeholder="0" disabled={!familyBase} />
                </Field>
                <p className="rounded-xl bg-white px-3 py-2.5 text-sm font-bold text-ink" aria-live="polite">
                  {!familyBase ? 'Save a base price first.'
                    : previewPrice !== null ? <>Price: {formatTZS(previewPrice)} per {item.unit}{item.retail_price && previewPrice !== item.retail_price ? <span className="font-normal text-ink-soft"> (now {formatTZS(item.retail_price)})</span> : null}</>
                      : <>Fixed price{item.retail_price ? `: ${formatTZS(item.retail_price)} per ${item.unit}` : ''}</>}
                </p>
              </div>
            ) : (
              <p className="mt-3 rounded-xl border border-sun bg-sun-soft px-3 py-2.5 text-sm text-ink">
                This option is sold per {item.unit}, but {family.name} is priced per {baseUnit}, so it keeps its own fixed price{item.retail_price ? ` of ${formatTZS(item.retail_price)}` : ''}. Change it in the catalog price editor.
              </p>
            )}
            <div className="mt-4 border-t border-leaf/20 pt-4">
              <h4 className="text-sm font-extrabold text-ink">Packaging levels for {family.name}</h4>
              <p className="mt-1 text-sm text-ink-soft">Classic and Premium are packaging levels shoppers pick for any option. Leave empty to use the platform percentage from Settings. Private: shoppers see amounts, never percentages.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <Field label="Classic %"><Input inputMode="numeric" value={levels.classic} onChange={(event) => setLevels((current) => ({ ...current, classic: event.target.value }))} placeholder="Platform" /></Field>
                <Field label="Premium %"><Input inputMode="numeric" value={levels.premium} onChange={(event) => setLevels((current) => ({ ...current, premium: event.target.value }))} placeholder="Platform" /></Field>
                <Button variant="soft" disabled={saving} onClick={() => void saveLevels()}>Save levels</Button>
              </div>
            </div>
          </section>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Colour">
            <Select value={fields.color} onChange={set('color')}>
              <option value="">Not set</option><option value="red">Red</option><option value="green">Green</option><option value="yellow">Yellow</option><option value="orange">Orange</option><option value="purple">Purple</option><option value="white">White</option><option value="black">Black</option><option value="brown">Brown</option><option value="mixed">Mixed colours</option>
            </Select>
          </Field>
          <Field label="Type" hint="The variety shoppers choose, such as Gala or Mshale."><Input value={fields.variety} onChange={set('variety')} placeholder="Gala" maxLength={40} /></Field>
          <Field label="Grade">
            <Select value={fields.grade} onChange={set('grade')}>
              <option value="">Not set</option><option value="A">Grade A</option><option value="B">Grade B</option><option value="C">Grade C</option>
            </Select>
          </Field>
          <Field label="Size">
            <Select value={fields.size_class} onChange={set('size_class')}>
              <option value="">Not set</option><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option>
            </Select>
          </Field>
          <Field label="Origin"><Input value={fields.origin} onChange={set('origin')} placeholder="South Africa" maxLength={80} /></Field>
          <Field label="Farming">
            <Select value={fields.cultivation} onChange={set('cultivation')}>
              <option value="">Not set</option><option value="organic">Organic</option><option value="conventional">Conventional</option>
            </Select>
          </Field>
          <Field label="State">
            <Select value={fields.condition} onChange={set('condition')}>
              <option value="">Not set</option><option value="fresh">Fresh</option><option value="dried">Dried</option>
            </Select>
          </Field>
          <Field label="Ripeness">
            <Select value={fields.ripeness} onChange={set('ripeness')}>
              <option value="">Not set</option><option value="ripe">Ripe, ready to eat</option><option value="ready_soon">Ripens in 2-3 days</option><option value="green">Green, for cooking</option>
            </Select>
          </Field>
          <Field label={`Minimum order (${item.unit})`} hint="Leave empty for no minimum.">
            <Input inputMode="decimal" value={fields.min_order_qty} onChange={set('min_order_qty')} placeholder="None" />
          </Field>
        </div>

        <fieldset>
          <legend className="text-[15px] font-bold text-ink">Packs</legend>
          <p className="text-sm text-ink-soft">Sizes shoppers pick, in {item.unit}. For example 1 for one piece, 5 for a pack of 5. Leave empty to use the standard sizes.</p>
          <ul className="mt-3 space-y-2">
            {packs.map((pack, index) => (
              <li key={index} className="grid grid-cols-[minmax(0,1fr)_6rem_8rem_auto] items-center gap-2">
                <Input aria-label="Pack name" value={pack.label} maxLength={32} placeholder="Pack of 5" onChange={(event) => setPacks((current) => current.map((entry, i) => (i === index ? { ...entry, label: event.target.value } : entry)))} />
                <Input aria-label={`Pack size in ${item.unit}`} inputMode="decimal" value={pack.qty} placeholder="5" onChange={(event) => setPacks((current) => current.map((entry, i) => (i === index ? { ...entry, qty: event.target.value } : entry)))} />
                <Select aria-label="Pack type" value={pack.kind} onChange={(event) => setPacks((current) => current.map((entry, i) => (i === index ? { ...entry, kind: event.target.value as Pack['kind'] } : entry)))}>
                  <option value="piece">Piece</option><option value="bundle">Bundle</option><option value="weight">Weight</option>
                </Select>
                <Button variant="ghost" aria-label="Remove pack" onClick={() => setPacks((current) => current.filter((_, i) => i !== index))} icon={<RemoveIcon size={16} />}>{''}</Button>
              </li>
            ))}
          </ul>
          {packs.length < 8 && (
            <Button variant="soft" className="mt-2" icon={<Plus size={16} />} onClick={() => setPacks((current) => [...current, { label: '', qty: '', kind: 'bundle' }])}>Add pack</Button>
          )}
        </fieldset>

        <fieldset>
          <legend className="text-[15px] font-bold text-ink">More options</legend>
          <p className="text-sm text-ink-soft">Add any other option shoppers choose by, such as Cut: Sliced or Size: Family pack. Give each option its own photo in Edit product: shoppers see the photo change as they pick it. Options with the same name across {family ? family.name : 'a family'} become one choice row.</p>
          <ul className="mt-3 space-y-2">
            {extras.map((extra, index) => (
              <li key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
                <Input aria-label="Option name" value={extra.name} maxLength={30} placeholder="Cut" onChange={(event) => setExtras((current) => current.map((entry, i) => (i === index ? { ...entry, name: event.target.value } : entry)))} />
                <Input aria-label="Option value" value={extra.value} maxLength={40} placeholder="Sliced" onChange={(event) => setExtras((current) => current.map((entry, i) => (i === index ? { ...entry, value: event.target.value } : entry)))} />
                <Button variant="ghost" aria-label="Remove option" onClick={() => setExtras((current) => current.filter((_, i) => i !== index))} icon={<RemoveIcon size={16} />}>{''}</Button>
              </li>
            ))}
          </ul>
          {extras.length < MAX_EXTRA && (
            <Button variant="soft" className="mt-2" icon={<Plus size={16} />} onClick={() => setExtras((current) => [...current, { name: '', value: '' }])}>Add option</Button>
          )}
        </fieldset>

        <details className="rounded-2xl border border-line p-4">
          <summary className="cursor-pointer font-bold text-ink">Class minimums (all products)</summary>
          <p className="mt-2 text-sm text-ink-soft">Smallest order line value in TZS for each class. 0 means no minimum.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {(['essential', 'classic', 'premium'] as const).map((tier) => (
              <Field key={tier} label={tier.charAt(0).toUpperCase() + tier.slice(1)}>
                <Input inputMode="numeric" value={tiers[tier] ?? ''} placeholder="0" onChange={(event) => {
                  const value = Number(event.target.value.replace(/[^\d]/g, ''));
                  setTiers((current) => ({ ...current, [tier]: Number.isFinite(value) ? value : 0 }));
                }} />
              </Field>
            ))}
          </div>
          <Button variant="soft" className="mt-3" disabled={saving} onClick={() => void saveTiers()}>Save class minimums</Button>
        </details>

        <div className="flex justify-end gap-2">
          <Button variant="soft" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save options'}</Button>
        </div>
      </div>
    </Modal>
  );
}
