import { z } from 'zod';

/**
 * Tools for the Saplaya shopping assistant.
 *
 * Every fact the assistant states about price, stock, delivery or orders comes from one of these
 * tools, and every tool reads the existing shop API with the shopper's own token, so the assistant
 * sees exactly what the website would show that shopper and nothing more.
 *
 * Basket changes are not written on the server: the tools validate them and return actions that
 * the browser applies to its own basket, so the basket on screen is always the real one.
 */

export const PACKAGE_VALUES = ['essential', 'classic', 'premium'] as const;
export type AssistantPackage = (typeof PACKAGE_VALUES)[number];

export const SUPPORT_EMAIL = 'info@saplaya.org';
export const SUPPORT_PHONE = '+255 752 444 010';

/** Calls the shop API as the shopper. Returns the HTTP status and parsed JSON body. */
export type ShopApi = (path: string, init?: { method?: 'GET' | 'POST'; body?: unknown }) => Promise<{ status: number; body: any }>;

export type BasketLine = { product_id: string; qty: number; pkg?: AssistantPackage; name?: string; unit?: string };

export type AssistantAction =
  | { type: 'add'; product: Record<string, unknown>; qty: number; pkg?: AssistantPackage }
  | { type: 'set_quantity'; product_id: string; qty: number }
  | { type: 'checkout' }
  | { type: 'handoff'; email: string; phone: string; summary: string }
  | { type: 'open_product'; product_id: string; product: Record<string, unknown> }
  | { type: 'navigate'; page: AssistantPage; query?: string }
  | { type: 'clear_basket' };

/** Pages the assistant can open for the shopper. */
export const ASSISTANT_PAGES = ['home', 'market', 'highlights', 'basket', 'orders', 'lists', 'help', 'contact', 'account', 'how_it_works'] as const;
export type AssistantPage = (typeof ASSISTANT_PAGES)[number];

export type QuoteRecord = {
  basket_key: string;
  amount: number;
  subtotal: number;
  delivery_fee: number;
  turn: number;
};

/** Per-conversation state kept with the session. */
export type ToolState = {
  turn: number;
  basket: BasketLine[];
  lastQuote: QuoteRecord | null;
  /** Latest shopper text of this turn, used by the checkout confirmation gate. */
  latestUserText: string;
};

export type MemoryStore = {
  enabled: boolean;
  remember: (key: string, value: string) => Promise<void>;
  forget: (key?: string) => Promise<void>;
};

export type ToolContext = {
  api: ShopApi;
  state: ToolState;
  memory: MemoryStore;
  emit: (event: AssistantEvent) => void;
};

export type ConfirmCard = {
  lines: { name: string; qty: number; unit: string; unit_price: number; line_total: number; package?: AssistantPackage }[];
  subtotal: number;
  delivery_fee: number;
  amount: number;
  currency: 'TZS';
};

export type AssistantEvent =
  | { type: 'action'; action: AssistantAction }
  | { type: 'confirm'; card: ConfirmCard };

export type ToolOutcome = { content: string; isError?: boolean };

const uuid = z.string().uuid();
const qty = z.number().positive().max(10000);

const inputs = {
  search_products: z.object({ query: z.string().trim().min(1).max(100) }),
  get_product: z.object({ product_id: uuid }),
  add_to_basket: z.object({ product_id: uuid, qty, package: z.enum(PACKAGE_VALUES).optional() }),
  set_quantity: z.object({ product_id: uuid, qty: z.number().min(0).max(10000) }),
  quote_basket: z.object({ delivery_window: z.string().trim().min(1).max(20).optional() }),
  go_to_checkout: z.object({}),
  open_page: z.object({ page: z.enum(ASSISTANT_PAGES), query: z.string().trim().max(80).optional() }),
  show_product: z.object({ product_id: uuid }),
  get_delivery_options: z.object({}),
  get_recent_orders: z.object({}),
  reorder_last: z.object({}),
  get_help: z.object({ topic: z.string().trim().min(1).max(60) }),
  handoff_to_human: z.object({ summary: z.string().trim().min(1).max(600) }),
  remember_preference: z.object({ key: z.string().trim().min(1).max(40), value: z.string().trim().min(1).max(200) }),
  forget_preferences: z.object({ key: z.string().trim().min(1).max(40).optional() }),
  get_highlights: z.object({ section: z.enum(['recommended', 'special', 'trending', 'picked', 'budget', 'combos']).optional() }),
  plan_meals: z.object({
    budget_tzs: z.number().int().min(500).max(1_000_000_000),
    people: z.number().int().min(1).max(50).optional(),
    days: z.number().int().min(1).max(14).optional(),
    likes: z.string().trim().max(400).optional(),
    avoid: z.string().trim().max(200).optional(),
    utensils: z.array(z.string().trim().min(1).max(40)).max(24).optional(),
  }),
  clear_basket: z.object({}),
} as const;

export type ToolName = keyof typeof inputs;

type JsonSchema = { type: 'object'; properties: Record<string, unknown>; required?: string[] };

const definitions: Record<ToolName, { description: string; input_schema: JsonSchema }> = {
  search_products: {
    description: 'Search the Saplaya catalog. Accepts English or Swahili names (for example "tomatoes" or "nyanya"). Returns up to 10 matches in stock with id, name, unit, retail price in TZS and stock. Read at most the top 3 aloud.',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Product words, e.g. "mchicha" or "red onions".' } }, required: ['query'] },
  },
  get_product: {
    description: 'Get one product by id: price per unit, wholesale price and minimum, stock and description.',
    input_schema: { type: 'object', properties: { product_id: { type: 'string' } }, required: ['product_id'] },
  },
  add_to_basket: {
    description: 'Add a quantity of a product to the shopper\'s basket after checking it is in stock. Quantities add to what is already there. package is the packaging option; leave it out for Essential (normal price).',
    input_schema: {
      type: 'object',
      properties: {
        product_id: { type: 'string' },
        qty: { type: 'number', description: 'Amount in the product unit, e.g. 2 for 2 kg, 0.5 for 500 g.' },
        package: { type: 'string', enum: [...PACKAGE_VALUES] },
      },
      required: ['product_id', 'qty'],
    },
  },
  set_quantity: {
    description: 'Set the exact quantity of a product already in the basket. 0 removes it.',
    input_schema: { type: 'object', properties: { product_id: { type: 'string' }, qty: { type: 'number' } }, required: ['product_id', 'qty'] },
  },
  quote_basket: {
    description: 'Get the confirmed total for the current basket: each line price, subtotal, delivery charge and total in TZS. Shows a confirmation card on screen. Always call this before go_to_checkout and read the items, quantities, delivery charge and total back to the shopper.',
    input_schema: { type: 'object', properties: { delivery_window: { type: 'string', description: 'Use "morning" or "evening" for normal orders, or a bulk timeframe from get_delivery_options. Defaults to morning.' } } },
  },
  go_to_checkout: {
    description: 'Open the checkout page so the shopper can enter delivery details and pay. Only works after quote_basket was read back in an earlier reply AND the shopper then clearly said yes (or ndiyo). It never takes payment.',
    input_schema: { type: 'object', properties: {} },
  },
  open_page: {
    description: 'Open a page of the shop on the shopper\'s screen, as an assistant with access to the app. Use when the shopper asks to go somewhere, see something, or "open" a page. page "market" with query searches the Market for it (e.g. "tomatoes"). Say briefly what you opened.',
    input_schema: {
      type: 'object',
      properties: {
        page: { type: 'string', enum: [...ASSISTANT_PAGES], description: 'home, market, highlights (offers, combos, trending), basket, orders, lists (shopping lists), help, contact, account, how_it_works.' },
        query: { type: 'string', description: 'Only with page "market": what to search for.' },
      },
      required: ['page'],
    },
  },
  show_product: {
    description: 'Open a product\'s page on the shopper\'s screen (photos, options, reviews). Use after search_products when the shopper wants to see a product.',
    input_schema: { type: 'object', properties: { product_id: { type: 'string' } }, required: ['product_id'] },
  },
  get_delivery_options: {
    description: 'List delivery timeframes and their charges in TZS.',
    input_schema: { type: 'object', properties: {} },
  },
  get_recent_orders: {
    description: 'The shopper\'s 3 most recent orders with status, items and totals.',
    input_schema: { type: 'object', properties: {} },
  },
  reorder_last: {
    description: 'Add the items of the shopper\'s most recent order to the basket at today\'s prices, skipping anything out of stock.',
    input_schema: { type: 'object', properties: {} },
  },
  get_help: {
    description: 'Look up a Saplaya help article. Topics: delivery, payment, wholesale, privacy, farmers, currency, contact, packages, returns.',
    input_schema: { type: 'object', properties: { topic: { type: 'string' } }, required: ['topic'] },
  },
  handoff_to_human: {
    description: 'Pass the shopper to the Saplaya team. Shows the email and phone on screen with a short summary they can send. Use for complaints, refunds, payment problems, anything you cannot answer from a tool, or whenever the shopper asks for a person.',
    input_schema: { type: 'object', properties: { summary: { type: 'string', description: 'One or two sentences describing what the shopper needs.' } }, required: ['summary'] },
  },
  remember_preference: {
    description: 'Save a shopping preference the shopper stated (for example usual onion amount or preferred delivery time). Only works when the shopper turned memory on. Never store payment details, PINs, passwords, health or identity information.',
    input_schema: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' } }, required: ['key', 'value'] },
  },
  forget_preferences: {
    description: 'Delete one saved preference by key, or all of them when key is left out.',
    input_schema: { type: 'object', properties: { key: { type: 'string' } } },
  },
  get_highlights: {
    description: 'Today\'s offers and picks: recommended staples, specials, trending (what people order most), picked for this shopper (from their orders), budget basics, and ready-made combos with their prices. Use for "what is good today", "any offers", "what do people buy", "suggest something", or ideas for a new shopper.',
    input_schema: { type: 'object', properties: { section: { type: 'string', enum: ['recommended', 'special', 'trending', 'picked', 'budget', 'combos'], description: 'Leave out for a short summary of every section.' } } },
  },
  plan_meals: {
    description: 'Plan meals and a matching shopping list from real Saplaya products within a budget, for a number of people and days, with likes, dislikes and kitchen utensils. Returns meal ideas and priced lines (product ids) that fit the budget. Use for meal plans, weekly shopping and "what can I cook with TZS X". Afterwards offer to add the list to the basket with add_to_basket.',
    input_schema: {
      type: 'object',
      properties: {
        budget_tzs: { type: 'number', description: 'Total budget in TZS.' },
        people: { type: 'number' },
        days: { type: 'number', description: '1 to 14.' },
        likes: { type: 'string', description: 'Dishes or foods they like, e.g. "pilau, beans, fish".' },
        avoid: { type: 'string', description: 'Foods to avoid, e.g. "pork, peanuts".' },
        utensils: { type: 'array', items: { type: 'string' }, description: 'Kitchen tools they have, e.g. "gas cooker", "oven", "blender".' },
      },
      required: ['budget_tzs'],
    },
  },
  clear_basket: {
    description: 'Empty the whole basket. Only when the shopper clearly asks to clear, empty or start the basket again.',
    input_schema: { type: 'object', properties: {} },
  },
};

export const TOOL_NAMES = Object.keys(definitions) as ToolName[];

export function toolDefinitions() {
  return TOOL_NAMES.map((name) => ({
    name,
    description: definitions[name].description,
    input_schema: definitions[name].input_schema,
    eager_input_streaming: true as const,
  }));
}

/** Stable key of the basket so a quote can be matched to the exact basket that was read back. */
export function basketKey(lines: BasketLine[]) {
  return lines
    .map((line) => `${line.product_id}:${Number(line.qty.toFixed(3))}:${line.pkg ?? 'essential'}`)
    .sort()
    .join('|');
}

/**
 * Explicit agreement in English or Swahili. Hesitant or mixed answers ("yes but", "ndiyo lakini")
 * do not count, so the shopper is asked again instead of being sent on.
 */
export function isExplicitYes(text: string) {
  const normalized = text.trim().toLocaleLowerCase('en').replace(/[.!,]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.length > 60) return false;
  if (/\b(but|lakini|no|hapana|wait|subiri|change|badilisha|not|non|mais|pero|aber|nein|não|nao)\b/.test(normalized)) return false;
  if (/(لكن|لا|但是|不|ではない|लेकिन|नहीं)/.test(normalized)) return false;
  return /^(yes|yeah|yep|yes please|ndiyo|ndio|naam|confirm|confirmed|go ahead|place (the|my) order|order it|sawa|ndiyo tafadhali|yes go ahead|oui|d'accord|sí|si|sim|ja|sì|yego|haa|haan|हाँ|हां|نعم|أجل|是|是的|好|好的|确认|はい|네|예|да|evet|ndio sawa)( please| tafadhali| s'il vous plaît| por favor| bitte)?$/.test(normalized);
}

const money = (value: unknown) => Math.round(Number(value) || 0);

/** "Apple (Red · Grade A)": the product name with its option, so lines stay distinguishable. */
function labeledName(product: any) {
  const label = typeof product?.variant?.label === 'string' ? product.variant.label : '';
  return label ? `${product.name} (${label})` : String(product?.name ?? '');
}

function productSummary(product: any) {
  return {
    id: product.id,
    name: labeledName(product),
    category: product.category || undefined,
    unit: product.unit,
    price_tzs: money(product.retail_price),
    wholesale_price_tzs: product.wholesale_price ? money(product.wholesale_price) : undefined,
    wholesale_min_qty: product.wholesale_min_qty ? Number(product.wholesale_min_qty) : undefined,
    stock: Number(product.stock),
    ...variantSummary(product.variant),
  };
}

/** The drawer this listing is in: its options, pack sizes and minimum order. */
function variantSummary(variant: any) {
  if (!variant || typeof variant !== 'object') return {};
  const options = Object.fromEntries(Object.entries({
    family: variant.family?.name, color: variant.color, variety: variant.variety, class: variant.tier, grade: variant.grade, origin: variant.origin,
    size: variant.size_class, cultivation: variant.cultivation, condition: variant.condition,
  }).filter(([, value]) => typeof value === 'string' && value));
  const packs = Array.isArray(variant.packs) ? variant.packs.map((pack: any) => ({ label: pack.label, qty: Number(pack.qty) })) : [];
  const minimum = Number(variant.min_order_qty);
  return {
    ...(Object.keys(options).length ? { options } : {}),
    ...(packs.length ? { packs } : {}),
    ...(Number.isFinite(minimum) && minimum > 0 ? { min_order_qty: minimum } : {}),
  };
}

function minimumFailure(product: any, qty: number): ToolOutcome | null {
  const minimum = Number(product?.variant?.min_order_qty);
  if (!Number.isFinite(minimum) || minimum <= 0 || qty + 1e-9 >= minimum) return null;
  return fail(`The minimum order for ${product.name} is ${minimum} ${product.unit}. Ask whether they want ${minimum} ${product.unit}, or suggest another option.`);
}

/** Fields the browser basket needs; protected tier prices are never sent. */
function basketProduct(product: any) {
  const keep = ['id', 'supplier_id', 'name', 'description', 'category', 'unit', 'retail_price', 'wholesale_price', 'wholesale_min_qty', 'bulk_price', 'mega_bulk_price', 'stock', 'image_url', 'harvested_at', 'updated_at', 'farm_distance_km', 'variant', 'package_prices'];
  return Object.fromEntries(keep.filter((key) => key in product).map((key) => [key, product[key]]));
}

async function loadProduct(api: ShopApi, productId: string) {
  const { status, body } = await api(`/products/${productId}`);
  if (status === 404) return { error: 'That product is not available right now.' } as const;
  if (status >= 400 || !body?.id) return { error: 'Could not load that product right now.' } as const;
  return { product: body } as const;
}

function upsertLine(state: ToolState, line: BasketLine) {
  const existing = state.basket.find((item) => item.product_id === line.product_id);
  if (existing) Object.assign(existing, line);
  else state.basket.push(line);
  state.basket = state.basket.filter((item) => item.qty > 0);
}

export const HELP_ARTICLES: Record<string, string> = {
  delivery: 'Available delivery timeframes depend on the farms serving your location. Normal orders choose a morning or evening window; bulk orders choose a timeframe. The selected option and any delivery charge are shown before checkout. Nearby farms with stock are chosen first; a distance-based charge applies when the farm is farther away.',
  payment: 'Available payment methods and the order total are shown during checkout. Saplaya offers cash on delivery and online payment where available. The assistant never takes payment and never asks for a PIN, password or card number.',
  wholesale: 'Wholesale mode applies each product\'s wholesale price once the basket meets its minimum quantity. Larger quantities may qualify for bulk prices.',
  privacy: 'The farm sees your first name and delivery area so it can pack your order. It never sees your phone number. The assistant only remembers preferences if you turn memory on, and you can delete them at any time. Conversations are deleted after 30 days.',
  farmers: 'Farms join by filling in the form in the farmers section of saplaya.org. The team calls within 2 working days, and after approval the farm gets an email with a sign-in link.',
  currency: 'Prices can be shown as an estimate in another currency using the latest reference rate. The checkout total in TZS is confirmed before you order.',
  contact: `Email ${SUPPORT_EMAIL} or call ${SUPPORT_PHONE}.`,
  packages: 'Each product can be packed as Essential (normal price), Classic or Premium. Classic and Premium add a small percentage set by Saplaya; the exact price shows in the basket total.',
  returns: `For problems with an order, refunds or returns, contact the Saplaya team at ${SUPPORT_EMAIL} or ${SUPPORT_PHONE}.`,
};

const HELP_ALIASES: Record<string, string> = {
  usafirishaji: 'delivery', shipping: 'delivery', malipo: 'payment', pay: 'payment', mpesa: 'payment', cash: 'payment',
  jumla: 'wholesale', bulk: 'wholesale', faragha: 'privacy', data: 'privacy', memory: 'privacy', wakulima: 'farmers', farm: 'farmers',
  farmer: 'farmers', mawasiliano: 'contact', support: 'contact', refund: 'returns', refunds: 'returns', complaint: 'returns', package: 'packages',
};

export function findHelpArticle(topic: string) {
  const words = topic.toLocaleLowerCase('en').split(/[^a-z]+/).filter(Boolean);
  for (const word of words) {
    const key = HELP_ARTICLES[word] ? word : HELP_ALIASES[word];
    if (key) return { topic: key, text: HELP_ARTICLES[key] };
  }
  return null;
}

const json = (value: unknown): ToolOutcome => ({ content: JSON.stringify(value) });
const fail = (message: string): ToolOutcome => ({ content: message, isError: true });

/** Validates the model's input and runs the tool. Never throws for expected failures. */
/** Tools that only read: several in one step can run at the same time. */
const READ_ONLY_TOOLS = new Set(['search_products', 'get_product', 'get_delivery_options', 'get_recent_orders', 'get_help', 'get_highlights', 'plan_meals']);

/**
 * Runs one step's tool calls, keeping their order: look-ups side by side, anything that
 * changes the basket or the page one at a time, so the basket never races.
 */
export async function runTools<T>(calls: { name: string; input: unknown }[], ctx: ToolContext, onFailure: (name: string, error: unknown) => T, wrap: (outcome: ToolOutcome) => T): Promise<T[]> {
  const results: T[] = new Array(calls.length);
  const one = async (index: number) => {
    const call = calls[index];
    try {
      results[index] = wrap(await runTool(call.name, call.input, ctx));
    } catch (error) {
      results[index] = onFailure(call.name, error);
    }
  };
  let batch: number[] = [];
  const flush = async () => { await Promise.all(batch.map(one)); batch = []; };
  for (let index = 0; index < calls.length; index += 1) {
    if (READ_ONLY_TOOLS.has(calls[index].name)) { batch.push(index); continue; }
    await flush();
    await one(index);
  }
  await flush();
  return results;
}

export async function runTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  if (!(name in inputs)) return fail(`Unknown tool ${name}.`);
  const parsed = inputs[name as ToolName].safeParse(rawInput ?? {});
  if (!parsed.success) return fail(JSON.stringify({ INVALID_JSON: JSON.stringify(rawInput ?? null) }));
  const input = parsed.data as any;
  const { api, state } = ctx;

  switch (name as ToolName) {
    case 'search_products': {
      const { status, body } = await api(`/products?q=${encodeURIComponent(input.query)}&size=10`);
      if (status >= 400) return fail('The catalog could not be searched right now.');
      const items = (body?.items ?? []).filter((item: any) => Number(item.stock) > 0).slice(0, 10).map(productSummary);
      const families = (Array.isArray(body?.families) ? body.families : []).map((family: any) => ({
        name: family.name, choices: Number(family.drawer_count), price_from_tzs: money(family.price_from), unit: family.price_from_unit,
      }));
      return json({ query: input.query, count: items.length, ...(families.length ? { families } : {}), items });
    }
    case 'get_product': {
      const loaded = await loadProduct(api, input.product_id);
      if ('error' in loaded) return fail(loaded.error!);
      return json({ ...productSummary(loaded.product), description: loaded.product.description || undefined });
    }
    case 'add_to_basket': {
      const loaded = await loadProduct(api, input.product_id);
      if ('error' in loaded) return fail(loaded.error!);
      const product = loaded.product;
      const current = state.basket.find((line) => line.product_id === product.id)?.qty ?? 0;
      const next = Number((current + input.qty).toFixed(3));
      if (next > Number(product.stock)) {
        return fail(`Only ${Number(product.stock)} ${product.unit} of ${product.name} is in stock${current ? ` and ${current} is already in the basket` : ''}.`);
      }
      const belowMinimum = minimumFailure(product, next);
      if (belowMinimum) return belowMinimum;
      // Each basket line must be worth at least TZS 500, or it is left out of the order.
      const price = Number(product.retail_price);
      if (price > 0 && price * next < 500) {
        const weighed = /^(kg|kilogram|kilo|l|litre|liter|ltr)$/i.test(String(product.unit).trim());
        const smallest = weighed ? Math.max(0.25, Math.ceil((500 / price) * 4) / 4) : Math.max(1, Math.ceil(500 / price));
        return fail(`Each item needs at least TZS 500. The smallest amount of ${labeledName(product)} is ${smallest} ${product.unit}. Ask whether to add that.`);
      }
      upsertLine(state, { product_id: product.id, qty: next, pkg: input.package ?? state.basket.find((line) => line.product_id === product.id)?.pkg, name: labeledName(product), unit: product.unit });
      ctx.emit({ type: 'action', action: { type: 'add', product: basketProduct(product), qty: input.qty, ...(input.package ? { pkg: input.package } : {}) } });
      return json({ added: { name: labeledName(product), qty: input.qty, unit: product.unit, price_tzs: money(product.retail_price), package: input.package ?? 'essential' }, basket_qty_now: next });
    }
    case 'set_quantity': {
      const line = state.basket.find((item) => item.product_id === input.product_id);
      if (!line) return fail('That product is not in the basket.');
      if (input.qty > 0) {
        const loaded = await loadProduct(api, input.product_id);
        if ('error' in loaded) return fail(loaded.error!);
        if (input.qty > Number(loaded.product.stock)) return fail(`Only ${Number(loaded.product.stock)} ${loaded.product.unit} is in stock.`);
        const belowMinimum = minimumFailure(loaded.product, input.qty);
        if (belowMinimum) return belowMinimum;
      }
      line.qty = input.qty;
      state.basket = state.basket.filter((item) => item.qty > 0);
      ctx.emit({ type: 'action', action: { type: 'set_quantity', product_id: input.product_id, qty: input.qty } });
      return json(input.qty === 0 ? { removed: line.name ?? input.product_id } : { updated: line.name ?? input.product_id, qty: input.qty });
    }
    case 'quote_basket': {
      if (!state.basket.length) return fail('The basket is empty.');
      const window = input.delivery_window ?? 'morning';
      const items = state.basket.map((line) => ({ product_id: line.product_id, qty: line.qty, ...(line.pkg && line.pkg !== 'essential' ? { package: line.pkg } : {}) }));
      const { status, body } = await api('/checkout/quote', { method: 'POST', body: { mode: window === 'morning' || window === 'evening' ? 'retail' : 'bulk', delivery_window: window, items, currency: 'TZS' } });
      if (status >= 400) {
        const message = typeof body?.error === 'string' ? body.error : 'The total could not be confirmed right now.';
        return fail(message + (body?.mode ? ` (This basket is a ${body.mode} order; call get_delivery_options and quote again with one of its timeframes.)` : ''));
      }
      const lines = (body.items ?? []).map((item: any) => {
        const line = state.basket.find((entry) => entry.product_id === item.requested_product_id);
        return {
          name: line?.name ?? 'Item',
          qty: Number(item.qty),
          unit: line?.unit ?? '',
          unit_price: money(item.unit_price),
          line_total: Math.round(Number(item.unit_price) * Number(item.qty)),
          ...(item.package ? { package: item.package } : {}),
        };
      });
      const card: ConfirmCard = { lines, subtotal: money(body.subtotal), delivery_fee: money(body.delivery_fee), amount: money(body.amount), currency: 'TZS' };
      state.lastQuote = { basket_key: basketKey(state.basket), amount: card.amount, subtotal: card.subtotal, delivery_fee: card.delivery_fee, turn: state.turn };
      ctx.emit({ type: 'confirm', card });
      return json({ ...card, delivery_window: window, order_type: body.mode, note: 'Read back every item, quantity, the delivery charge and the total, then ask the shopper to say yes to continue to checkout.' });
    }
    case 'go_to_checkout': {
      const quote = state.lastQuote;
      if (!quote || quote.basket_key !== basketKey(state.basket)) {
        return fail('No confirmed total for this exact basket. Call quote_basket, read it back, and ask the shopper to confirm.');
      }
      if (quote.turn >= state.turn) {
        return fail('The total was only just quoted. Read it back and wait for the shopper to say yes in their next message.');
      }
      if (!isExplicitYes(state.latestUserText)) {
        return fail('The shopper has not clearly said yes to the total. Ask them to confirm with yes or ndiyo.');
      }
      ctx.emit({ type: 'action', action: { type: 'checkout' } });
      return json({ opened: 'checkout', amount_tzs: quote.amount, note: 'The shopper enters delivery details and chooses how to pay on the checkout page.' });
    }
    case 'get_delivery_options': {
      const { status, body } = await api('/delivery-options');
      if (status >= 400) return fail('Delivery options could not be loaded right now.');
      return json(body);
    }
    case 'get_recent_orders': {
      const { status, body } = await api('/orders');
      if (status === 401) return fail('Orders are only available for a signed-in account or this device\'s guest orders.');
      if (status >= 400) return fail('Orders could not be loaded right now.');
      const orders = (Array.isArray(body) ? body : []).slice(0, 3).map((order: any) => ({
        reference: String(order.id).slice(0, 8).toUpperCase(),
        status: order.status,
        placed_at: order.created_at,
        delivery_window: order.delivery_window,
        total_tzs: money(order.subtotal) + money(order.delivery_fee),
        items: (order.order_items ?? []).map((item: any) => ({ name: item.products?.name ?? 'Item', qty: Number(item.qty), unit: item.products?.unit ?? '' })),
      }));
      return json({ count: orders.length, orders });
    }
    case 'reorder_last': {
      const { status, body } = await api('/orders');
      if (status >= 400) return fail('Past orders could not be loaded right now.');
      const last = Array.isArray(body) ? body[0] : null;
      if (!last) return fail('There are no past orders on this account or device.');
      const added: unknown[] = [];
      const skipped: string[] = [];
      for (const item of last.order_items ?? []) {
        const outcome = await runTool('add_to_basket', { product_id: item.product_id, qty: Number(item.qty) }, ctx);
        if (outcome.isError) skipped.push(item.products?.name ?? 'an item');
        else added.push(JSON.parse(outcome.content).added);
      }
      return json({ added, skipped });
    }
    case 'open_page': {
      const query = input.page === 'market' ? input.query?.trim() || undefined : undefined;
      ctx.emit({ type: 'action', action: { type: 'navigate', page: input.page, ...(query ? { query } : {}) } });
      return json({ opened: input.page, ...(query ? { searched: query } : {}) });
    }
    case 'show_product': {
      const loaded = await loadProduct(api, input.product_id);
      if ('error' in loaded) return fail(loaded.error!);
      ctx.emit({ type: 'action', action: { type: 'open_product', product_id: loaded.product.id, product: basketProduct(loaded.product) } });
      return json({ opened: labeledName(loaded.product) });
    }
    case 'get_help': {
      const article = findHelpArticle(input.topic);
      return article ? json(article) : fail('No help article on that topic. Offer handoff_to_human.');
    }
    case 'handoff_to_human': {
      ctx.emit({ type: 'action', action: { type: 'handoff', email: SUPPORT_EMAIL, phone: SUPPORT_PHONE, summary: input.summary } });
      return json({ email: SUPPORT_EMAIL, phone: SUPPORT_PHONE, shown_on_screen: true });
    }
    case 'remember_preference': {
      if (!ctx.memory.enabled) return fail('Memory is off. The shopper can turn it on in the assistant panel; do not ask again this conversation.');
      if (/\b\d{4,}\b|\b(pin|password|nenosiri|card|kadi|otp)\b/i.test(`${input.key} ${input.value}`)) return fail('That cannot be stored.');
      await ctx.memory.remember(input.key, input.value);
      return json({ saved: input.key });
    }
    case 'forget_preferences': {
      await ctx.memory.forget(input.key);
      return json({ forgotten: input.key ?? 'all' });
    }
    case 'get_highlights': {
      const { status, body } = await api('/highlights');
      if (status >= 400) return fail('Highlights could not be loaded right now.');
      const brief = (items: any[], count: number) => (Array.isArray(items) ? items : []).filter((item) => Number(item?.stock) > 0).slice(0, count).map(productSummary);
      const combos = (Array.isArray(body?.combos) ? body.combos : []).slice(0, 6).map((combo: any) => ({
        name: combo.name, description: combo.description || undefined,
        total_tzs: money(combo.total),
        items: (combo.lines ?? []).slice(0, 10).map((line: any) => ({ product_id: line.product?.id, name: line.product ? labeledName(line.product) : 'Item', qty: Number(line.qty), unit: line.product?.unit })),
      }));
      const sections = Array.isArray(body?.sections) ? body.sections : [];
      if (input.section === 'combos') return json({ combos });
      if (input.section) {
        const section = sections.find((item: any) => item.id === input.section);
        return json({ section: input.section, title: section?.title, items: brief(section?.items, 8) });
      }
      return json({
        sections: sections.map((section: any) => ({ id: section.id, title: section.title, items: brief(section.items, 3) })),
        combos: combos.slice(0, 3),
      });
    }
    case 'plan_meals': {
      const { status, body } = await api('/highlights/plan', {
        method: 'POST',
        body: { budget: input.budget_tzs, people: input.people ?? 1, days: input.days ?? 1, likes: input.likes ?? '', avoid: input.avoid ?? '', utensils: input.utensils ?? [] },
      });
      if (status === 429) return fail('Too many plans were asked for just now. Suggest a few dishes from search_products instead.');
      if (status >= 400) return fail(String(body?.error ?? 'A plan could not be made right now.'));
      return json({
        budget_tzs: input.budget_tzs,
        total_tzs: money(body?.total),
        meals: (body?.meals ?? []).map((meal: any) => ({ name: meal.name, description: meal.description })),
        note: body?.note ?? undefined,
        lines: (body?.lines ?? []).map((line: any) => ({ product_id: line.product?.id, name: line.product ? labeledName(line.product) : 'Item', qty: Number(line.qty), unit: line.product?.unit, total_tzs: money(line.total) })),
      });
    }
    case 'clear_basket': {
      const count = state.basket.length;
      state.basket = [];
      ctx.emit({ type: 'action', action: { type: 'clear_basket' } });
      return json({ cleared: count });
    }
  }
  return fail(`Unknown tool ${name}.`);
}
