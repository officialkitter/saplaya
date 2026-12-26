import assert from 'node:assert/strict';
import test from 'node:test';
import { MEAL_TEMPLATES, pickOptions, suggestMeal, suggestMeals, suggestPicks } from '../src/highlight-generator.js';
import type { HighlightListing } from '../src/highlights.js';

const listing = (name: string, extra: Partial<HighlightListing> = {}): HighlightListing => ({
  id: name.toLowerCase().replace(/\W+/g, '-'), name, familyId: null, familyName: null, category: 'Vegetables', unit: 'kg', price: 2000, stock: 500, grade: null, tier: null, ...extra,
});

const pantry = ['Rice', 'Onion', 'Tomato', 'Garlic', 'Cooking oil', 'Maize flour', 'Spinach', 'Beans', 'Banana', 'Mango', 'Strawberry', 'Broccoli'].map((name) => listing(name));

test('a meal uses only products in stock and scales with the household', () => {
  const pilau = MEAL_TEMPLATES.find((template) => template.id === 'pilau')!;
  const forTwo = suggestMeal(pilau, 2, pantry)!;
  const forTen = suggestMeal(pilau, 10, pantry)!;
  assert.equal(forTwo.items[0].match, 'Rice');
  assert.equal(forTwo.name, 'Pilau pot for 2');
  assert.ok(!forTwo.items.some((item) => item.match === 'Cardamom'), 'out-of-stock spices are left out');
  assert.equal(forTen.items[0].qty, 2.5);
  assert.ok(forTen.items[0].qty > forTwo.items[0].qty);
});

test('a meal falls back to another option, and is skipped without its main item', () => {
  const greens = MEAL_TEMPLATES.find((template) => template.id === 'ugali-greens')!;
  assert.equal(suggestMeal(greens, 4, pantry)!.items[1].match, 'Spinach');
  const soup = MEAL_TEMPLATES.find((template) => template.id === 'soup')!;
  assert.equal(suggestMeal(soup, 4, pantry), null);
  assert.ok(suggestMeals(4, pantry).every((meal) => meal.items.length >= 3));
});

test('pick suggestions keep staples and specials apart', () => {
  const { recommended, special } = suggestPicks(pantry, 6);
  assert.deepEqual(recommended, ['Tomato', 'Onion', 'Rice', 'Maize flour', 'Beans', 'Banana']);
  assert.ok(special.includes('Strawberry') && special.includes('Broccoli'));
  assert.ok(special.every((name) => !recommended.includes(name)));
});

test('options list each product family once and its options separately', () => {
  const peppers = [
    listing('Bell pepper - Red', { familyId: 'f', familyName: 'Bell pepper', price: 3000, stock: 10 }),
    listing('Bell pepper - Green', { familyId: 'f', familyName: 'Bell pepper', price: 2500, stock: 5 }),
  ];
  const options = pickOptions([...peppers, listing('Onion')]);
  const family = options.find((option) => option.name === 'Bell pepper')!;
  assert.equal(family.kind, 'product');
  assert.equal(family.price, 2500);
  assert.equal(family.stock, 15);
  assert.ok(options.some((option) => option.name === 'Bell pepper - Red' && option.kind === 'option'));
});
