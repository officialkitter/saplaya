import { z } from 'zod';
import { bestByGroup, fitQuantity, HIGHLIGHT_MIN_LINE_TZS, type HighlightListing } from './highlights.js';

/** What the shopper tells the planner. The budget is in Tanzanian shillings and can be any amount. */
export const mealPlanInput = z.object({
  budget: z.number().int().min(1).max(1_000_000_000),
  utensils: z.array(z.string().trim().min(1).max(40)).max(24).default([]),
  likes: z.string().trim().max(400).default(''),
  avoid: z.string().trim().max(200).default(''),
  people: z.number().int().min(1).max(50).default(1),
  days: z.number().int().min(1).max(14).default(1),
});
export type MealPlanInput = z.infer<typeof mealPlanInput>;

export type MealIdea = { name: string; description: string; uses: string[]; utensils: string[] };
export type PlanLine = { listing: HighlightListing; qty: number; total: number };
export type MealPlan = { meals: MealIdea[]; lines: PlanLine[]; total: number; note: string | null };

/** The most products sent to the model: the best value option of each product. */
const MAX_CANDIDATES = 160;

/** One option per product (the best value one), in stock and priced. */
export function planCandidates(listings: HighlightListing[]) {
  return [...bestByGroup(listings).values()]
    .filter((listing) => listing.stock > 0 && listing.price > 0)
    .sort((a, b) => a.category.localeCompare(b.category) || a.price - b.price)
    .slice(0, MAX_CANDIDATES);
}

const clean = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();

export function mealPlanPrompt(input: MealPlanInput, candidates: HighlightListing[]) {
  const catalog = candidates.map((listing, index) => `${index + 1}. ${clean(listing.name)} | ${clean(listing.category) || 'Other'} | TZS ${Math.round(listing.price)} per ${clean(listing.unit) || 'unit'}`).join('\n');
  return [
    'You plan home meals for a shopper on Saplaya, a fresh produce market in Tanzania.',
    'Suggest meals they can cook with the kitchen tools they have, matching what they like, and a shopping list from the product list only.',
    'Rules:',
    '- Use only products from the list, by their number. Never invent products.',
    `- The list total must not be more than the budget (TZS ${input.budget}). Prices are per unit; qty is in that unit (kg can be 0.25 steps).`,
    `- Each line should be worth at least TZS ${HIGHLIGHT_MIN_LINE_TZS} when the budget allows.`,
    '- Only suggest meals that need the tools listed. If no tools are listed, suggest simple meals for a basic stove and pot.',
    '- Respect anything to avoid (allergies, dislikes, diet).',
    `- Plan for ${input.people} ${input.people === 1 ? 'person' : 'people'} and ${input.days} ${input.days === 1 ? 'day' : 'days'}. Spend most of the budget when it is enough; if it is small, pick the most filling, best value items.`,
    '- Give 2 to 6 meals. Names may be local (for example Ugali, Wali, Pilau, Chapati, Maharage, Mchicha). Descriptions: one short sentence in plain English.',
    '- Add a short note only when something important is missing (for example meat, fish or rice is not in the list, or the budget is very small).',
    '',
    `Kitchen tools: ${input.utensils.length ? input.utensils.map(clean).join(', ') : 'not given'}`,
    `Likes to cook or eat: ${clean(input.likes) || 'not given'}`,
    `Avoid: ${clean(input.avoid) || 'nothing'}`,
    '',
    'Products:',
    catalog,
  ].join('\n');
}

/** The JSON shape the model must return. */
export const MEAL_PLAN_SCHEMA = {
  type: 'object',
  properties: {
    meals: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          products: { type: 'array', items: { type: 'integer' } },
          utensils: { type: 'array', items: { type: 'string' } },
        },
        required: ['name', 'description', 'products', 'utensils'],
      },
    },
    basket: {
      type: 'array',
      items: { type: 'object', properties: { product: { type: 'integer' }, qty: { type: 'number' } }, required: ['product', 'qty'] },
    },
    note: { type: 'string' },
  },
  required: ['meals', 'basket'],
};

const rawPlan = z.object({
  meals: z.array(z.object({
    name: z.string(),
    description: z.string().default(''),
    products: z.array(z.number()).default([]),
    utensils: z.array(z.string()).default([]),
  })).default([]),
  basket: z.array(z.object({ product: z.number(), qty: z.number() })).default([]),
  note: z.string().optional(),
});

const short = (value: string, max: number) => clean(value).slice(0, max);

/**
 * Checks the model's answer against the real list: unknown products are dropped, quantities are
 * rounded to what can be sold and kept within stock, and lines are removed from the end until the
 * total fits the budget.
 */
export function finishPlan(raw: unknown, candidates: HighlightListing[], budget: number): MealPlan | null {
  const parsed = rawPlan.safeParse(raw);
  if (!parsed.success) return null;
  const pick = (index: number) => (Number.isInteger(index) && index >= 1 && index <= candidates.length ? candidates[index - 1] : null);
  const lines: PlanLine[] = [];
  for (const entry of parsed.data.basket) {
    const listing = pick(entry.product);
    if (!listing || lines.some((line) => line.listing.id === listing.id)) continue;
    const qty = fitQuantity(listing, entry.qty) ?? fitQuantity(listing, Math.min(entry.qty, listing.stock));
    if (qty === null || !(qty > 0)) continue;
    lines.push({ listing, qty, total: Math.round(listing.price * qty) });
  }
  // Trim quantities, then lines, until the budget is met.
  let total = lines.reduce((sum, line) => sum + line.total, 0);
  for (let pass = 0; total > budget && pass < 40; pass += 1) {
    const biggest = [...lines].sort((a, b) => b.total - a.total)[0];
    if (!biggest) break;
    const smaller = fitQuantity(biggest.listing, biggest.qty / 2);
    if (smaller !== null && smaller < biggest.qty) {
      biggest.qty = smaller;
      biggest.total = Math.round(biggest.listing.price * smaller);
    } else {
      lines.splice(lines.indexOf(biggest), 1);
    }
    total = lines.reduce((sum, line) => sum + line.total, 0);
  }
  const inBasket = new Set(lines.map((line) => line.listing.id));
  const meals = parsed.data.meals.slice(0, 6).flatMap((meal) => {
    const name = short(meal.name, 60);
    if (!name) return [];
    const uses = meal.products.map(pick).filter((listing): listing is HighlightListing => !!listing && inBasket.has(listing.id)).map((listing) => listing.name);
    return [{ name, description: short(meal.description, 200), uses: [...new Set(uses)].slice(0, 10), utensils: meal.utensils.map((tool) => short(tool, 30)).filter(Boolean).slice(0, 6) }];
  });
  if (!meals.length && !lines.length) return null;
  const note = parsed.data.note ? short(parsed.data.note, 240) : '';
  return { meals, lines, total, note: note || null };
}

/** Statuses worth trying the next model for. */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

/** Asks Gemini for a JSON answer, trying the fallback models when one is busy. */
export async function geminiJson({ apiKey, models, prompt, schema, fetchImpl = fetch, timeoutMs = 30_000 }: {
  apiKey: string;
  models: string[];
  prompt: string;
  schema: Record<string, unknown>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<unknown> {
  let lastError: Error = new Error('No model is available.');
  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.7, maxOutputTokens: 4096, thinkingConfig: { thinkingLevel: 'low' } },
        }),
      });
      if (!response.ok) {
        lastError = new Error(`Gemini ${model} answered ${response.status}.`);
        if (RETRYABLE.has(response.status)) continue;
        throw lastError;
      }
      const body: any = await response.json();
      const text = (body?.candidates?.[0]?.content?.parts ?? []).filter((part: any) => !part.thought).map((part: any) => part.text ?? '').join('');
      return JSON.parse(text);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (controller.signal.aborted || lastError instanceof SyntaxError) continue;
      if (!/answered (429|5\d\d)/.test(lastError.message)) throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}
