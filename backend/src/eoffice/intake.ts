/**
 * AI Smart Intake: turns a pasted message, shorthand or a photo of a handwritten order into
 * a structured draft quote. The model only extracts; prices, matching and checks happen here,
 * and a person confirms every field before a quote is saved.
 *
 * The Python service (eoffice/intake-py) runs the same prompt and schema. The gateway calls it
 * when EOFFICE_INTAKE_URL is set and falls back to this in-process version otherwise.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

export const extractionSchema = z.object({
  customer: z.object({
    name: z.string().nullable(),
    phone: z.string().nullable(),
    area: z.string().nullable(),
    address: z.string().nullable(),
  }),
  delivery: z.object({
    date: z.string().nullable().describe('YYYY-MM-DD, or null if not stated'),
    window: z.enum(['morning', 'evening']).nullable(),
  }),
  items: z.array(z.object({
    raw: z.string().describe('The words exactly as written for this item'),
    name: z.string().describe('Plain English product name, whatever language the order is in'),
    qty: z.number().nullable(),
    unit: z.string().nullable().describe('kg, g, l, piece, bunch, bag, tray, pack, or null'),
    grade: z.string().nullable(),
    budget_tzs: z.number().nullable().describe('Money amount asked for instead of a quantity, e.g. "sukuma ya 500"'),
    notes: z.string().nullable(),
  })),
  notes: z.string().nullable(),
  language: z.string().nullable().describe('ISO 639-1 code of the language the customer wrote in, e.g. "sw", "en", "fr", "ar", "zh"; null if unclear'),
  ambiguities: z.array(z.object({ field: z.string(), question: z.string() })),
});
export type Extraction = z.infer<typeof extractionSchema>;
/** The schema as JSON Schema, for the shared contract in eoffice/contracts. */
export const extractionJsonSchema = () => z.toJSONSchema(extractionSchema);

export const INTAKE_PROMPT_VERSION = 'eoffice-intake-2';

export function intakeSystemPrompt(today: string) {
  return [
    'You read customer orders for Saplaya, a fresh produce and groceries delivery company in Tanzania.',
    'Orders can be written in any language or a mix of languages, in any script, as messages, shorthand or photos of handwritten lists.',
    'Set language to the ISO 639-1 code of the main language the customer wrote in.',
    'Extract what the customer asked for. Do not invent anything: when a value is not in the order, use null.',
    `Today is ${today} (East Africa Time). Turn relative days in any language (for example "kesho", "tomorrow", "demain") into a date.`,
    'Delivery window is morning or evening (for example "asubuhi" is morning and "jioni" is evening).',
    'Give every item a plain English name whatever the language of the order (for example "nyanya" becomes "Tomatoes", "sukuma" becomes "Sukuma wiki", "unga wa sembe" becomes "Sembe maize flour", "dagaa" becomes "Dried sardines").',
    'Write units as kg, g, l, piece, bunch, bag, tray or pack, translating local units (for example "kilo" is kg, "fungu" is bunch, "debe" is bag, "trei" is tray).',
    'When the customer gives a money amount instead of a quantity (for example "sukuma ya 500" or "500 shillings of greens"), put it in budget_tzs and leave qty null.',
    'Phone numbers stay exactly as written.',
    'Add an ambiguity for anything a person must check: unreadable handwriting, a missing quantity or unit, an unclear product, or a missing name, phone, area or delivery day. Write each question in short plain English.',
  ].join('\n');
}

export type ImageInput = { media_type: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string };

/** In-process extraction with the Anthropic SDK (structured output, validated by zod). */
export async function extractWithClaude(client: Anthropic, model: string, input: { text?: string; image?: ImageInput; today: string }) {
  const content: Anthropic.ContentBlockParam[] = [];
  if (input.image) content.push({ type: 'image', source: { type: 'base64', media_type: input.image.media_type, data: input.image.data } });
  content.push({ type: 'text', text: input.text?.trim() ? `Order:\n${input.text.trim()}` : 'Read the order in this photo.' });
  const response = await client.messages.parse({
    model,
    max_tokens: 4000,
    system: intakeSystemPrompt(input.today),
    messages: [{ role: 'user', content }],
    output_config: { effort: 'low', format: zodOutputFormat(extractionSchema) },
  });
  if (response.stop_reason === 'refusal') throw new IntakeError('The order could not be read. Enter it by hand.');
  if (!response.parsed_output) throw new IntakeError('The reader returned an incomplete answer. Try again or enter it by hand.');
  return response.parsed_output;
}

export class IntakeError extends Error {}

// ---------- Matching to the catalog and review flags ----------

export type CatalogEntry = { id: string; name: string; category: string; unit: string; retail_price: number; min_order_qty: number; grade: string | null; variety: string | null };

const ALIASES: Record<string, string> = {
  nyanya: 'tomato', vitunguu: 'onion', 'kitunguu saumu': 'garlic', viazi: 'potato', karoti: 'carrot', sukuma: 'sukuma',
  mchicha: 'amaranth', ndizi: 'banana', embe: 'mango', parachichi: 'avocado', tikiti: 'watermelon', nanasi: 'pineapple',
  mchele: 'rice', sukari: 'sugar', mafuta: 'oil', maharage: 'beans', unga: 'flour', sembe: 'sembe', dona: 'dona', dagaa: 'sardines',
  pilipili: 'pepper', tangawizi: 'ginger', limao: 'lemon', machungwa: 'orange', kabichi: 'cabbage', bamia: 'okra', biringanya: 'eggplant',
};

function words(value: string) {
  let text = value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ');
  for (const [sw, en] of Object.entries(ALIASES)) text = text.replace(new RegExp(`\\b${sw}\\b`, 'g'), en);
  return text.split(/\s+/).filter((word) => word.length > 1).map((word) => word.replace(/oes$/, 'o').replace(/ies$/, 'y').replace(/([^s])s$/, '$1'));
}

/** Best catalog match by shared words; returns null when nothing is a confident match. */
export function matchCatalog(name: string, catalog: CatalogEntry[]) {
  const wanted = new Set(words(name));
  if (!wanted.size) return null;
  let best: { entry: CatalogEntry; score: number } | null = null;
  for (const entry of catalog) {
    const have = new Set(words(`${entry.name} ${entry.variety ?? ''}`));
    let shared = 0;
    for (const word of wanted) if (have.has(word)) shared += 1;
    if (!shared) continue;
    // Reward covering what was asked for, and lightly prefer shorter (more generic) names.
    const score = shared / wanted.size + shared / (have.size + 2);
    if (!best || score > best.score) best = { entry, score };
  }
  return best && best.score >= 0.6 ? best.entry : null;
}

export type DraftLine = {
  raw: string; name: string; unit: string; grade: string | null; qty: number | null; budget_tzs: number | null;
  catalog_product_id: string | null; category: string; unit_price: number | null; line_total: number | null;
  micro: boolean; off_catalog: boolean; flags: string[];
};
export type Draft = {
  customer: Extraction['customer']; delivery: Extraction['delivery']; notes: string | null;
  lines: DraftLine[]; missing: string[]; questions: Extraction['ambiguities'];
};

export const MIN_LINE_TZS = 100;

export function buildDraft(extraction: Extraction, catalog: CatalogEntry[]): Draft {
  const lines = extraction.items.map((item): DraftLine => {
    const match = matchCatalog(item.name, catalog);
    const unit = (item.unit ?? match?.unit ?? '').trim();
    const flags: string[] = [];
    let qty = item.qty;
    const unitPrice = match ? match.retail_price : null;
    // A money amount ("sukuma ya 500") becomes a quantity at today's price.
    if (qty === null && item.budget_tzs && unitPrice) qty = Math.round((item.budget_tzs / unitPrice) * 1000) / 1000;
    if (qty === null) flags.push('quantity');
    if (!unit) flags.push('unit');
    if (!match) flags.push('off_catalog');
    if (match && unit && match.unit !== unit) flags.push('unit_differs');
    const lineTotal = item.budget_tzs && item.qty === null ? item.budget_tzs : qty !== null && unitPrice !== null ? Math.round(qty * unitPrice) : null;
    if (lineTotal !== null && lineTotal < MIN_LINE_TZS) flags.push('below_100');
    if (unitPrice === null) flags.push('price');
    return {
      raw: item.raw, name: match?.name ?? item.name, unit: unit || match?.unit || '', grade: item.grade ?? match?.grade ?? null, qty,
      budget_tzs: item.budget_tzs, catalog_product_id: match?.id ?? null, category: match?.category ?? 'Other',
      unit_price: unitPrice, line_total: lineTotal,
      micro: Boolean(match && qty !== null && qty < (match.min_order_qty || 0)) || (lineTotal !== null && lineTotal < 1000),
      off_catalog: !match, flags,
    };
  });
  const missing: string[] = [];
  if (!extraction.customer.name) missing.push('customer.name');
  if (!extraction.customer.phone) missing.push('customer.phone');
  if (!extraction.customer.area) missing.push('customer.area');
  if (!extraction.delivery.date) missing.push('delivery.date');
  if (!extraction.delivery.window) missing.push('delivery.window');
  if (!lines.length) missing.push('items');
  return { customer: extraction.customer, delivery: extraction.delivery, notes: extraction.notes, lines, missing, questions: extraction.ambiguities };
}
