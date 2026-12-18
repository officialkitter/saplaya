'use client';

import { Check, ChefHat, CookingPot, Minus, PiggyBank, Plus, ShoppingBasket, Users, UtensilsCrossed, Wallet, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { SmartImage } from '@/components/ui/SmartImage';
import { useStorefrontCart } from '@/lib/cart';
import { cn, formatTZS } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { basketTotal, budgetState, fillToBudget } from '@/lib/highlights';
import { labeledName, quantityLabel } from '@/lib/product-variants';
import { isStorefrontProduct, type StorefrontProduct } from '@/lib/storefront-contract';

const BUDGET_KEY = 'saplaya.highlights.budget';
const KITCHEN_KEY = 'saplaya.highlights.kitchen';
const QUICK_AMOUNTS = [2_000, 5_000, 10_000, 20_000, 50_000, 100_000];
const UTENSILS = ['Gas stove', 'Electric stove', 'Charcoal stove (jiko)', 'Oven', 'Microwave', 'Pot (sufuria)', 'Frying pan', 'Pressure cooker', 'Rice cooker', 'Blender', 'Fridge', 'Grill', 'Steamer', 'Kettle'];
const DISHES = ['Ugali', 'Rice (wali)', 'Pilau', 'Chapati', 'Beans (maharage)', 'Greens (mboga za majani)', 'Stews', 'Soups', 'Salads', 'Juices and smoothies', 'Porridge (uji)', 'No meat'];
const DAYS = [1, 3, 7];

type Kitchen = { utensils: string[]; likes: string; avoid: string; people: number; days: number };
type Meal = { name: string; description: string; uses: string[]; utensils: string[] };
type Plan = { meals: Meal[]; note: string | null; total: number; budget: number; lines: { qty: number; total: number; product: StorefrontProduct }[] };

const EMPTY_KITCHEN: Kitchen = { utensils: [], likes: '', avoid: '', people: 1, days: 1 };
const apiUrl = () => process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') ?? '';

function parsePlan(body: any): Plan | null {
  if (!body || !Array.isArray(body.meals) || !Array.isArray(body.lines)) return null;
  return {
    meals: body.meals.filter((meal: any) => typeof meal?.name === 'string').map((meal: any) => ({
      name: meal.name,
      description: String(meal.description ?? ''),
      uses: Array.isArray(meal.uses) ? meal.uses.map(String) : [],
      utensils: Array.isArray(meal.utensils) ? meal.utensils.map(String) : [],
    })),
    note: typeof body.note === 'string' ? body.note : null,
    total: Number(body.total) || 0,
    budget: Number(body.budget) || 0,
    lines: body.lines.filter((line: any) => isStorefrontProduct(line?.product) && Number(line.qty) > 0).map((line: any) => ({ qty: Number(line.qty), total: Number(line.total) || 0, product: line.product })),
  };
}

/** A chip that can be switched on and off. */
function Toggle({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-bold transition', on ? 'border-leaf bg-leaf text-white' : 'border-line bg-white text-ink-soft hover:border-leaf/50 hover:text-ink')}>
      {on && <Check size={14} aria-hidden />}{label}
    </button>
  );
}

/**
 * Budget in any amount (in the shopper's currency when they picked one), a basket bar against it,
 * "Fill my budget", and meal ideas from Saplaya Intelligence based on their kitchen and tastes.
 */
export function BudgetPlanner({ basics }: { basics: StorefrontProduct[] }) {
  const market = useGlobalMarket();
  const { lines, addLines, preferredMode } = useStorefrontCart();
  const [budget, setBudget] = useState(0);
  const [budgetText, setBudgetText] = useState('');
  const [filled, setFilled] = useState<number | null>(null);
  const rate = market.currency !== 'TZS' && market.exchangeRate && market.exchangeRate > 0 ? market.exchangeRate : null;
  const code = rate ? market.currency : 'TSh';

  /** Shown in the shopper's currency; kept in shillings. */
  const display = (tzs: number) => {
    if (!tzs) return '';
    if (!rate) return Math.round(tzs).toLocaleString('en-US');
    const local = tzs * rate;
    return local.toLocaleString('en-US', { maximumFractionDigits: local < 100 ? 2 : 0 });
  };
  useEffect(() => {
    const saved = Number(window.localStorage.getItem(BUDGET_KEY));
    if (saved > 0) setBudget(Math.round(saved));
  }, []);
  // Re-show the amount when the currency changes.
  useEffect(() => { setBudgetText(display(budget)); }, [rate]); // eslint-disable-line react-hooks/exhaustive-deps

  const setTzs = (tzs: number, text?: string) => {
    const value = Math.max(0, Math.min(1_000_000_000, Math.round(tzs)));
    setBudget(value);
    setBudgetText(text ?? display(value));
    setFilled(null);
    if (value) window.localStorage.setItem(BUDGET_KEY, String(value)); else window.localStorage.removeItem(BUDGET_KEY);
  };
  const type = (raw: string) => {
    // Any amount: whole shillings, or up to two decimals in another currency.
    const cleaned = raw.replace(rate ? /[^\d.]/g : /[^\d]/g, '').replace(/(\..*)\./g, '$1');
    const [whole, fraction] = cleaned.split('.');
    const shown = whole ? Number(whole.slice(0, 10)).toLocaleString('en-US') + (fraction !== undefined ? `.${fraction.slice(0, 2)}` : '') : fraction !== undefined ? `0.${fraction.slice(0, 2)}` : '';
    const amount = Number(cleaned) || 0;
    setTzs(rate ? amount / rate : amount, shown);
  };

  const total = basketTotal(lines, preferredMode);
  const state = budgetState(total, budget);
  const fill = () => {
    const result = fillToBudget(basics, state.left, new Set(lines.map((line) => line.product.id)));
    if (result.lines.length) addLines(result.lines);
    setFilled(result.lines.length);
  };
  const bar = state.tone === 'over' ? 'bg-red-600' : state.tone === 'close' ? 'bg-sun-deep' : 'bg-leaf';
  const status = filled === null
    ? (budget > 0 && budget < 500 ? 'Most items start at TSh 500. Saplaya will suggest what fits.' : 'Any amount works. Delivery is added at checkout.')
    : filled ? `Added ${filled} ${filled === 1 ? 'item' : 'items'} and topped up the amounts.` : 'Nothing more fits this budget.';

  return (
    <div className="mb-5 space-y-4">
      <div className="grid gap-4 rounded-3xl border border-line bg-white p-5 shadow-sm md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] md:items-start">
        <div>
          <label htmlFor="budget-amount" className="flex items-center gap-2 text-sm font-extrabold text-ink"><Wallet size={17} aria-hidden className="text-leaf" /> Your budget</label>
          <span className="mt-2 flex items-center gap-2 rounded-2xl border-2 border-line px-3 focus-within:border-leaf">
            <span className="shrink-0 text-sm font-bold text-ink-soft">{code}</span>
            <input id="budget-amount" inputMode={rate ? 'decimal' : 'numeric'} value={budgetText} onChange={(event) => type(event.target.value)} placeholder="Any amount" aria-label={`Your budget in ${rate ? market.currency : 'Tanzanian shillings'}`} className="h-12 w-full min-w-0 bg-transparent text-lg font-extrabold outline-none" />
            {budget > 0 && <button type="button" onClick={() => setTzs(0)} aria-label="Clear budget" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-mute hover:bg-milk hover:text-ink"><X size={15} aria-hidden /></button>}
          </span>
          {rate && budget > 0 && <p className="mt-1 text-xs text-ink-mute">About {formatTZS(budget)}</p>}
          <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Quick amounts">
            {QUICK_AMOUNTS.map((amount) => (
              <button key={amount} type="button" onClick={() => setTzs(amount)} className={cn('min-h-9 rounded-full border px-3 text-xs font-bold transition', budget === amount ? 'border-leaf bg-leaf-soft text-leaf-deep' : 'border-line text-ink-soft hover:border-leaf/50')}>
                {market.formatPrice(amount)}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="text-ink-soft">Basket <strong className="text-ink">{market.formatPrice(total)}</strong></span>
            {budget > 0 && (
              <span className={cn('font-extrabold', state.tone === 'over' ? 'text-red-700' : 'text-leaf-deep')}>
                {state.tone === 'over' ? `${market.formatPrice(-state.left)} over` : `${market.formatPrice(state.left)} left`}
              </span>
            )}
          </div>
          <div className="mt-2 h-3 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Basket against budget" aria-valuemin={0} aria-valuemax={100} aria-valuenow={state.percent}>
            <div className={cn('h-full rounded-full transition-[width] duration-700', bar)} style={{ width: `${budget > 0 ? state.percent : 0}%` }} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" onClick={fill} disabled={!(state.left > 0)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-leaf px-4 text-sm font-extrabold text-white transition hover:bg-leaf-deep disabled:cursor-not-allowed disabled:opacity-50">
              <PiggyBank size={16} aria-hidden /> Fill my budget
            </button>
            <p className="text-xs text-ink-soft" role="status">{status}</p>
          </div>
        </div>
      </div>
      <MealPlanner budget={budget} formatPrice={market.formatPrice} location={market.location} />
    </div>
  );
}

function MealPlanner({ budget, formatPrice, location }: { budget: number; formatPrice: (tzs: number) => string; location: { lat: number; lng: number } | null }) {
  const { addLines } = useStorefrontCart();
  const [kitchen, setKitchen] = useState<Kitchen>(EMPTY_KITCHEN);
  const [customTool, setCustomTool] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(KITCHEN_KEY) ?? 'null');
      if (saved && Array.isArray(saved.utensils)) setKitchen({ ...EMPTY_KITCHEN, ...saved });
    } catch { /* first visit */ }
  }, []);
  const update = (change: Partial<Kitchen>) => {
    setKitchen((current) => {
      const next = { ...current, ...change };
      try { window.localStorage.setItem(KITCHEN_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
      return next;
    });
  };
  const toggleTool = (tool: string) => update({ utensils: kitchen.utensils.includes(tool) ? kitchen.utensils.filter((item) => item !== tool) : [...kitchen.utensils, tool].slice(0, 24) });
  const addTool = () => {
    const tool = customTool.trim().slice(0, 40);
    if (tool && !kitchen.utensils.includes(tool)) update({ utensils: [...kitchen.utensils, tool].slice(0, 24) });
    setCustomTool('');
  };
  const toggleDish = (dish: string) => {
    const parts = kitchen.likes.split(',').map((part) => part.trim()).filter(Boolean);
    const next = parts.includes(dish) ? parts.filter((part) => part !== dish) : [...parts, dish];
    update({ likes: next.join(', ').slice(0, 400) });
  };
  const likedDishes = new Set(kitchen.likes.split(',').map((part) => part.trim()));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!(budget > 0)) {
      setError('Enter your budget above first. Any amount works.');
      document.getElementById('budget-amount')?.focus();
      return;
    }
    setLoading(true);
    setError('');
    setAdded(false);
    try {
      const query = location ? `?lat=${location.lat}&lng=${location.lng}` : '';
      const response = await fetch(`${apiUrl()}/highlights/plan${query}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ budget, utensils: kitchen.utensils, likes: kitchen.likes, avoid: kitchen.avoid, people: kitchen.people, days: kitchen.days }),
      });
      const body = await response.json().catch(() => null);
      const parsed = response.ok ? parsePlan(body) : null;
      if (!parsed) throw new Error(body?.error ?? 'Saplaya could not make a plan this time. Please try again.');
      setPlan(parsed);
      window.setTimeout(() => document.getElementById('meal-plan-result')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Saplaya could not make a plan this time. Please try again.');
    } finally {
      setLoading(false);
    }
  };
  const addAll = () => {
    if (!plan?.lines.length) return;
    addLines(plan.lines.map((line) => ({ product: line.product, qty: line.qty })));
    setAdded(true);
  };

  const field = 'text-sm font-extrabold text-ink';
  return (
    <section aria-labelledby="meal-planner-title" className="rounded-3xl border border-line bg-white p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-leaf text-white"><ChefHat size={20} aria-hidden /></span>
        <div className="min-w-0">
          <h3 id="meal-planner-title" className="font-display text-lg font-extrabold text-ink">Plan meals with Saplaya</h3>
          <p className="text-sm text-ink-soft">Tell us what is in your kitchen and what you like. Saplaya suggests meals and a shopping list that fits your budget.</p>
        </div>
      </div>

      <form onSubmit={submit} className="mt-5 grid gap-5 lg:grid-cols-2">
        <fieldset className="min-w-0">
          <legend className={cn(field, 'flex items-center gap-2')}><CookingPot size={16} aria-hidden className="text-leaf" /> What do you have in your kitchen?</legend>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {UTENSILS.map((tool) => <Toggle key={tool} on={kitchen.utensils.includes(tool)} label={tool} onClick={() => toggleTool(tool)} />)}
            {kitchen.utensils.filter((tool) => !UTENSILS.includes(tool)).map((tool) => <Toggle key={tool} on label={tool} onClick={() => toggleTool(tool)} />)}
          </div>
          <div className="mt-2 flex gap-2">
            <input value={customTool} onChange={(event) => setCustomTool(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addTool(); } }} maxLength={40} placeholder="Something else, e.g. clay pot" aria-label="Add another kitchen tool" className="h-10 min-w-0 flex-1 rounded-xl border border-line px-3 text-[15px] outline-none focus:border-leaf" />
            <button type="button" onClick={addTool} disabled={!customTool.trim()} className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-line px-3 text-sm font-bold text-ink hover:border-leaf disabled:opacity-50"><Plus size={15} aria-hidden />Add</button>
          </div>
        </fieldset>

        <div className="min-w-0 space-y-4">
          <fieldset>
            <legend className={cn(field, 'flex items-center gap-2')}><UtensilsCrossed size={16} aria-hidden className="text-leaf" /> What do you like to cook or eat?</legend>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {DISHES.map((dish) => <Toggle key={dish} on={likedDishes.has(dish)} label={dish} onClick={() => toggleDish(dish)} />)}
            </div>
            <textarea value={kitchen.likes} onChange={(event) => update({ likes: event.target.value.slice(0, 400) })} rows={2} placeholder="Your menu or favourite meals, e.g. pilau on Sunday, chapati and beans, fresh juice" aria-label="Meals you like" className="mt-2 w-full resize-none rounded-xl border border-line px-3 py-2 text-[15px] outline-none focus:border-leaf" />
          </fieldset>
          <label className="block">
            <span className={field}>Anything to avoid?</span>
            <input value={kitchen.avoid} onChange={(event) => update({ avoid: event.target.value.slice(0, 200) })} placeholder="Allergies, dislikes or diet (optional)" className="mt-2 h-10 w-full rounded-xl border border-line px-3 text-[15px] outline-none focus:border-leaf" />
          </label>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div>
              <span className={cn(field, 'flex items-center gap-2')}><Users size={16} aria-hidden className="text-leaf" /> People</span>
              <div className="mt-1.5 inline-flex items-center rounded-full border border-line">
                <button type="button" onClick={() => update({ people: Math.max(1, kitchen.people - 1) })} aria-label="Fewer people" className="grid h-10 w-10 place-items-center rounded-full hover:bg-milk"><Minus size={15} aria-hidden /></button>
                <span className="w-8 text-center font-extrabold tabular-nums" aria-live="polite">{kitchen.people}</span>
                <button type="button" onClick={() => update({ people: Math.min(50, kitchen.people + 1) })} aria-label="More people" className="grid h-10 w-10 place-items-center rounded-full hover:bg-milk"><Plus size={15} aria-hidden /></button>
              </div>
            </div>
            <div>
              <span className={field}>For</span>
              <div className="mt-1.5 inline-flex rounded-full border border-line p-0.5" role="radiogroup" aria-label="Number of days">
                {DAYS.map((days) => (
                  <button key={days} type="button" role="radio" aria-checked={kitchen.days === days} onClick={() => update({ days })} className={cn('min-h-9 rounded-full px-3.5 text-sm font-bold', kitchen.days === days ? 'bg-leaf text-white' : 'text-ink-soft hover:text-ink')}>
                    {days === 1 ? '1 day' : days === 7 ? '1 week' : `${days} days`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 lg:col-span-2">
          <button type="submit" disabled={loading} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 text-sm font-extrabold text-sun transition hover:bg-leaf-deep disabled:opacity-60">
            <ChefHat size={17} aria-hidden />{loading ? 'Planning your meals…' : 'Suggest meals'}
          </button>
          <span className="text-xs text-ink-soft">{budget > 0 ? `Budget ${formatPrice(budget)} for ${kitchen.people} ${kitchen.people === 1 ? 'person' : 'people'}` : 'Set a budget above first'}</span>
          {error && <p role="alert" className="w-full text-sm font-semibold text-red-700">{error}</p>}
        </div>
      </form>

      {loading && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
          {[0, 1, 2].map((index) => <div key={index} className="h-28 animate-pulse rounded-2xl bg-leaf-soft" />)}
        </div>
      )}

      {plan && !loading && (
        <div id="meal-plan-result" className="mt-6 scroll-mt-28 border-t border-line pt-5">
          {plan.note && <p className="mb-4 rounded-2xl bg-sun-soft px-4 py-3 text-sm text-ink">{plan.note}</p>}
          {plan.meals.length > 0 && (
            <>
              <h4 className="font-display text-base font-extrabold text-ink">Meals you can make</h4>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {plan.meals.map((meal) => (
                  <li key={meal.name} className="rounded-2xl border border-line bg-milk/60 p-4">
                    <p className="font-extrabold text-ink">{meal.name}</p>
                    {meal.description && <p className="mt-1 text-sm text-ink-soft">{meal.description}</p>}
                    {meal.uses.length > 0 && <p className="mt-2 text-xs text-ink-soft"><span className="font-bold text-ink">Uses:</span> {meal.uses.join(', ')}</p>}
                    {meal.utensils.length > 0 && <p className="mt-1 text-xs text-ink-soft"><span className="font-bold text-ink">Cook with:</span> {meal.utensils.join(', ')}</p>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {plan.lines.length > 0 && (
            <div className="mt-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="font-display text-base font-extrabold text-ink">Shopping list</h4>
                <p className="text-sm text-ink-soft"><strong className="text-ink">{formatPrice(plan.total)}</strong> of {formatPrice(plan.budget)}</p>
              </div>
              <ul className="mt-3 divide-y divide-line rounded-2xl border border-line">
                {plan.lines.map((line) => (
                  <li key={line.product.id} className="flex items-center gap-3 px-3 py-2.5">
                    <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-milk">
                      <SmartImage src={line.product.image_url ?? undefined} alt="" label={line.product.name} className="absolute inset-0" frame={line.product.image_frame} frameMode={line.product.image_fit === 'fill' ? 'cover' : 'contain'} imgClassName={line.product.image_fit === 'fill' ? '!object-cover' : 'object-contain p-1'} sizes="48px" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-ink">{labeledName(line.product)}</span>
                      <span className="block text-xs text-ink-soft">{quantityLabel(line.qty, line.product.unit)}</span>
                    </span>
                    <span className="shrink-0 text-sm font-extrabold tabular-nums text-ink">{formatPrice(line.total)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button type="button" onClick={addAll} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-leaf px-5 text-sm font-extrabold text-white transition hover:bg-leaf-deep">
                  {added ? <Check size={16} aria-hidden /> : <ShoppingBasket size={16} aria-hidden />}{added ? 'Added to your basket' : 'Add all to basket'}
                </button>
                <span className="text-xs text-ink-soft">Prices are today’s. Delivery is added at checkout. Check amounts before you pay.</span>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
