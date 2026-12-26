/**
 * Ready-made ideas for the Highlights admin: meal combos sized for a household, and starting
 * lists for Recommended and Special for you. Pure functions over today's listings, so every
 * suggestion uses only what is in stock right now.
 */
import { bestValue, matchPick, normalizeName, type ComboItem, type HighlightListing } from './highlights.js';

type MealItem = {
  /** Products to try in order; the first one in stock is used. */
  options: string[];
  /** Amount for one person, in the product's own unit (kg, litre or pieces). */
  perPerson: number;
};

export type MealTemplate = { id: string; name: string; description: string; items: MealItem[] };

/** Everyday Tanzanian meals. The first item is the main one: without it the meal is not offered. */
export const MEAL_TEMPLATES: MealTemplate[] = [
  { id: 'pilau', name: 'Pilau pot', description: 'Rice, onions, tomatoes, garlic and spices for a pot of pilau.', items: [
    { options: ['Rice'], perPerson: 0.25 },
    { options: ['Onion', 'Shallot'], perPerson: 0.1 },
    { options: ['Tomato'], perPerson: 0.1 },
    { options: ['Garlic'], perPerson: 0.03 },
    { options: ['Cardamom', 'Black pepper'], perPerson: 0.01 },
    { options: ['Cooking oil'], perPerson: 0.05 },
  ] },
  { id: 'ugali-greens', name: 'Ugali and greens', description: 'Maize flour with fresh greens, onions and tomatoes on the side.', items: [
    { options: ['Maize flour'], perPerson: 0.25 },
    { options: ['Amaranth leaves', 'Spinach', 'Kale', 'Collard greens', 'Chinese cabbage'], perPerson: 0.15 },
    { options: ['Onion', 'Spring onion'], perPerson: 0.08 },
    { options: ['Tomato'], perPerson: 0.1 },
    { options: ['Cooking oil'], perPerson: 0.03 },
  ] },
  { id: 'bean-stew', name: 'Bean stew', description: 'Beans cooked with coconut, onions, tomatoes and garlic.', items: [
    { options: ['Beans', 'Pigeon peas', 'Black-eyed peas', 'Chickpeas'], perPerson: 0.15 },
    { options: ['Coconut'], perPerson: 0.25 },
    { options: ['Onion'], perPerson: 0.08 },
    { options: ['Tomato'], perPerson: 0.1 },
    { options: ['Garlic'], perPerson: 0.02 },
    { options: ['Cooking oil'], perPerson: 0.03 },
  ] },
  { id: 'salad', name: 'Fresh salad bowl', description: 'Crisp lettuce, tomatoes, cucumber and carrots with a squeeze of lemon.', items: [
    { options: ['Lettuce', 'Cabbage', 'Arugula'], perPerson: 0.1 },
    { options: ['Tomato'], perPerson: 0.1 },
    { options: ['Cucumber'], perPerson: 0.1 },
    { options: ['Carrot'], perPerson: 0.08 },
    { options: ['Onion', 'Spring onion'], perPerson: 0.05 },
    { options: ['Lemon', 'Lime'], perPerson: 0.05 },
  ] },
  { id: 'fruit', name: 'Fruit basket', description: 'A mix of sweet fruit for breakfast, lunch boxes and dessert.', items: [
    { options: ['Banana'], perPerson: 0.4 },
    { options: ['Mango'], perPerson: 0.3 },
    { options: ['Pineapple', 'Papaya'], perPerson: 0.3 },
    { options: ['Orange', 'Passion fruit'], perPerson: 0.25 },
    { options: ['Watermelon', 'Sweet melon'], perPerson: 0.4 },
    { options: ['Avocado'], perPerson: 0.2 },
  ] },
  { id: 'soup', name: 'Vegetable soup', description: 'Potatoes, carrots, cabbage and celery for a warm pot of soup.', items: [
    { options: ['Potato', 'Sweet potato'], perPerson: 0.2 },
    { options: ['Carrot'], perPerson: 0.1 },
    { options: ['Cabbage', 'Zucchini'], perPerson: 0.1 },
    { options: ['Onion'], perPerson: 0.08 },
    { options: ['Celery', 'Coriander leaves'], perPerson: 0.03 },
    { options: ['Garlic', 'Ginger'], perPerson: 0.02 },
  ] },
  { id: 'chips', name: 'Chips and kachumbari', description: 'Potatoes and oil for chips, with a fresh tomato and onion salad.', items: [
    { options: ['Potato'], perPerson: 0.3 },
    { options: ['Cooking oil'], perPerson: 0.08 },
    { options: ['Tomato'], perPerson: 0.1 },
    { options: ['Onion'], perPerson: 0.06 },
    { options: ['Chilli pepper', 'Habanero pepper'], perPerson: 0.01 },
    { options: ['Lemon', 'Lime'], perPerson: 0.03 },
  ] },
  { id: 'chai', name: 'Chai time', description: 'Tea masala, sugar and ginger for spiced tea all week.', items: [
    { options: ['Tea masala'], perPerson: 0.03 },
    { options: ['Sugar'], perPerson: 0.15 },
    { options: ['Ginger'], perPerson: 0.03 },
    { options: ['Cardamom'], perPerson: 0.01 },
  ] },
];

/** The household sizes the admin can choose. */
export const PEOPLE_CHOICES = [1, 2, 4, 6, 10] as const;

export type MealSuggestion = { template: string; name: string; description: string; items: ComboItem[] };

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * A meal sized for `people`, using the first option of each item that is in stock. Null when the
 * main item is missing or fewer than three items are available (too thin to be a meal).
 */
export function suggestMeal(template: MealTemplate, people: number, listings: HighlightListing[]): MealSuggestion | null {
  const size = Math.min(Math.max(1, Math.round(people)), 50);
  const items: ComboItem[] = [];
  for (const [index, item] of template.items.entries()) {
    const match = item.options.find((option) => matchPick(option, listings));
    if (!match) {
      if (index === 0) return null;
      continue;
    }
    items.push({ match, qty: round(Math.max(0.25, item.perPerson * size)) });
  }
  if (items.length < 3) return null;
  const label = size === 1 ? 'for one' : `for ${size}`;
  return { template: template.id, name: `${template.name} ${label}`.slice(0, 60), description: template.description, items };
}

export function suggestMeals(people: number, listings: HighlightListing[]) {
  return MEAL_TEMPLATES.flatMap((template) => suggestMeal(template, people, listings) ?? []);
}

/** Staples most kitchens buy every week, in the order they are offered for Recommended. */
const STAPLES = ['Tomato', 'Onion', 'Rice', 'Maize flour', 'Beans', 'Potato', 'Banana', 'Spinach', 'Cooking oil', 'Carrot', 'Cabbage', 'Avocado', 'Garlic', 'Sugar', 'Mango', 'Sweet potato'];
/** Less everyday produce that makes a good "Special for you". */
const SPECIALS = ['Strawberry', 'Asparagus', 'Broccoli', 'Mushroom', 'Passion fruit', 'Pomegranate', 'Macadamia nut', 'Zucchini', 'Quinoa', 'Artichoke', 'Jackfruit', 'Custard apple', 'Vanilla bean', 'Chia seed', 'Cashew nut', 'Rosemary'];

/** Names from a wish list that are in stock today, at most `limit`. */
function available(names: string[], listings: HighlightListing[], limit: number) {
  return names.filter((name) => matchPick(name, listings)).slice(0, limit);
}

/**
 * Starting lists for Recommended and Special for you. When the wish lists run short, the most
 * recently harvested products in stock fill the rest.
 */
export function suggestPicks(listings: HighlightListing[], limit = 12) {
  const recommended = available(STAPLES, listings, limit);
  const taken = new Set(recommended.map(normalizeName));
  let special = available(SPECIALS, listings, limit).filter((name) => !taken.has(normalizeName(name)));
  if (special.length < limit) {
    const byFamily = new Map<string, HighlightListing[]>();
    for (const listing of listings) {
      const key = listing.familyName ?? listing.name;
      if (taken.has(normalizeName(key)) || special.some((name) => normalizeName(name) === normalizeName(key))) continue;
      byFamily.set(key, [...(byFamily.get(key) ?? []), listing]);
    }
    const freshest = [...byFamily.entries()]
      .map(([name, group]) => ({ name, best: bestValue(group) }))
      .filter((entry) => entry.best)
      .sort((a, b) => Date.parse(b.best!.harvestedAt ?? '') - Date.parse(a.best!.harvestedAt ?? '') || a.name.localeCompare(b.name));
    special = [...special, ...freshest.map((entry) => entry.name)].slice(0, limit);
  }
  return { recommended, special };
}

export type PickOption = { name: string; kind: 'product' | 'option'; category: string; unit: string; price: number; stock: number; listingId: string };

/**
 * Everything staff can feature, by the names Highlights understands: each product family (shown
 * at its best-value option) and each individual option.
 */
export function pickOptions(listings: HighlightListing[]): PickOption[] {
  const out = new Map<string, PickOption>();
  const families = new Map<string, HighlightListing[]>();
  for (const listing of listings) if (listing.familyName) families.set(listing.familyName, [...(families.get(listing.familyName) ?? []), listing]);
  for (const [name, group] of families) {
    const best = bestValue(group) ?? group[0];
    out.set(normalizeName(name), { name, kind: 'product', category: best.category, unit: best.unit, price: best.price, stock: group.reduce((sum, item) => sum + Math.max(0, item.stock), 0), listingId: best.id });
  }
  for (const listing of listings) {
    const key = normalizeName(listing.name);
    if (out.has(key)) continue;
    out.set(key, { name: listing.name, kind: listing.familyName ? 'option' : 'product', category: listing.category, unit: listing.unit, price: listing.price, stock: listing.stock, listingId: listing.id });
  }
  return [...out.values()].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'product' ? -1 : 1) || a.name.localeCompare(b.name));
}
