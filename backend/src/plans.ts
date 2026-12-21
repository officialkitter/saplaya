import { Router, type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { MeRequest } from './me.js';
import { secretMatches } from './me.js';
import { deriveOrderMode, priceForQuantity } from './storefront.js';

export type Cadence = 'once' | 'weekly' | 'biweekly';
export type NotifyFn = (userId: string, message: {
  type: string; subject: string; body: string; link?: string; data?: Record<string, unknown>; dedupeKey?: string;
}) => Promise<void>;

const DAY_MS = 24 * 60 * 60 * 1000;
export const PLAN_TIME_ZONE = 'Africa/Dar_es_Salaam';

/** Calendar date (YYYY-MM-DD) in Saplaya's operating time zone. */
export function localDate(now: Date, timeZone = PLAN_TIME_ZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function cadenceDays(cadence: Cadence) {
  return cadence === 'weekly' ? 7 : cadence === 'biweekly' ? 14 : 0;
}

/** The first occurrence on or after `today`, or null for a past one-off plan. */
export function rollForward(nextRunOn: string, cadence: Cadence, today: string) {
  if (nextRunOn >= today) return nextRunOn;
  const step = cadenceDays(cadence);
  if (!step) return null;
  const behind = Math.ceil((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${nextRunOn}T00:00:00Z`)) / DAY_MS);
  return addDays(nextRunOn, Math.ceil(behind / step) * step);
}

type PricedProduct = {
  id: string; name: string; unit: string; stock: number; retail_price: number; wholesale_price: number;
  wholesale_min_qty: number; bulk_price: number | null; mega_bulk_price: number | null; active?: boolean | null;
};
type PlanItem = { product_id: string | null; name: string; qty: number; unit: string };

/**
 * Estimated goods total at today's prices, priced like checkout: the order-wide mode is derived
 * from the basket quantities. Delivery is quoted at checkout.
 */
export function estimatePlan(items: PlanItem[], products: PricedProduct[], mode: 'retail' | 'wholesale') {
  const byId = new Map(products.map((product) => [product.id, product]));
  const available = items.flatMap((item) => {
    const product = item.product_id ? byId.get(item.product_id) : undefined;
    return product && product.active !== false && Number(product.stock) > 0 ? [{ qty: Math.min(item.qty, Number(product.stock)), product }] : [];
  });
  const orderMode = deriveOrderMode(available, mode);
  let total = 0;
  const lines = items.map((item) => {
    const product = item.product_id ? byId.get(item.product_id) : undefined;
    if (!product || product.active === false || Number(product.stock) <= 0) {
      return { product_id: item.product_id, name: item.name, qty: item.qty, unit_price: null, status: product ? 'out_of_stock' : 'not_in_catalog' } as const;
    }
    const qty = Math.min(item.qty, Number(product.stock));
    const unitPrice = priceForQuantity(product, qty, orderMode) ?? Number(product.retail_price);
    total += unitPrice * qty;
    return {
      product_id: product.id, name: product.name, qty, unit_price: unitPrice,
      status: qty < item.qty ? 'limited_stock' : mode === 'wholesale' && qty < product.wholesale_min_qty ? 'below_minimum' : 'ok',
    } as const;
  });
  return { total: Math.round(total), currency: 'TZS', lines, issues: lines.filter((line) => line.status !== 'ok').length };
}

const itemInput = z.object({
  product_id: z.string().uuid().nullable(),
  name: z.string().trim().min(1).max(120),
  qty: z.number().positive().max(10000),
  unit: z.string().trim().max(20).default(''),
});
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const planInput = z.object({
  name: z.string().trim().min(1).max(60),
  cadence: z.enum(['once', 'weekly', 'biweekly']),
  next_run_on: isoDate,
  delivery_window: z.string().trim().min(1).max(12),
  mode: z.enum(['retail', 'wholesale']).default('retail'),
  budget: z.number().min(0).max(1_000_000_000).nullable().default(null),
  source_list_id: z.string().uuid().nullable().default(null),
  items: z.array(itemInput).min(1).max(150),
});
const planPatch = planInput.partial().extend({
  status: z.enum(['active', 'paused', 'cancelled']).optional(),
  skip: z.literal(true).optional(),
  confirm: z.literal(true).optional(),
});

/** Planned days must be in the future (from tomorrow) and within six months. */
export function validPlanDate(date: string, today: string) {
  return !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && date > today && date <= addDays(today, 183);
}

const PLAN_FIELDS = 'id, name, cadence, next_run_on, delivery_window, mode, budget, status, source_list_id, last_quote, last_quoted_at, confirmed_for, updated_at, order_plan_items(product_id, name, qty, unit, position)';
const PRODUCT_FIELDS = 'id, name, category, unit, stock, retail_price, wholesale_price, wholesale_min_qty, bulk_price, mega_bulk_price, active';

type PlanRow = {
  id: string; customer_id?: string; name: string; cadence: Cadence; next_run_on: string; mode: 'retail' | 'wholesale';
  status: string; order_plan_items: (PlanItem & { position: number })[]; reminded_for?: string | null; delivery_window: string;
};

const sortItems = (row: PlanRow) => [...(row.order_plan_items ?? [])].sort((a, b) => a.position - b.position).map(({ position: _p, ...item }) => ({ ...item, qty: Number(item.qty) }));

/** Plans quote at the shopper's online price; index.ts plugs in the pricing rules. */
let planPrices: <T extends Record<string, unknown>>(row: T) => T = (row) => row;
export function usePlanPricing(convert: <T extends Record<string, unknown>>(row: T) => T) { planPrices = convert; }

async function loadProducts(db: SupabaseClient, items: PlanItem[]) {
  const ids = [...new Set(items.map((item) => item.product_id).filter((id): id is string => Boolean(id)))];
  if (!ids.length) return [] as PricedProduct[];
  const { data, error } = await db.from('products').select(PRODUCT_FIELDS).in('id', ids);
  if (error) throw new Error(`Could not load plan products: ${error.message}`);
  return ((data ?? []) as PricedProduct[]).map((row) => planPrices(row as unknown as Record<string, unknown>) as unknown as PricedProduct);
}

/**
 * Daily/15-minute job: roll past plans forward and pre-quote + remind for plans due within a day.
 * Never charges anyone; the customer confirms and pays through the normal checkout.
 */
export async function runPlanCron(db: SupabaseClient, notify: NotifyFn, now = new Date()) {
  const today = localDate(now);
  const tomorrow = addDays(today, 1);
  const result = { rolled: 0, completed: 0, reminded: 0 };

  const { data: overdue, error: overdueError } = await db.from('order_plans').select('id, cadence, next_run_on').eq('status', 'active').lt('next_run_on', today).limit(500);
  if (overdueError) throw new Error(`Could not load overdue plans: ${overdueError.message}`);
  for (const plan of (overdue ?? []) as { id: string; cadence: Cadence; next_run_on: string }[]) {
    const next = rollForward(plan.next_run_on, plan.cadence, today);
    const { error } = await db.from('order_plans').update(next ? { next_run_on: next, updated_at: now.toISOString() } : { status: 'completed', updated_at: now.toISOString() }).eq('id', plan.id);
    if (error) console.error('Could not roll a plan forward.', error.message);
    else if (next) result.rolled += 1; else result.completed += 1;
  }

  const { data: due, error: dueError } = await db.from('order_plans').select(`customer_id, reminded_for, ${PLAN_FIELDS}`).eq('status', 'active').lte('next_run_on', tomorrow).limit(500);
  if (dueError) throw new Error(`Could not load due plans: ${dueError.message}`);
  for (const plan of (due ?? []) as unknown as PlanRow[]) {
    if (plan.reminded_for === plan.next_run_on) continue;
    try {
      const items = sortItems(plan);
      const quote = estimatePlan(items, await loadProducts(db, items), plan.mode);
      const { error } = await db.from('order_plans').update({ last_quote: quote, last_quoted_at: now.toISOString(), reminded_for: plan.next_run_on }).eq('id', plan.id);
      if (error) throw new Error(error.message);
      const when = plan.next_run_on === today ? 'today' : 'tomorrow';
      await notify(plan.customer_id!, {
        type: 'plan_due',
        subject: `Your planned order "${plan.name}" is ${when}`,
        body: `Estimated TZS ${quote.total.toLocaleString('en-US')}${quote.issues ? `; ${quote.issues} item${quote.issues === 1 ? '' : 's'} need attention` : ''}. Confirm to check out.`,
        link: `/orders?tab=plan&plan=${plan.id}`,
        data: { plan_id: plan.id, next_run_on: plan.next_run_on },
        dedupeKey: `plan:${plan.id}:${plan.next_run_on}`,
      });
      result.reminded += 1;
    } catch (error) {
      console.error('Could not pre-quote a planned order.', error instanceof Error ? error.message : error);
    }
  }
  return result;
}

export function createPlansRouter({ db, requireUser, notify, cronSecret, extraCron }: {
  db: SupabaseClient;
  requireUser: (req: MeRequest, res: Response, next: NextFunction) => unknown;
  notify: NotifyFn;
  cronSecret: string | undefined;
  /** Other scheduled work (e.g. wishlist alerts) run in the same tick. */
  extraCron?: () => Promise<Record<string, unknown>>;
}) {
  const router = Router();
  const signedIn = (req: MeRequest, res: Response, next: NextFunction) => {
    if (!req.userId) return res.status(401).json({ error: 'A verified customer identity is required.' });
    if (req.isAnonymous) return res.status(403).json({ error: 'Log in to plan orders.' });
    return next();
  };
  const present = (row: PlanRow & Record<string, unknown>) => {
    const { order_plan_items: _items, customer_id: _c, reminded_for: _r, ...plan } = row;
    return { ...plan, budget: plan.budget === null ? null : Number(plan.budget), items: sortItems(row) };
  };
  const writeItems = async (planId: string, items: z.infer<typeof itemInput>[]) => {
    const { error: deleteError } = await db.from('order_plan_items').delete().eq('plan_id', planId);
    if (deleteError) throw new Error(deleteError.message);
    const { error } = await db.from('order_plan_items').insert(items.map((item, position) => ({ plan_id: planId, ...item, position })));
    if (error) throw new Error(error.message);
  };

  router.get('/me/plans', requireUser, signedIn, async (req: MeRequest, res) => {
    const { data, error } = await db.from('order_plans').select(PLAN_FIELDS).eq('customer_id', req.userId!).neq('status', 'cancelled').order('next_run_on');
    if (error) return res.status(503).json({ error: 'Could not load your planned orders.' });
    return res.json({ plans: ((data ?? []) as unknown as (PlanRow & Record<string, unknown>)[]).map(present) });
  });

  router.post('/me/plans/estimate', requireUser, signedIn, async (req: MeRequest, res) => {
    const parsed = z.object({ mode: z.enum(['retail', 'wholesale']).default('retail'), items: z.array(itemInput).min(1).max(150) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Add at least one item.' });
    try {
      return res.json(estimatePlan(parsed.data.items, await loadProducts(db, parsed.data.items), parsed.data.mode));
    } catch {
      return res.status(503).json({ error: 'Could not estimate this plan.' });
    }
  });

  router.post('/me/plans', requireUser, signedIn, async (req: MeRequest, res) => {
    const parsed = planInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Check the plan details and items.' });
    if (!validPlanDate(parsed.data.next_run_on, localDate(new Date()))) return res.status(400).json({ error: 'Pick a delivery day from tomorrow up to six months ahead.' });
    const { count } = await db.from('order_plans').select('id', { count: 'exact', head: true }).eq('customer_id', req.userId!).in('status', ['active', 'paused']);
    if ((count ?? 0) >= 20) return res.status(422).json({ error: 'You can keep up to 20 planned orders.' });
    const { items, ...plan } = parsed.data;
    const { data, error } = await db.from('order_plans').insert({ ...plan, customer_id: req.userId }).select('id').single();
    if (error || !data) return res.status(503).json({ error: 'Could not save your plan.' });
    try {
      await writeItems(data.id, items);
    } catch {
      await db.from('order_plans').delete().eq('id', data.id);
      return res.status(503).json({ error: 'Could not save your plan.' });
    }
    return res.status(201).json({ id: data.id });
  });

  router.patch('/me/plans/:id', requireUser, signedIn, async (req: MeRequest, res) => {
    const id = z.string().uuid().safeParse(req.params.id);
    const parsed = planPatch.safeParse(req.body);
    if (!id.success || !parsed.success) return res.status(400).json({ error: 'Check the plan details.' });
    const { data: current } = await db.from('order_plans').select('id, cadence, next_run_on, status').eq('id', id.data).eq('customer_id', req.userId!).maybeSingle();
    if (!current) return res.status(404).json({ error: 'Plan not found.' });
    const { items, skip, confirm, ...fields } = parsed.data;
    const today = localDate(new Date());
    if (fields.next_run_on && !validPlanDate(fields.next_run_on, today)) return res.status(400).json({ error: 'Pick a delivery day from tomorrow up to six months ahead.' });
    const update: Record<string, unknown> = { ...fields, updated_at: new Date().toISOString() };
    if (skip || confirm) {
      const cadence = (fields.cadence ?? current.cadence) as Cadence;
      const step = cadenceDays(cadence);
      if (confirm) update.confirmed_for = current.next_run_on;
      if (step) update.next_run_on = addDays(current.next_run_on, step);
      else update.status = skip ? 'cancelled' : 'completed';
    }
    const { error } = await db.from('order_plans').update(update).eq('id', id.data).eq('customer_id', req.userId!);
    if (error) return res.status(503).json({ error: 'Could not update your plan.' });
    if (items) {
      try { await writeItems(id.data, items); } catch { return res.status(503).json({ error: 'Could not update the plan items.' }); }
    }
    return res.json({ ok: true });
  });

  router.delete('/me/plans/:id', requireUser, signedIn, async (req: MeRequest, res) => {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: 'Unknown plan.' });
    const { error } = await db.from('order_plans').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', id.data).eq('customer_id', req.userId!);
    if (error) return res.status(503).json({ error: 'Could not cancel your plan.' });
    return res.json({ cancelled: true });
  });

  /** Triggered by the scheduler (Railway cron) with x-cron-secret. */
  router.post('/internal/cron/run', async (req: Request, res: Response) => {
    if (!secretMatches(cronSecret, req.get('x-cron-secret'))) return res.status(403).json({ error: 'Forbidden' });
    try {
      const plans = await runPlanCron(db, notify);
      const extra = extraCron ? await extraCron() : {};
      return res.json({ plans, ...extra });
    } catch (error) {
      console.error('Scheduled job failed.', error instanceof Error ? error.message : error);
      return res.status(500).json({ error: 'Scheduled job failed.' });
    }
  });

  return router;
}
