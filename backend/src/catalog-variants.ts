import { z } from 'zod';

/**
 * "Cabinet and drawer" catalog. A product family (cabinet) such as Apple / Tufaha groups
 * catalog products (drawers) such as "Red, Grade A". Each drawer has structured attributes,
 * pack sizes in its own unit, and an optional minimum order per line.
 */

export const TIER_IDS = ['essential', 'classic', 'premium'] as const;
export const GRADE_IDS = ['A', 'B', 'C'] as const;
export const SIZE_CLASS_IDS = ['small', 'medium', 'large'] as const;
export const CULTIVATION_IDS = ['organic', 'conventional'] as const;
export const CONDITION_IDS = ['fresh', 'dried'] as const;
/** How ripe fruit is when it leaves the farm. */
export const RIPENESS_IDS = ['ripe', 'ready_soon', 'green'] as const;
export const PACK_KINDS = ['piece', 'bundle', 'weight'] as const;
export const COLOR_IDS = ['red', 'green', 'yellow', 'orange', 'purple', 'white', 'black', 'brown', 'mixed'] as const;

export const packOptionSchema = z.object({
  label: z.string().trim().min(1).max(32),
  qty: z.number().positive().max(10000),
  kind: z.enum(PACK_KINDS),
});
export type PackOption = z.infer<typeof packOptionSchema>;

export const VARIANT_COLUMNS = 'id, price_approved, family_id, color, variety, tier, grade, origin, size_class, cultivation, condition, ripeness, min_order_qty, pack_options';

export type CatalogVariantRow = {
  id: string;
  price_approved?: boolean | null;
  family_id: string | null;
  color?: string | null;
  variety: string | null;
  tier: string | null;
  grade: string | null;
  origin: string | null;
  size_class: string | null;
  cultivation: string | null;
  condition: string | null;
  ripeness?: string | null;
  min_order_qty: number | string | null;
  pack_options: unknown;
};

export type FamilyRow = { id: string; name: string; local_name: string | null; category?: string | null; description?: string | null; image_url?: string | null };

export type PublicVariant = {
  family: { id: string; name: string; local_name: string | null } | null;
  /** Short description of this option, e.g. "Red · Grade A"; empty when there is nothing to tell. */
  label: string;
  color: string | null;
  variety: string | null;
  tier: string | null;
  grade: string | null;
  origin: string | null;
  size_class: string | null;
  cultivation: string | null;
  condition: string | null;
  ripeness?: string | null;
  min_order_qty: number | null;
  packs: PackOption[];
};

/** Pack sizes stored in the catalog; anything malformed is dropped rather than shown. */
export function parsePackOptions(raw: unknown): PackOption[] {
  if (!Array.isArray(raw)) return [];
  const packs: PackOption[] = [];
  for (const entry of raw) {
    const parsed = packOptionSchema.safeParse(entry);
    if (parsed.success && !packs.some((pack) => pack.qty === parsed.data.qty)) packs.push(parsed.data);
  }
  return packs.sort((a, b) => a.qty - b.qty).slice(0, 8);
}

export function minimumOf(row: Pick<CatalogVariantRow, 'min_order_qty'> | null | undefined): number | null {
  const value = Number(row?.min_order_qty);
  return row?.min_order_qty !== null && row?.min_order_qty !== undefined && Number.isFinite(value) && value > 0 ? value : null;
}

/** The variant block sent to shoppers with each listing; null when the drawer has nothing configured. */
export function publicVariant(row: CatalogVariantRow | null | undefined, family: FamilyRow | null | undefined): PublicVariant | null {
  if (!row) return null;
  const variant: PublicVariant = {
    // English only for shoppers; the local name is still used to match searches.
    family: family ? { id: family.id, name: family.name, local_name: null } : null,
    label: '',
    color: row.color ?? null,
    variety: row.variety ?? null,
    tier: row.tier ?? null,
    grade: row.grade ?? null,
    origin: row.origin ?? null,
    size_class: row.size_class ?? null,
    cultivation: row.cultivation ?? null,
    condition: row.condition ?? null,
    ripeness: row.ripeness ?? null,
    min_order_qty: minimumOf(row),
    packs: parsePackOptions(row.pack_options),
  };
  variant.label = variantLabel(variant);
  const empty = !variant.family && !variant.variety && !variant.tier && !variant.grade && !variant.origin
    && !variant.size_class && !variant.cultivation && !variant.condition && !variant.ripeness && variant.min_order_qty === null && !variant.packs.length;
  return empty ? null : variant;
}

const TITLE: Record<string, string> = {
  essential: 'Essential', classic: 'Classic', premium: 'Premium', small: 'Small', medium: 'Medium', large: 'Large',
  ripe: 'Ripe', ready_soon: 'Ripens in 2-3 days', green: 'Green for cooking',
};
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

/** "Red · Ripe · Premium · Grade A · Large · From Bukoba", in a fixed order. */
export function variantLabel(variant: Pick<PublicVariant, 'color' | 'variety' | 'tier' | 'grade' | 'size_class' | 'origin'> & { ripeness?: string | null }): string {
  return [
    variant.color ? capital(variant.color) : null,
    variant.variety,
    variant.ripeness ? TITLE[variant.ripeness] ?? capital(variant.ripeness) : null,
    variant.tier ? TITLE[variant.tier] ?? capital(variant.tier) : null,
    variant.grade ? `Grade ${variant.grade}` : null,
    variant.size_class ? TITLE[variant.size_class] ?? capital(variant.size_class) : null,
    variant.origin ? `From ${variant.origin}` : null,
  ].filter(Boolean).join(' · ');
}

/** The name shoppers see: the family name ("Apple") when the product has one. */
export function displayName(rawEnglishName: string, variant: PublicVariant | null): string {
  return variant?.family?.name ?? rawEnglishName;
}

/** Minimum line value per tier in TZS, from platform_settings.tier_min_order_value. */
export function tierMinimumsFrom(raw: unknown): Partial<Record<(typeof TIER_IDS)[number], number>> {
  const result: Partial<Record<(typeof TIER_IDS)[number], number>> = {};
  if (!raw || typeof raw !== 'object') return result;
  for (const tier of TIER_IDS) {
    const value = Number((raw as Record<string, unknown>)[tier]);
    if (Number.isInteger(value) && value > 0) result[tier] = value;
  }
  return result;
}

function formatQty(qty: number) {
  return Number.isInteger(qty) ? String(qty) : String(Number(qty.toFixed(3)));
}

/**
 * Why a basket line is below its drawer's minimum, or null when it is fine.
 * `unitPrice` is the final TZS price per unit (after volume and package pricing).
 */
export function minimumProblem(line: {
  name: string;
  unit: string;
  qty: number;
  unitPrice: number;
  minOrderQty: number | null;
  tier: string | null;
}, tierMinimums: Partial<Record<string, number>>): string | null {
  if (line.minOrderQty !== null && line.qty + 1e-9 < line.minOrderQty) {
    return `The minimum order for ${line.name} is ${formatQty(line.minOrderQty)} ${line.unit}.`;
  }
  const minValue = line.tier ? tierMinimums[line.tier] : undefined;
  if (minValue && Math.round(line.qty * line.unitPrice) < minValue) {
    const tierName = line.tier!.charAt(0).toUpperCase() + line.tier!.slice(1);
    return `${tierName} items like ${line.name} start from TZS ${minValue.toLocaleString('en')} per order.`;
  }
  return null;
}

/** "Apples", "apple", "tufaha" all find the Apple family. */
export function familyMatchesQuery(family: Pick<FamilyRow, 'name' | 'local_name'>, query: string): boolean {
  const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('en').replace(/\s+/g, ' ');
  const q = normalize(query);
  if (q.length < 2) return false;
  const forms = new Set([q, q.replace(/ies$/, 'y'), q.replace(/es$/, ''), q.replace(/s$/, '')]);
  const names = [family.name, family.local_name ?? ''].map(normalize).filter(Boolean);
  return names.some((name) => [...forms].some((form) => form.length >= 2 && (name === form || name.startsWith(form) || form.startsWith(name))));
}

export const variantUpdateSchema = z.object({
  family_id: z.string().uuid().nullable(),
  color: z.enum(COLOR_IDS).nullable(),
  variety: z.string().trim().min(1).max(40).nullable(),
  tier: z.enum(TIER_IDS).nullable(),
  grade: z.enum(GRADE_IDS).nullable(),
  origin: z.string().trim().min(2).max(80).nullable(),
  size_class: z.enum(SIZE_CLASS_IDS).nullable(),
  cultivation: z.enum(CULTIVATION_IDS).nullable(),
  condition: z.enum(CONDITION_IDS).nullable(),
  ripeness: z.enum(RIPENESS_IDS).nullable().optional(),
  min_order_qty: z.number().positive().max(10000).nullable(),
  pack_options: z.array(packOptionSchema).max(8).nullable()
    .refine((packs) => !packs || new Set(packs.map((pack) => pack.qty)).size === packs.length, 'Each pack size must be different.'),
}).partial();

export const familySchema = z.object({
  name: z.string().trim().min(2).max(80),
  local_name: z.string().trim().min(1).max(80).nullable().default(null),
  category: z.string().trim().min(1).max(80).nullable().default(null),
  description: z.string().trim().max(600).nullable().default(null),
  image_url: z.string().url().nullable().default(null),
  active: z.boolean().default(true),
});
