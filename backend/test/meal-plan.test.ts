import assert from 'node:assert/strict';
import test from 'node:test';
import type { HighlightListing } from '../src/highlights.js';
import { finishPlan, geminiJson, mealPlanInput, mealPlanPrompt, planCandidates } from '../src/meal-plan.js';

const listing = (id: string, name: string, price: number, unit = 'kg', extra: Partial<HighlightListing> = {}): HighlightListing => ({
  id, name, familyId: null, familyName: null, category: 'Vegetables', unit, price, stock: 100, grade: null, tier: null, harvestedAt: null, ...extra,
});

const beans = listing('b', 'Beans', 3000);
const rice = listing('r', 'Rice', 2800);
const spinach = listing('s', 'Spinach', 1000, 'bunch');
const candidates = [beans, rice, spinach];

test('the budget accepts any whole amount and fills defaults', () => {
  const small = mealPlanInput.parse({ budget: 300 });
  assert.equal(small.budget, 300);
  assert.equal(small.people, 1);
  assert.deepEqual(small.utensils, []);
  assert.equal(mealPlanInput.parse({ budget: 250_000_000 }).budget, 250_000_000);
  assert.equal(mealPlanInput.safeParse({ budget: 0 }).success, false);
});

test('the prompt lists products by number and carries the kitchen and tastes', () => {
  const prompt = mealPlanPrompt(mealPlanInput.parse({ budget: 20000, utensils: ['Charcoal stove', 'Pot'], likes: 'rice and beans', people: 3 }), candidates);
  assert.match(prompt, /1\. Beans \| Vegetables \| TZS 3000 per kg/);
  assert.match(prompt, /Kitchen tools: Charcoal stove, Pot/);
  assert.match(prompt, /Likes to cook or eat: rice and beans/);
  assert.match(prompt, /3 people/);
});

test('unknown products are dropped and quantities are rounded', () => {
  const plan = finishPlan({
    meals: [{ name: 'Wali na maharage', description: 'Rice with beans.', products: [1, 2, 9], utensils: ['Pot'] }],
    basket: [{ product: 1, qty: 1.1 }, { product: 2, qty: 2 }, { product: 9, qty: 1 }, { product: 1, qty: 3 }],
  }, candidates, 20000)!;
  assert.deepEqual(plan.lines.map((line) => [line.listing.id, line.qty]), [['b', 1], ['r', 2]]);
  assert.equal(plan.total, 3000 + 5600);
  assert.deepEqual(plan.meals[0].uses, ['Beans', 'Rice']);
});

test('the list is trimmed until it fits the budget', () => {
  const plan = finishPlan({
    meals: [{ name: 'Stew', description: '', products: [1, 2, 3], utensils: [] }],
    basket: [{ product: 1, qty: 4 }, { product: 2, qty: 4 }, { product: 3, qty: 2 }],
  }, candidates, 7000)!;
  assert.ok(plan.total <= 7000, `total ${plan.total}`);
  assert.ok(plan.lines.length >= 1);
});

test('a malformed answer gives no plan', () => {
  assert.equal(finishPlan({ meals: 'none' }, candidates, 5000), null);
  assert.equal(finishPlan({ meals: [], basket: [] }, candidates, 5000), null);
});

test('candidates skip items out of stock', () => {
  const ids = planCandidates([beans, listing('x', 'Gone', 500, 'kg', { stock: 0 })]).map((item) => item.id);
  assert.deepEqual(ids, ['b']);
});

test('geminiJson tries the next model when one is busy', async () => {
  const called: string[] = [];
  const fake = (async (url: string) => {
    called.push(url);
    if (url.includes('busy')) return new Response('{}', { status: 503 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }), { status: 200 });
  }) as typeof fetch;
  const result = await geminiJson({ apiKey: 'k', models: ['busy', 'good'], prompt: 'p', schema: {}, fetchImpl: fake });
  assert.deepEqual(result, { ok: true });
  assert.equal(called.length, 2);
});
