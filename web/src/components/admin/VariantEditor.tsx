'use client';

import { Plus, Trash2 } from 'lucide-react';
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
  min_order_qty?: number | string | null;
  pack_options?: { label: string; qty: number; kind: 'piece' | 'bundle' | 'weight' }[] | null;
};

type Family = { id: string; name: string; local_name: string | null };
type Pack = { label: string; qty: string; kind: 'piece' | 'bundle' | 'weight' };
type Tiers = { essential?: number; classic?: number; premium?: number };

const NEW_FAMILY = '__new__';
const blank = (value: string) => (value.trim() ? value.trim() : null);

/**
 * "Cabinet and drawer" settings for one catalog product: which family it belongs to, the
 * options that tell it apart, the pack sizes shoppers can pick, and the minimum order.
 */
export function VariantEditor({ item, onClose, onSaved }: {
  item: ({ id: string; name: string; unit: string; category: string } & VariantFields) | null;
  onClose: () => void;
  onSaved: (id: string, fields: VariantFields) => void;
}) {
  const { push } = useToast();
  const [families, setFamilies] = useState<Family[]>([]);
  const [tiers, setTiers] = useState<Tiers>({});
  const [familyId, setFamilyId] = useState('');
  const [newFamily, setNewFamily] = useState({ name: '', local_name: '' });
  const [fields, setFields] = useState({ color: '', variety: '', tier: '', grade: '', origin: '', size_class: '', cultivation: '', condition: '', ripeness: '', min_order_qty: '' });
  const [packs, setPacks] = useState<Pack[]>([]);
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
    void fetchAdmin<{ items: Family[]; tier_min_order_value: Tiers }>('/admin/families')
      .then((result) => { setFamilies(result.items); setTiers(result.tier_min_order_value ?? {}); })
      .catch((error: unknown) => push(userFacingMessage(error, 'Could not load product families.'), 'bad'));
  }, [item, push]);

  if (!item) return <Modal open={false} onClose={onClose} title="Options"><span /></Modal>;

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
        min_order_qty: minimum,
        pack_options: packOptions.length ? packOptions : null,
      };
      await fetchAdmin(`/admin/catalog/${item.id}/variant`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      onSaved(item.id, body);
      push(`Options saved for ${item.name}.`, 'good');
      onClose();
    } catch (error) {
      push(userFacingMessage(error, 'Could not save these options.'), 'bad');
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
            {families.map((family) => <option key={family.id} value={family.id}>{family.local_name ? `${family.name} / ${family.local_name}` : family.name}</option>)}
            <option value={NEW_FAMILY}>New family…</option>
          </Select>
        </Field>
        {familyId === NEW_FAMILY && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Family name (English)"><Input value={newFamily.name} onChange={(event) => setNewFamily({ ...newFamily, name: event.target.value })} placeholder="Apple" /></Field>
            <Field label="Local name"><Input value={newFamily.local_name} onChange={(event) => setNewFamily({ ...newFamily, local_name: event.target.value })} placeholder="Tufaha" /></Field>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Colour">
            <Select value={fields.color} onChange={set('color')}>
              <option value="">Not set</option><option value="red">Red</option><option value="green">Green</option><option value="yellow">Yellow</option><option value="orange">Orange</option><option value="purple">Purple</option><option value="white">White</option><option value="black">Black</option><option value="brown">Brown</option><option value="mixed">Mixed colours</option>
            </Select>
          </Field>
          <Field label="Type" hint="The variety shoppers choose, such as Gala or Mshale."><Input value={fields.variety} onChange={set('variety')} placeholder="Gala" maxLength={40} /></Field>
          <Field label="Class">
            <Select value={fields.tier} onChange={set('tier')}>
              <option value="">Not set</option><option value="essential">Essential</option><option value="classic">Classic</option><option value="premium">Premium</option>
            </Select>
          </Field>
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
                <Button variant="ghost" aria-label="Remove pack" onClick={() => setPacks((current) => current.filter((_, i) => i !== index))} icon={<Trash2 size={16} />}>{''}</Button>
              </li>
            ))}
          </ul>
          {packs.length < 8 && (
            <Button variant="soft" className="mt-2" icon={<Plus size={16} />} onClick={() => setPacks((current) => [...current, { label: '', qty: '', kind: 'bundle' }])}>Add pack</Button>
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
