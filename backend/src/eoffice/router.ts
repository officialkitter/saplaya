/**
 * eOffice gateway: /eoffice/*
 * Staff only (Supabase employee login + team role). Every route is limited to the malls in the
 * member's operation areas (set in Admin -> Team), and every change is written to the
 * append-only audit trail. Malls sit on the platform's own country / region / district codes.
 * (In the database a mall is still a row of regional_hubs; "hub" survives only in column names.)
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { City, State } from 'country-state-city';
import { z } from 'zod';
import { tanzaniaDay } from '../occasions.js';
import { addDays, weekSummary, type WeekLine, type WeekQuote } from './week.js';
import { englishMessage, languageCode } from './message.js';
import { buildDraft, IntakeError, MIN_LINE_TZS, type CatalogEntry } from './intake.js';
import { withDiscounts, type RunnerLine } from './logic.js';
import { parsePin, validPin } from '../geo.js';
import type { Services } from './services.js';

export const EOFFICE_PERMS = ['eoffice.intake', 'eoffice.procure', 'eoffice.approve', 'eoffice.dispatch', 'eoffice.ledger', 'eoffice.manage'] as const;
export type EofficePerm = typeof EOFFICE_PERMS[number];

export type EofficeMember = {
  id: string; user_id: string; full_name: string; role_label: string; permissions: string[];
  operation_scope_mode: 'global' | 'restricted';
  operation_scopes: { country_code?: string | null; region_code?: string | null; region_name?: string | null; district_code?: string | null; district_name?: string | null }[];
  email?: string; department?: string; job_title?: string | null; job_description?: string | null;
};
type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
type Hub = {
  id: string; code: string; name: string; region_name: string; morning_cutoff: string; margin_floor_pct: number;
  default_delivery_fee: number; market_zones: Record<string, string>; active: boolean;
  country_code: string; region_code: string | null; district_code: string | null; district_name: string | null;
  address: string | null; phone: string | null; latitude: number | null; longitude: number | null;
};
const HUB_COLUMNS = 'id, code, name, region_name, morning_cutoff, margin_floor_pct, default_delivery_fee, market_zones, active, country_code, region_code, district_code, district_name, address, phone, latitude, longitude';

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const windowSchema = z.enum(['morning', 'evening']);

type MallPlace = { region_name: string; country_code?: string | null; region_code?: string | null; district_code?: string | null };
type Scope = EofficeMember['operation_scopes'][number];

/** Whether one operation area (from Admin -> Team) covers a mall, with the platform's rules. */
function scopeCovers(scope: Scope, mall: MallPlace) {
  const country = mall.country_code ?? 'TZ';
  if (scope.country_code && scope.country_code !== country) return false;
  const wholeCountry = !scope.region_code && !scope.region_name;
  if (wholeCountry) return Boolean(scope.country_code);
  const sameRegion = scope.region_code && mall.region_code
    ? scope.region_code === mall.region_code
    : (scope.region_name ?? '').trim().toLowerCase() === mall.region_name.trim().toLowerCase();
  if (!sameRegion) return false;
  return !scope.district_code || !mall.district_code || scope.district_code === mall.district_code;
}

/** Malls a member may work in. Global scope sees every mall; restricted scope sees malls in its areas. */
export function hubsInScope<T extends MallPlace>(member: Pick<EofficeMember, 'operation_scope_mode' | 'operation_scopes'>, hubs: T[]) {
  if (member.operation_scope_mode !== 'restricted') return hubs;
  return hubs.filter((hub) => member.operation_scopes.some((scope) => scopeCovers(scope, hub)));
}
export const mallsInScope = hubsInScope;

/** The mall that matches the member's first assigned area: their primary location by default. */
export function defaultMall<T extends MallPlace & { id: string }>(member: Pick<EofficeMember, 'operation_scopes'>, malls: T[]) {
  for (const scope of member.operation_scopes) {
    const match = malls.find((mall) => scope.region_code || scope.region_name ? scopeCovers(scope, mall) : false);
    if (match) return match;
  }
  return malls[0] ?? null;
}

const NEXT_STATUS: Record<string, { to: string[]; perm: EofficePerm }[]> = {
  quoted: [{ to: ['accepted', 'cancelled'], perm: 'eoffice.intake' }],
  accepted: [{ to: ['cancelled'], perm: 'eoffice.intake' }],
  procured: [{ to: ['packed'], perm: 'eoffice.dispatch' }],
  packed: [{ to: ['dispatched'], perm: 'eoffice.dispatch' }],
  dispatched: [{ to: ['delivered'], perm: 'eoffice.dispatch' }],
};
/** Platform orders may also go straight from accepted to packed: farm-supplied orders skip the market. */
const PLATFORM_EXTRA: Record<string, { to: string[]; perm: EofficePerm }[]> = {
  accepted: [{ to: ['packed'], perm: 'eoffice.dispatch' }],
};
export function allowedTransition(from: string, to: string, source?: string): EofficePerm | null {
  for (const rule of NEXT_STATUS[from] ?? []) if (rule.to.includes(to)) return rule.perm;
  if (source === 'platform') for (const rule of PLATFORM_EXTRA[from] ?? []) if (rule.to.includes(to)) return rule.perm;
  return null;
}

/** The platform order status that matches an eOffice status, for the orders that came from the website or app. */
export const ORDER_STATUS_FOR: Record<string, 'packing' | 'en_route' | 'delivered' | 'cancelled'> = {
  packed: 'packing', dispatched: 'en_route', delivered: 'delivered', cancelled: 'cancelled',
};
const ORDER_RANK: Record<string, number> = { pending: 1, packing: 2, en_route: 3, delivered: 4 };

/** Who or where an audit entry came from, for the grouped timeline. */
export function channelOf(action: string, detail: Record<string, unknown> = {}): 'online' | 'store' | 'office' | 'market' | 'road' | 'system' {
  if (typeof detail.channel === 'string' && ['online', 'store', 'office', 'market', 'road'].includes(detail.channel)) return detail.channel as 'online';
  if (action.startsWith('online.')) return 'online';
  if (action.startsWith('pos.') || action.startsWith('activity.')) return 'store';
  if (action.startsWith('batch.') || action.startsWith('price.') || action.startsWith('item.')) return 'market';
  if (['quote.packed', 'quote.dispatched', 'quote.delivered', 'quote.location'].includes(action)) return 'road';
  if (action.startsWith('quote.') || action.startsWith('intake.')) return 'office';
  return 'system';
}

export type ChannelQuote = { status: string; source: string; payment_method?: string | null; subtotal: number; delivery_fee: number; discount?: number | null };
export type CashMove = { kind: string; amount: number | null; payment_method?: string | null };

/** Sales by where they came from: online (website or app), office (phone, text, photo) and store (point of sale). */
export function channelTotals(quotes: ChannelQuote[]) {
  const totals = { online: { orders: 0, value: 0 }, office: { orders: 0, value: 0 }, store: { orders: 0, value: 0 } };
  for (const quote of quotes) {
    if (quote.status === 'cancelled' || quote.status === 'quoted') continue;
    const key = quote.source === 'platform' ? 'online' : quote.source === 'pos' ? 'store' : 'office';
    totals[key].orders += 1;
    totals[key].value += Number(quote.subtotal) + Number(quote.delivery_fee) - Number(quote.discount ?? 0);
  }
  return totals;
}

/** The cash drawer: store sales paid in cash, plus cash in, less cash out and expenses. Other methods are listed apart. */
export function cashTotals(moves: CashMove[], quotes: ChannelQuote[]) {
  const sales: Record<string, number> = {};
  for (const quote of quotes) {
    if (quote.source !== 'pos' || quote.status === 'cancelled') continue;
    const method = quote.payment_method ?? 'cash';
    sales[method] = (sales[method] ?? 0) + Number(quote.subtotal);
  }
  let cashIn = 0; let cashOut = 0; let expenses = 0;
  for (const move of moves) {
    const amount = Number(move.amount) || 0;
    if (move.kind === 'cash_in') cashIn += amount;
    if (move.kind === 'cash_out') cashOut += amount;
    if (move.kind === 'expense') expenses += amount;
  }
  const cashExpenses = moves.filter((move) => move.kind === 'expense' && (move.payment_method ?? 'cash') === 'cash').reduce((sum, move) => sum + (Number(move.amount) || 0), 0);
  return { sales_by_method: sales, cash_in: cashIn, cash_out: cashOut, expenses, drawer: (sales.cash ?? 0) + cashIn - cashOut - cashExpenses };
}

const lineInput = z.object({
  catalog_product_id: uuid.nullable().default(null),
  name: z.string().trim().min(1).max(120),
  unit: z.string().trim().min(1).max(20),
  grade: z.string().trim().max(60).nullable().default(null),
  qty: z.number().positive().max(100000),
  unit_price: z.number().int().min(0).max(10_000_000),
  line_total: z.number().int().min(MIN_LINE_TZS, `Each line must be at least ${MIN_LINE_TZS} TZS.`).max(100_000_000),
});
const quoteInput = z.object({
  hub_id: uuid,
  customer_language: z.string().trim().max(20).nullable().default(null),
  customer: z.object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(7).max(20).regex(/^[+0-9 ()-]+$/, 'Use digits for the phone number.'),
    email: z.string().trim().email().max(160).nullable().default(null),
    area: z.string().trim().min(2).max(120),
    address: z.string().trim().max(300).nullable().default(null),
  }),
  delivery: z.object({ date: day, window: windowSchema }),
  delivery_fee: z.number().int().min(0).max(500_000).nullable().default(null),
  source: z.enum(['text', 'image', 'manual']).default('manual'),
  source_text: z.string().max(8000).nullable().default(null),
  ai_extraction: z.unknown().optional(),
  notes: z.string().trim().max(1000).nullable().default(null),
  accept: z.boolean().default(false),
  lines: z.array(lineInput).min(1).max(80),
});

export function createEofficeRouter({ db, requireTeam, services, member, notifyOrder }: {
  db: SupabaseClient; requireTeam: Handler; services: Services; member: (req: Request) => EofficeMember | undefined;
  /** Tells the customer about a status change on a platform order (same message as the admin panel sends). */
  notifyOrder?: (orderId: string, status: string) => Promise<void>;
}) {
  const router = Router();
  let catalogCache: { at: number; rows: CatalogEntry[] } | null = null;

  async function loadCatalog() {
    if (catalogCache && Date.now() - catalogCache.at < 5 * 60_000) return catalogCache.rows;
    const { data, error } = await db.from('catalog_products')
      .select('id, name, category, unit, retail_price, min_order_qty, grade, variety')
      .eq('price_approved', true)
      .is('retired_into_package', null)
      .order('name')
      .limit(2000);
    if (error) throw new Error(error.message);
    const rows = (data ?? []).map((row) => ({ ...row, retail_price: Number(row.retail_price) || 0, min_order_qty: Number(row.min_order_qty) || 0 })) as CatalogEntry[];
    catalogCache = { at: Date.now(), rows };
    return rows;
  }

  async function loadHubs(m: EofficeMember) {
    const { data, error } = await db.from('regional_hubs').select(HUB_COLUMNS).order('name');
    if (error) throw new Error(error.message);
    const hubs = (data ?? []).map((hub) => ({
      ...hub, morning_cutoff: String(hub.morning_cutoff).slice(0, 5), margin_floor_pct: Number(hub.margin_floor_pct),
      latitude: hub.latitude === null ? null : Number(hub.latitude), longitude: hub.longitude === null ? null : Number(hub.longitude),
    })) as Hub[];
    return hubsInScope(m, hubs);
  }

  async function audit(m: EofficeMember, action: string, entity: string, entityId: string, hubId: string | null, detail: Record<string, unknown> = {}) {
    const { error } = await db.from('audit_trails').insert({
      actor_id: m.user_id, actor_name: m.full_name || 'Team member', action, entity, entity_id: entityId, hub_id: hubId, detail,
    });
    if (error) console.error('Could not write the eOffice audit trail:', error.message);
  }

  const has = (m: EofficeMember, perm: EofficePerm) => m.permissions.includes(perm);

  /** Runs a handler with the member, their hubs and a permission check. */
  function route(perm: EofficePerm | null, handler: (ctx: { req: Request; res: Response; m: EofficeMember; hubs: Hub[] }) => Promise<unknown>) {
    return [requireTeam, async (req: Request, res: Response) => {
      const m = member(req);
      if (!m || !EOFFICE_PERMS.some((p) => m.permissions.includes(p))) return res.status(403).json({ error: 'Your role does not include the eOffice.' });
      if (perm && !has(m, perm)) return res.status(403).json({ error: 'Your role is not allowed to do this in the eOffice.' });
      try {
        const hubs = await loadHubs(m);
        return await handler({ req, res, m, hubs });
      } catch (error) {
        if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues[0]?.message ?? 'Check the details and try again.', issues: error.issues });
        if (error instanceof IntakeError) return res.status(422).json({ error: error.message });
        if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
        console.error('eOffice request failed:', error instanceof Error ? error.message : error);
        return res.status(503).json({ error: 'The eOffice could not finish this. Try again.' });
      }
    }] as Handler[];
  }

  function hubFrom(hubs: Hub[], id: unknown) {
    const hub = hubs.find((candidate) => candidate.id === id);
    if (!hub) throw new HttpError(403, 'That mall is outside your work areas.');
    return hub;
  }

  async function quoteInScope(hubs: Hub[], id: string) {
    const { data, error } = await db.from('eoffice_quotes').select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new HttpError(404, 'Quotation not found.');
    return { quote: data, hub: hubFrom(hubs, data.hub_id) };
  }

  async function batchInScope(hubs: Hub[], id: string) {
    const { data, error } = await db.from('procurement_batches').select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new HttpError(404, 'Market run not found.');
    return { batch: data, hub: hubFrom(hubs, data.hub_id) };
  }

  // ---------- Who am I ----------
  router.get('/eoffice/me', ...route(null, async ({ res, m, hubs }) => {
    const malls = hubs.filter((hub) => hub.active);
    const { data: settings } = await db.from('eoffice_member_settings').select('primary_mall_id, idle_minutes').eq('user_id', m.user_id).maybeSingle();
    const saved = malls.find((mall) => mall.id === settings?.primary_mall_id);
    return res.json({
      name: m.full_name, role: m.role_label, email: m.email ?? null, department: m.department ?? null, job_title: m.job_title ?? null, job_description: m.job_description ?? null,
      perms: EOFFICE_PERMS.filter((perm) => has(m, perm)),
      // `hubs` kept for phones that cached the older shape.
      malls, hubs: malls,
      all_malls: has(m, 'eoffice.manage') ? hubs : malls,
      primary_mall_id: saved?.id ?? defaultMall(m, malls)?.id ?? null,
      primary_source: saved ? 'saved' : 'assigned',
      idle_minutes: settings?.idle_minutes ?? 30,
      scope: {
        mode: m.operation_scope_mode,
        areas: m.operation_scopes.map((scope) => [scope.district_name, scope.region_name, scope.country_code].filter(Boolean).join(', ')),
      },
      today: tanzaniaDay(),
      intake_ready: services.intakeReady,
    });
  }));

  // ---------- Work notes and the daily report ----------
  const noteInput = z.object({
    hub_id: uuid.nullable().default(null),
    day: day.optional(),
    kind: z.enum(['done', 'progress', 'issue', 'plan', 'note']),
    area: z.string().trim().max(40).nullable().default(null),
    body: z.string().trim().min(2, 'Write a little more.').max(2000),
    offline_id: z.string().trim().min(6).max(80).optional(),
  });
  const NOTE_COLUMNS = 'id, user_id, author_name, hub_id, day, kind, area, body, offline_id, created_at';

  router.get('/eoffice/notes', ...route(null, async ({ req, res, m, hubs }) => {
    const wanted = day.safeParse(req.query.day);
    const date = wanted.success ? wanted.data : tanzaniaDay();
    const team = req.query.scope === 'team';
    if (team && !has(m, 'eoffice.manage')) throw new HttpError(403, 'Only managers can read the team notes.');
    let query = db.from('eoffice_work_notes').select(NOTE_COLUMNS).eq('day', date).order('created_at').limit(500);
    if (team) query = query.eq('hub_id', hubFrom(hubs, req.query.hub_id).id);
    else query = query.eq('user_id', m.user_id);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return res.json({ day: date, notes: data ?? [] });
  }));

  router.post('/eoffice/notes', ...route(null, async ({ req, res, m, hubs }) => {
    const input = noteInput.parse(req.body);
    if (input.hub_id) hubFrom(hubs, input.hub_id);
    const date = input.day ?? tanzaniaDay();
    if (date > tanzaniaDay()) throw new HttpError(400, 'Notes cannot be written for a future day.');
    const { data, error } = await db.from('eoffice_work_notes').insert({
      user_id: m.user_id, author_name: m.full_name || 'Team member', hub_id: input.hub_id, day: date,
      kind: input.kind, area: input.area, body: input.body, offline_id: input.offline_id ?? null,
    }).select(NOTE_COLUMNS).single();
    if (error?.code === '23505') return res.json({ note: null, repeated: true });
    if (error || !data) throw new Error(error?.message ?? 'Not saved.');
    return res.status(201).json({ note: data });
  }));

  router.delete('/eoffice/notes/:id', ...route(null, async ({ req, res, m }) => {
    const id = uuid.parse(req.params.id);
    const { data, error } = await db.from('eoffice_work_notes').delete().eq('id', id).eq('user_id', m.user_id).select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new HttpError(404, 'That note was not found among yours.');
    return res.json({ removed: true });
  }));

  /**
   * Everything a report needs for one person at one mall over a day, week, month or any range
   * up to 92 days (?day= for one day, or ?from=&to= inclusive). `by_day` feeds weekly and monthly tables.
   */
  router.get('/eoffice/daybook', ...route(null, async ({ req, res, m, hubs }) => {
    const hub = hubFrom(hubs, req.query.hub_id);
    const today = tanzaniaDay();
    const single = day.safeParse(req.query.day);
    const fromDay = single.success ? single.data : (day.safeParse(req.query.from).data ?? today);
    const toDay = single.success ? single.data : (day.safeParse(req.query.to).data ?? fromDay);
    if (toDay < fromDay) throw new HttpError(400, 'The end date is before the start date.');
    const span = Math.round((Date.parse(toDay) - Date.parse(fromDay)) / 86_400_000) + 1;
    if (span > 92) throw new HttpError(400, 'Choose up to three months at a time.');
    const from = `${fromDay}T00:00:00+03:00`;
    const to = new Date(Date.parse(`${toDay}T00:00:00+03:00`) + 86_400_000).toISOString();
    const [quotes, due, actions, notes, activities] = await Promise.all([
      db.from('eoffice_quotes').select('status, source, subtotal, delivery_fee, discount, created_at').eq('hub_id', hub.id).gte('created_at', from).lt('created_at', to).limit(20000),
      db.from('eoffice_quotes').select('status, delivery_date').eq('hub_id', hub.id).gte('delivery_date', fromDay).lte('delivery_date', toDay).neq('status', 'cancelled').limit(20000),
      db.from('audit_trails').select('at, action, entity, detail').eq('actor_id', m.user_id).gte('at', from).lt('at', to).order('at').limit(span > 1 ? 3000 : 300),
      db.from('eoffice_work_notes').select(NOTE_COLUMNS).eq('user_id', m.user_id).gte('day', fromDay).lte('day', toDay).order('day').order('created_at').limit(2000),
      db.from('eoffice_activities').select('kind, amount, created_at').eq('hub_id', hub.id).gte('created_at', from).lt('created_at', to).limit(20000),
    ]);
    for (const result of [quotes, due, actions, notes]) if (result.error) throw new Error(result.error.message);
    const localDay = (iso: string) => new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(0, 10);
    type QuoteRow = { status: string; source: string; subtotal: number; delivery_fee: number; discount: number | null; created_at: string };
    const measure = (rows: QuoteRow[], dueRows: { status: string }[], money: { kind: string; amount: number | null }[]) => {
      const live = rows.filter((row) => row.status !== 'cancelled');
      const value = (list: QuoteRow[]) => list.reduce((sum, row) => sum + Number(row.subtotal) + Number(row.delivery_fee) - Number(row.discount ?? 0), 0);
      const sum = (kind: string) => money.filter((row) => row.kind === kind).reduce((total, row) => total + Number(row.amount ?? 0), 0);
      return {
        orders_new: live.length, orders_value: value(live), orders_cancelled: rows.length - live.length,
        platform_orders: live.filter((row) => row.source === 'platform').length, store_sales: value(live.filter((row) => row.source === 'pos')),
        due: dueRows.length, delivered: dueRows.filter((row) => row.status === 'delivered').length,
        cash_in: sum('cash_in'), cash_out: sum('cash_out'), expenses: sum('expense'),
      };
    };
    const quoteRows = (quotes.data ?? []) as QuoteRow[];
    const dueRows = due.data ?? [];
    const moneyRows = activities.data ?? [];
    const days = Array.from({ length: span }, (_, index) => new Date(Date.parse(fromDay) + index * 86_400_000).toISOString().slice(0, 10));
    return res.json({
      day: fromDay, from: fromDay, to: toDay,
      person: { name: m.full_name, role: m.role_label, department: m.department ?? null, job_title: m.job_title ?? null, job_description: m.job_description ?? null },
      mall: { id: hub.id, name: hub.name },
      metrics: measure(quoteRows, dueRows, moneyRows),
      by_day: span > 1 ? days.map((date) => ({
        day: date,
        metrics: measure(quoteRows.filter((row) => localDay(row.created_at) === date), dueRows.filter((row) => row.delivery_date === date), moneyRows.filter((row) => localDay(row.created_at) === date)),
      })) : [],
      actions: actions.data ?? [],
      notes: notes.data ?? [],
    });
  }));

  // ---------- Personal settings ----------
  const settingsInput = z.object({
    primary_mall_id: uuid.optional(),
    idle_minutes: z.number().int().min(5).max(480).optional(),
  }).refine((value) => Object.keys(value).length > 0, { message: 'Nothing to change.' });

  router.put('/eoffice/settings', ...route(null, async ({ req, res, m, hubs }) => {
    const input = settingsInput.parse(req.body);
    if (input.primary_mall_id) hubFrom(hubs.filter((hub) => hub.active), input.primary_mall_id);
    const { data, error } = await db.from('eoffice_member_settings')
      .upsert({ user_id: m.user_id, ...input, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
      .select('primary_mall_id, idle_minutes').single();
    if (error) throw new Error(error.message);
    if (input.primary_mall_id) await audit(m, 'settings.primary_mall', 'member', m.user_id, input.primary_mall_id, {});
    return res.json({ settings: data });
  }));

  // ---------- Today at a glance ----------
  router.get('/eoffice/overview', ...route(null, async ({ req, res, m, hubs }) => {
    const hub = hubFrom(hubs, req.query.hub_id);
    const today = tanzaniaDay();
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const [quotes, batches, activity] = await Promise.all([
      db.from('eoffice_quotes').select('id, code, status, source, customer_name, subtotal, delivery_fee, discount, delivery_date, delivery_window, created_at')
        .eq('hub_id', hub.id).gte('created_at', since).order('created_at', { ascending: false }).limit(1000),
      db.from('procurement_batches').select('id, batch_date, run, status, created_at').eq('hub_id', hub.id).gte('batch_date', today).order('batch_date').limit(20),
      has(m, 'eoffice.ledger') || has(m, 'eoffice.manage')
        ? db.from('audit_trails').select('id, at, actor_name, action, entity, detail').eq('hub_id', hub.id).order('id', { ascending: false }).limit(12)
        : db.from('audit_trails').select('id, at, actor_name, action, entity, detail').eq('hub_id', hub.id).eq('actor_id', m.user_id).order('id', { ascending: false }).limit(12),
    ]);
    if (quotes.error) throw new Error(quotes.error.message);
    const rows = quotes.data ?? [];
    const total = (row: { subtotal: number; delivery_fee: number; discount?: number | null }) => Number(row.subtotal) + Number(row.delivery_fee) - Number(row.discount ?? 0);
    const count = (statuses: string[]) => rows.filter((row) => statuses.includes(row.status)).length;
    const createdToday = rows.filter((row) => row.created_at >= `${today}T00:00:00+03:00`);
    const dueToday = rows.filter((row) => row.delivery_date === today && row.status !== 'cancelled');
    // Last 7 days of order value, oldest first, for the small chart.
    const days = Array.from({ length: 7 }, (_, index) => new Date(Date.parse(`${today}T00:00:00Z`) - (6 - index) * 86_400_000).toISOString().slice(0, 10));
    const trend = days.map((date) => ({
      date,
      value: rows.filter((row) => row.status !== 'cancelled' && new Date(new Date(row.created_at).getTime() + 3 * 3_600_000).toISOString().slice(0, 10) === date).reduce((sum, row) => sum + total(row), 0),
    }));
    return res.json({
      today,
      kpis: {
        new_today: createdToday.length,
        value_today: createdToday.filter((row) => row.status !== 'cancelled').reduce((sum, row) => sum + total(row), 0),
        awaiting_customer: count(['quoted']),
        ready_for_market: count(['accepted']),
        store_today: createdToday.filter((row) => row.source === 'pos' && row.status !== 'cancelled').reduce((sum, row) => sum + total(row), 0),
        platform_open: rows.filter((row) => row.source === 'platform' && !['delivered', 'cancelled'].includes(row.status)).length,
        at_market: count(['procuring', 'procured']),
        to_deliver: count(['packed', 'dispatched']),
        due_today: dueToday.length,
        delivered_today: dueToday.filter((row) => row.status === 'delivered').length,
        conversion_30d: rows.length ? Math.round((rows.filter((row) => !['quoted', 'cancelled'].includes(row.status)).length / rows.length) * 100) : null,
      },
      trend,
      runs: batches.data ?? [],
      due: dueToday.slice(0, 8),
      activity: activity.data ?? [],
    });
  }));

  // ---------- New-order alerts: phones and computers ask every half minute ----------
  router.get('/eoffice/alerts', ...route(null, async ({ req, res, hubs }) => {
    const query = z.object({ hub_id: uuid, since: z.string().datetime({ offset: true }).optional() }).parse(req.query);
    const hub = hubFrom(hubs, query.hub_id);
    const floor = new Date(Date.now() - 6 * 3_600_000).toISOString();
    const since = query.since && query.since > floor ? query.since : floor;
    const { data, error } = await db.from('eoffice_quotes')
      .select('id, code, source, status, customer_name, customer_phone, subtotal, delivery_fee, discount, created_at, created_by_name')
      .eq('hub_id', hub.id).gt('created_at', since).in('source', ['platform', 'text', 'image', 'manual'])
      .order('created_at', { ascending: true }).limit(30);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    const phones = [...new Set(rows.map((row) => row.customer_phone).filter(Boolean))];
    const seen = new Set<string>();
    if (phones.length) {
      const { data: earlier, error: earlierError } = await db.from('eoffice_quotes').select('customer_phone, created_at').in('customer_phone', phones).limit(2000);
      if (earlierError) throw new Error(earlierError.message);
      for (const row of rows) {
        if ((earlier ?? []).some((other) => other.customer_phone === row.customer_phone && other.created_at < row.created_at)) seen.add(row.id);
      }
    }
    return res.json({
      now: new Date().toISOString(),
      orders: rows.map((row) => ({
        id: row.id, code: row.code, online: row.source === 'platform', customer_name: row.customer_name,
        total: Number(row.subtotal) + Number(row.delivery_fee) - Number(row.discount ?? 0), created_at: row.created_at, by: row.created_by_name,
        first_time: !seen.has(row.id),
      })),
    });
  }));

  // ---------- Weekly summary: seven days of orders from every channel, against the week before ----------
  router.get('/eoffice/week', ...route(null, async ({ req, res, m, hubs }) => {
    const query = z.object({ hub_id: uuid, end: day.optional() }).parse(req.query);
    const hub = hubFrom(hubs, query.hub_id);
    const today = tanzaniaDay();
    const end = query.end && query.end < today ? query.end : today;
    const start = addDays(end, -6);
    const from = `${addDays(start, -7)}T00:00:00+03:00`;
    const until = `${end}T23:59:59.999+03:00`;
    const { data: rows, error } = await db.from('eoffice_quotes')
      .select('id, status, source, payment_method, subtotal, delivery_fee, discount, customer_name, customer_phone, created_at')
      .eq('hub_id', hub.id).gte('created_at', from).lte('created_at', until).limit(5000);
    if (error) throw new Error(error.message);
    const boundary = `${start}T00:00:00+03:00`;
    const all = (rows ?? []) as WeekQuote[];
    const current = all.filter((quote) => new Date(quote.created_at).getTime() >= new Date(boundary).getTime());
    const previous = all.filter((quote) => new Date(quote.created_at).getTime() < new Date(boundary).getTime());
    const lines: WeekLine[] = [];
    const ids = current.filter((quote) => !['cancelled', 'quoted'].includes(quote.status)).map((quote) => quote.id);
    for (let index = 0; index < ids.length; index += 300) {
      const { data, error: linesError } = await db.from('eoffice_quote_lines').select('quote_id, name, unit, qty, line_total').in('quote_id', ids.slice(index, index + 300)).limit(5000);
      if (linesError) throw new Error(linesError.message);
      lines.push(...((data ?? []) as WeekLine[]));
    }
    let batches: { market_cost: number; bought_sales: number }[] | undefined;
    if (has(m, 'eoffice.ledger')) {
      const { data, error: batchError } = await db.from('procurement_batches').select('procurement_batch_items(selling_value, total_qty, actual_buy_price)')
        .eq('hub_id', hub.id).gte('batch_date', start).lte('batch_date', end).neq('status', 'cancelled').limit(200);
      if (batchError) throw new Error(batchError.message);
      batches = (data ?? []).map((batch) => {
        const priced = ((batch.procurement_batch_items ?? []) as { selling_value: number; total_qty: number; actual_buy_price: number | null }[]).filter((item) => item.actual_buy_price !== null);
        return {
          bought_sales: priced.reduce((sum, item) => sum + item.selling_value, 0),
          market_cost: priced.reduce((sum, item) => sum + Math.floor(item.actual_buy_price! * Number(item.total_qty) + 0.5), 0),
        };
      });
    }
    return res.json({ hub: { id: hub.id, name: hub.name }, today, ...weekSummary({ end, quotes: current, previous, lines, batches }) });
  }));

  router.get('/eoffice/catalog', ...route(null, async ({ res }) => {
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.json({ items: await loadCatalog() });
  }));

  // ---------- AI Smart Intake ----------
  const intakeInput = z.object({
    hub_id: uuid,
    text: z.string().max(8000).optional(),
    image: z.object({ media_type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']), data: z.string().min(100).max(7_000_000) }).optional(),
  }).refine((value) => Boolean(value.text?.trim() || value.image), { message: 'Paste the order or add a photo.' });

  router.post('/eoffice/intake', ...route('eoffice.intake', async ({ req, res, m, hubs }) => {
    const input = intakeInput.parse(req.body);
    const hub = hubFrom(hubs, input.hub_id);
    const started = Date.now();
    const [{ extraction, engine }, catalog] = await Promise.all([
      services.extract({ text: input.text, image: input.image, today: tanzaniaDay() }),
      loadCatalog(),
    ]);
    const draft = buildDraft(extraction, catalog);
    await audit(m, 'intake.read', 'intake', `${Date.now()}`, hub.id, {
      source: input.image ? 'image' : 'text', engine, lines: draft.lines.length, missing: draft.missing.length, ms: Date.now() - started,
    });
    return res.json({ draft, extraction, engine, delivery_fee: hub.default_delivery_fee });
  }));

  // ---------- Quotations ----------
  router.post('/eoffice/quotes', ...route('eoffice.intake', async ({ req, res, m, hubs }) => {
    const input = quoteInput.parse(req.body);
    const hub = hubFrom(hubs, input.hub_id);
    if (input.delivery.date < tanzaniaDay()) throw new HttpError(400, 'The delivery day has already passed.');
    const catalog = await loadCatalog();
    const byId = new Map(catalog.map((entry) => [entry.id, entry]));
    const lines = input.lines.map((line, position) => {
      const entry = line.catalog_product_id ? byId.get(line.catalog_product_id) : undefined;
      if (line.catalog_product_id && !entry) throw new HttpError(400, `${line.name} is no longer in the catalog. Add it as an off-catalog item.`);
      return {
        position, catalog_product_id: entry?.id ?? null, name: line.name, unit: line.unit, grade: line.grade,
        category: entry?.category ?? 'Other', qty: line.qty, unit_price: line.unit_price, line_total: line.line_total,
        micro: Boolean(entry && line.qty < entry.min_order_qty) || line.line_total < 1000,
        off_catalog: !entry,
      };
    });
    const subtotal = lines.reduce((sum, line) => sum + line.line_total, 0);
    const { data: quote, error } = await db.from('eoffice_quotes').insert({
      hub_id: hub.id, status: input.accept ? 'accepted' : 'quoted',
      customer_name: input.customer.name, customer_phone: input.customer.phone, customer_email: input.customer.email,
      delivery_area: input.customer.area, delivery_address: input.customer.address,
      delivery_window: input.delivery.window, delivery_date: input.delivery.date,
      delivery_fee: input.delivery_fee ?? hub.default_delivery_fee, subtotal,
      source: input.source, source_text: input.source_text, ai_extraction: input.ai_extraction ?? null, notes: input.notes,
      created_by: m.user_id, created_by_name: m.full_name || 'Team member', accepted_by: input.accept ? m.user_id : null,
      customer_language: languageCode(input.customer_language),
    }).select('*').single();
    if (error || !quote) throw new Error(error?.message ?? 'Quote was not saved.');
    const { error: linesError } = await db.from('eoffice_quote_lines').insert(lines.map((line) => ({ ...line, quote_id: quote.id })));
    if (linesError) {
      // Keep the record, but take it out of every queue.
      await db.from('eoffice_quotes').update({ status: 'cancelled', notes: 'Lines could not be saved.' }).eq('id', quote.id);
      throw new Error(linesError.message);
    }
    await audit(m, input.accept ? 'quote.create_accepted' : 'quote.create', 'quote', quote.id, hub.id, {
      code: quote.code, lines: lines.length, subtotal, delivery_fee: quote.delivery_fee, micro: lines.filter((line) => line.micro).length,
      off_catalog: lines.filter((line) => line.off_catalog).length, source: input.source,
    });
    return res.status(201).json({ quote: { ...quote, lines } });
  }));

  router.get('/eoffice/quotes', ...route(null, async ({ req, res, hubs }) => {
    const hub = hubFrom(hubs, req.query.hub_id);
    let query = db.from('eoffice_quotes')
      .select('id, code, status, customer_name, customer_phone, delivery_area, delivery_window, delivery_date, subtotal, delivery_fee, discount, source, order_id, created_at, created_by_name, eoffice_quote_lines(count)')
      .eq('hub_id', hub.id)
      .order('created_at', { ascending: false })
      .limit(200);
    if (typeof req.query.status === 'string' && req.query.status) query = query.in('status', req.query.status.split(','));
    if (req.query.origin === 'platform') query = query.eq('source', 'platform');
    if (req.query.origin === 'office') query = query.neq('source', 'platform');
    if (typeof req.query.date === 'string' && day.safeParse(req.query.date).success) query = query.eq('delivery_date', req.query.date);
    if (typeof req.query.from === 'string' && day.safeParse(req.query.from).success) query = query.gte('delivery_date', req.query.from);
    if (typeof req.query.to === 'string' && day.safeParse(req.query.to).success) query = query.lte('delivery_date', req.query.to);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().replace(/[%,()*\\]/g, ' ').slice(0, 60) : '';
    if (q) query = query.or(`code.ilike.%${q}%,customer_name.ilike.%${q}%,customer_phone.ilike.%${q}%,delivery_area.ilike.%${q}%`);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return res.json({ quotes: data ?? [] });
  }));

  router.get('/eoffice/quotes/:id', ...route(null, async ({ req, res, hubs }) => {
    const { quote } = await quoteInScope(hubs, uuid.parse(req.params.id));
    const { data: lines, error } = await db.from('eoffice_quote_lines').select('*').eq('quote_id', quote.id).order('position');
    if (error) throw new Error(error.message);
    return res.json({ quote: { ...quote, lines: lines ?? [], ...(await whereTo(quote)) } });
  }));

  /** Where to deliver: a platform order's pin and note come from the order; office quotations keep their own. */
  async function whereTo(quote: Record<string, unknown>) {
    if (quote.source === 'platform' && typeof quote.order_id === 'string') {
      const { data, error } = await db.from('orders').select('dest_lat, dest_lng, special_instructions').eq('id', quote.order_id).maybeSingle();
      if (error) throw new Error(error.message);
      return { destination: validPin(data?.dest_lat, data?.dest_lng), directions: (data?.special_instructions as string | null) || null };
    }
    return { destination: validPin(quote.dest_lat, quote.dest_lng), directions: (quote.directions as string | null) || null };
  }

  // Set where an office quotation is delivered: a pasted map link or coordinates, the phone's own position, and landmarks.
  router.put('/eoffice/quotes/:id/location', ...route(null, async ({ req, res, m, hubs }) => {
    if (!has(m, 'eoffice.intake') && !has(m, 'eoffice.dispatch')) throw new HttpError(403, 'Your role is not allowed to do this in the eOffice.');
    const body = z.object({
      pin: z.string().trim().max(2000).optional(),
      lat: z.number().optional(),
      lng: z.number().optional(),
      directions: z.string().trim().max(400).optional(),
      clear: z.boolean().optional(),
    }).parse(req.body ?? {});
    const { quote, hub } = await quoteInScope(hubs, uuid.parse(req.params.id));
    if (quote.source === 'platform') throw new HttpError(409, 'This is a platform order. Its location comes from the customer’s map pin.');
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.clear) { patch.dest_lat = null; patch.dest_lng = null; }
    else if (body.pin || body.lat !== undefined || body.lng !== undefined) {
      const pin = body.pin ? parsePin(body.pin) : validPin(body.lat, body.lng);
      if (!pin) throw new HttpError(422, 'Paste coordinates like -6.1630, 35.7516 or a full Google Maps link.');
      patch.dest_lat = pin.lat; patch.dest_lng = pin.lng;
    }
    if (body.directions !== undefined) patch.directions = body.directions || null;
    const { data, error } = await db.from('eoffice_quotes').update(patch).eq('id', quote.id).select('id, dest_lat, dest_lng, directions').single();
    if (error) throw new Error(error.message);
    await audit(m, 'quote.location', 'quote', quote.id, hub.id, { code: quote.code, pinned: data.dest_lat != null });
    return res.json({ destination: validPin(data.dest_lat, data.dest_lng), directions: data.directions ?? null });
  }));

  // Remove one or more items from a quotation or a website/app order. Everything removed stays on record.
  router.post('/eoffice/quotes/:id/lines/remove', ...route(null, async ({ req, res, m, hubs }) => {
    if (!has(m, 'eoffice.intake') && !has(m, 'eoffice.manage')) throw new HttpError(403, 'Your role is not allowed to do this in the eOffice.');
    const body = z.object({ line_ids: z.array(uuid).min(1).max(80), reason: z.string().trim().max(200).optional() }).parse(req.body);
    const { quote, hub } = await quoteInScope(hubs, uuid.parse(req.params.id));
    if (quote.source === 'pos') throw new HttpError(409, 'A store sale is final. Record a refund as cash out instead.');
    const { data: lines, error } = await db.from('eoffice_quote_lines').select('id, name, qty, unit, line_total, batch_item_id, order_item_id').eq('quote_id', quote.id);
    if (error) throw new Error(error.message);
    const chosen = (lines ?? []).filter((line) => body.line_ids.includes(line.id));
    if (chosen.length !== body.line_ids.length) throw new HttpError(400, 'One of these items is no longer on the order. Refresh.');
    if (chosen.length >= (lines ?? []).length) throw new HttpError(409, 'An order needs at least one item. Cancel it instead.');
    if (chosen.some((line) => line.batch_item_id)) throw new HttpError(409, 'One of these items is already on a market run.');
    const removed = chosen.map((line) => ({ name: line.name, qty: Number(line.qty), unit: line.unit, line_total: Number(line.line_total) }));

    if (quote.source === 'platform') {
      const itemIds = chosen.map((line) => line.order_item_id).filter((id): id is string => typeof id === 'string');
      if (itemIds.length !== chosen.length || typeof quote.order_id !== 'string') throw new HttpError(409, 'These items are not linked to the online order. Change them in the admin panel.');
      const { data: result, error: rpcError } = await db.rpc('remove_order_items', {
        p_order: quote.order_id, p_items: itemIds, p_actor: m.user_id, p_actor_name: m.full_name || 'Team member', p_reason: body.reason ?? null, p_channel: 'eoffice',
      });
      if (rpcError) throw removalError(rpcError.message);
      await audit(m, 'quote.items_removed', 'quote', quote.id, hub.id, { code: quote.code, order: quote.order_id.slice(0, 8).toUpperCase(), items: removed, reason: body.reason ?? null, channel: 'office' });
      return res.json({ ok: true, subtotal: (result as { subtotal: number }).subtotal });
    }

    if (!['quoted', 'accepted'].includes(quote.status)) throw new HttpError(409, `A ${quote.status} order cannot change its items.`);
    const { error: deleteError } = await db.from('eoffice_quote_lines').delete().in('id', chosen.map((line) => line.id)).eq('quote_id', quote.id).is('batch_item_id', null);
    if (deleteError) throw new Error(deleteError.message);
    const subtotal = (lines ?? []).filter((line) => !body.line_ids.includes(line.id)).reduce((sum, line) => sum + Number(line.line_total), 0);
    const { error: totalError } = await db.from('eoffice_quotes').update({ subtotal, updated_at: new Date().toISOString() }).eq('id', quote.id);
    if (totalError) throw new Error(totalError.message);
    await audit(m, 'quote.items_removed', 'quote', quote.id, hub.id, { code: quote.code, items: removed, reason: body.reason ?? null });
    return res.json({ ok: true, subtotal });
  }));

  // The quotation as a plain text message (SMS, WhatsApp, copy), in the customer's language.
  router.post('/eoffice/quotes/:id/message', ...route(null, async ({ req, res, m, hubs }) => {
    const { language } = z.object({ language: z.string().trim().max(20).optional() }).parse(req.body ?? {});
    const { quote, hub } = await quoteInScope(hubs, uuid.parse(req.params.id));
    const { data: lines, error } = await db.from('eoffice_quote_lines').select('name, qty, unit, line_total').eq('quote_id', quote.id).order('position');
    if (error) throw new Error(error.message);
    const english = englishMessage({ ...quote, lines: (lines ?? []).map((line) => ({ ...line, qty: Number(line.qty), line_total: Number(line.line_total) })) }, hub.name);
    const wanted = languageCode(language) ?? languageCode(quote.customer_language) ?? 'en';
    const result = await services.translate(english, wanted);
    await audit(m, 'quote.message', 'quote', quote.id, hub.id, { code: quote.code, language: result.language });
    return res.json({ ...result, requested: wanted, phone: quote.customer_phone });
  }));

  router.post('/eoffice/quotes/:id/status', ...route(null, async ({ req, res, m, hubs }) => {
    const { status } = z.object({ status: z.enum(['accepted', 'cancelled', 'packed', 'dispatched', 'delivered']) }).parse(req.body);
    const { quote, hub } = await quoteInScope(hubs, uuid.parse(req.params.id));
    const perm = allowedTransition(quote.status, status, quote.source);
    if (!perm) throw new HttpError(409, `A ${quote.status} quotation cannot be marked ${status}.`);
    if (!has(m, perm)) throw new HttpError(403, 'Your role is not allowed to do this in the eOffice.');
    let order: { id: string; status: string; payment_method: string } | null = null;
    if (quote.source === 'platform' && typeof quote.order_id === 'string') {
      const { data: found, error: orderError } = await db.from('orders').select('id, status, payment_method').eq('id', quote.order_id).maybeSingle();
      if (orderError) throw new Error(orderError.message);
      order = found;
      if (status === 'cancelled' && order && order.payment_method !== 'cash_on_delivery') {
        throw new HttpError(409, 'This order was paid online. Cancel it in the admin panel so the refund is handled.');
      }
    }
    const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
    if (status === 'accepted') patch.accepted_by = m.user_id;
    if (status === 'packed') {
      const { error: packError } = await db.from('eoffice_quote_lines').update({ packed: true }).eq('quote_id', quote.id);
      if (packError) throw new Error(packError.message);
    }
    // Only move it if nobody else moved it first.
    const { data, error } = await db.from('eoffice_quotes').update(patch).eq('id', quote.id).eq('status', quote.status).select('id, status').maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new HttpError(409, 'Someone else just changed this quotation. Refresh and try again.');
    await audit(m, `quote.${status}`, 'quote', quote.id, hub.id, {
      code: quote.code, from: quote.status, ...(order ? { order: order.id.slice(0, 8).toUpperCase(), channel: status === 'cancelled' ? 'office' : 'road' } : {}),
    });
    if (order) await moveOrder(order, status, m);
    return res.json({ quote: data });
  }));

  /** Carries an eOffice status to the platform order (its farm orders), so the customer and the admin panel see it. */
  async function moveOrder(order: { id: string; status: string }, status: string, m: EofficeMember) {
    const target = ORDER_STATUS_FOR[status];
    if (!target || order.status === target) return;
    const { data: farms, error } = await db.from('supplier_orders').select('id, status').eq('order_id', order.id).neq('status', 'cancelled');
    if (error) throw new Error(error.message);
    const behind = (farms ?? []).filter((farm) => target === 'cancelled' || (ORDER_RANK[farm.status] ?? 0) < ORDER_RANK[target]);
    if (!behind.length) return;
    const { error: moveError } = await db.from('supplier_orders')
      .update({ status: target, updated_at: new Date().toISOString(), status_updated_by: m.user_id })
      .in('id', behind.map((farm) => farm.id));
    if (moveError) throw new Error(moveError.message);
    if (notifyOrder) void notifyOrder(order.id, target).catch((notifyError: unknown) => console.error('Could not tell the customer about the order status:', notifyError));
  }

  // ---------- Market runner list ----------
  async function pendingLines(hub: Hub, date: string, run: 'morning' | 'evening') {
    const { data, error } = await db.from('eoffice_quotes')
      .select('id, code, customer_name, created_at, eoffice_quote_lines(id, catalog_product_id, name, unit, grade, category, qty, line_total, batch_item_id)')
      .eq('hub_id', hub.id).eq('status', 'accepted').eq('delivery_date', date).eq('delivery_window', run)
      .limit(500);
    if (error) throw new Error(error.message);
    const lines: RunnerLine[] = [];
    for (const quote of data ?? []) {
      for (const line of (quote.eoffice_quote_lines ?? []) as Record<string, unknown>[]) {
        if (line.batch_item_id) continue;
        lines.push({
          line_id: String(line.id), quote_id: quote.id, quote_code: quote.code, customer_name: quote.customer_name, created_at: quote.created_at,
          catalog_product_id: (line.catalog_product_id as string | null) ?? null, name: String(line.name), unit: String(line.unit),
          grade: (line.grade as string | null) ?? null, category: String(line.category ?? 'Other'), qty: Number(line.qty), line_total: Number(line.line_total),
        });
      }
    }
    return lines;
  }

  async function baselinePrices(hubId: string, keys: string[]) {
    if (!keys.length) return new Map<string, number>();
    const { data, error } = await db.from('market_price_logs')
      .select('item_key, price, logged_at')
      .eq('hub_id', hubId).in('item_key', keys)
      .order('logged_at', { ascending: false })
      .limit(keys.length * 5);
    if (error) throw new Error(error.message);
    const prices = new Map<string, number>();
    for (const row of data ?? []) if (!prices.has(row.item_key)) prices.set(row.item_key, row.price);
    return prices;
  }

  const runnerQuery = z.object({ hub_id: uuid, date: day, run: windowSchema.default('morning') });

  router.get('/eoffice/runner', ...route('eoffice.procure', async ({ req, res, hubs }) => {
    const query = runnerQuery.parse(req.query);
    const hub = hubFrom(hubs, query.hub_id);
    const lines = await pendingLines(hub, query.date, query.run);
    const result = await services.consolidate({ date: query.date, run: query.run, cutoff: hub.morning_cutoff, zones: hub.market_zones, lines });
    const baselines = await baselinePrices(hub.id, result.items.map((item) => item.item_key));
    const { data: batch } = await db.from('procurement_batches').select('id, status').eq('hub_id', hub.id).eq('batch_date', query.date).eq('run', query.run).maybeSingle();
    return res.json({
      hub: { id: hub.id, name: hub.name, cutoff: hub.morning_cutoff },
      items: result.items.map((item) => ({ ...item, baseline_buy_price: baselines.get(item.item_key) ?? null })),
      late_quote_ids: result.late_quote_ids, engine: result.engine, batch: batch ?? null,
    });
  }));

  router.post('/eoffice/batches', ...route('eoffice.procure', async ({ req, res, m, hubs }) => {
    const input = runnerQuery.parse(req.body);
    const hub = hubFrom(hubs, input.hub_id);
    const lines = await pendingLines(hub, input.date, input.run);
    const result = await services.consolidate({ date: input.date, run: input.run, cutoff: hub.morning_cutoff, zones: hub.market_zones, lines });
    if (!result.items.length) throw new HttpError(400, 'There is nothing to buy for this run yet.');
    const { data: batch, error } = await db.from('procurement_batches')
      .insert({ hub_id: hub.id, batch_date: input.date, run: input.run, created_by: m.user_id })
      .select('*').single();
    if (error?.code === '23505') throw new HttpError(409, 'This market run has already started. Open it from the list.');
    if (error || !batch) throw new Error(error?.message ?? 'Market run was not saved.');
    const baselines = await baselinePrices(hub.id, result.items.map((item) => item.item_key));
    const { data: items, error: itemsError } = await db.from('procurement_batch_items').insert(result.items.map((item) => ({
      batch_id: batch.id, item_key: item.item_key, catalog_product_id: item.catalog_product_id, name: item.name, unit: item.unit,
      category: item.category, market_zone: item.market_zone, total_qty: item.total_qty, selling_value: item.selling_value,
      baseline_buy_price: baselines.get(item.item_key) ?? null,
    }))).select('id, item_key');
    if (itemsError || !items) {
      await db.from('procurement_batches').update({ status: 'cancelled' }).eq('id', batch.id);
      throw new Error(itemsError?.message ?? 'Market list was not saved.');
    }
    const idByKey = new Map(items.map((item) => [item.item_key, item.id]));
    const included = new Set<string>();
    for (const item of result.items) {
      const batchItemId = idByKey.get(item.item_key);
      const { error: linkError } = await db.from('eoffice_quote_lines').update({ batch_item_id: batchItemId }).in('id', item.line_ids);
      if (linkError) throw new Error(linkError.message);
    }
    for (const line of lines) if (!result.late_quote_ids.includes(line.quote_id)) included.add(line.quote_id);
    if (included.size) {
      const { error: statusError } = await db.from('eoffice_quotes').update({ status: 'procuring', updated_at: new Date().toISOString() })
        .in('id', [...included]).eq('status', 'accepted');
      if (statusError) throw new Error(statusError.message);
    }
    await audit(m, 'batch.start', 'batch', batch.id, hub.id, { date: input.date, run: input.run, items: items.length, quotes: included.size, engine: result.engine });
    return res.status(201).json({ batch });
  }));

  router.get('/eoffice/batches', ...route(null, async ({ req, res, m, hubs }) => {
    if (!has(m, 'eoffice.procure') && !has(m, 'eoffice.dispatch')) throw new HttpError(403, 'Your role is not allowed to do this in the eOffice.');
    const hub = hubFrom(hubs, req.query.hub_id);
    const { data, error } = await db.from('procurement_batches').select('*').eq('hub_id', hub.id).order('batch_date', { ascending: false }).limit(30);
    if (error) throw new Error(error.message);
    return res.json({ batches: data ?? [] });
  }));

  async function batchView(batchId: string, hub: Hub) {
    const { data: items, error } = await db.from('procurement_batch_items').select('*').eq('batch_id', batchId)
      .order('market_zone').order('category').order('name');
    if (error) throw new Error(error.message);
    const itemIds = (items ?? []).map((item) => item.id);
    const { data: lines, error: linesError } = itemIds.length
      ? await db.from('eoffice_quote_lines').select('quote_id').in('batch_item_id', itemIds).limit(2000)
      : { data: [], error: null };
    if (linesError) throw new Error(linesError.message);
    const quoteIds = [...new Set((lines ?? []).map((line) => line.quote_id))];
    let deliveryFees = 0;
    if (quoteIds.length) {
      const { data: quotes, error: quotesError } = await db.from('eoffice_quotes').select('delivery_fee').in('id', quoteIds);
      if (quotesError) throw new Error(quotesError.message);
      deliveryFees = (quotes ?? []).reduce((sum, quote) => sum + quote.delivery_fee, 0);
    }
    const rows = (items ?? []).map((item) => ({ ...item, total_qty: Number(item.total_qty) }));
    const matrix = await services.matrix({
      floor_pct: hub.margin_floor_pct, delivery_fees: deliveryFees,
      items: rows.map((item) => ({
        item_key: item.item_key, name: item.name, total_qty: item.total_qty, selling_value: item.selling_value,
        baseline_buy_price: item.baseline_buy_price, actual_buy_price: item.actual_buy_price, approved: Boolean(item.approved_by),
      })),
    });
    return { rows, matrix, quoteIds };
  }

  router.get('/eoffice/batches/:id', ...route('eoffice.procure', async ({ req, res, hubs }) => {
    const { batch, hub } = await batchInScope(hubs, uuid.parse(req.params.id));
    const { rows, matrix, quoteIds } = await batchView(batch.id, hub);
    const byKey = new Map(matrix.items.map((item) => [item.item_key, item]));
    return res.json({
      batch, floor_pct: hub.margin_floor_pct, quotes: quoteIds.length, engine: matrix.engine, totals: matrix.totals,
      items: rows.map((item) => ({ ...item, matrix: byKey.get(item.item_key) ?? null })),
    });
  }));

  const pricesInput = z.object({
    prices: z.array(z.object({ item_id: uuid, price: z.number().int().min(0).max(100_000_000), offline_id: z.string().max(80).optional() })).min(1).max(200),
  });

  router.post('/eoffice/batches/:id/prices', ...route('eoffice.procure', async ({ req, res, m, hubs }) => {
    const input = pricesInput.parse(req.body);
    const { batch, hub } = await batchInScope(hubs, uuid.parse(req.params.id));
    if (batch.status !== 'buying') throw new HttpError(409, 'This market run is closed.');
    const { data: items, error } = await db.from('procurement_batch_items').select('*').eq('batch_id', batch.id);
    if (error) throw new Error(error.message);
    const byId = new Map((items ?? []).map((item) => [item.id, item]));
    const changed: { item: string; price: number; was: number | null }[] = [];
    for (const entry of input.prices) {
      const item = byId.get(entry.item_id);
      if (!item) throw new HttpError(400, 'One of the items is not in this market run.');
      if (item.procured) continue;
      if (entry.offline_id) {
        const { data: seen } = await db.from('market_price_logs').select('id').eq('offline_id', entry.offline_id).maybeSingle();
        if (seen) continue;
      }
      const { error: logError } = await db.from('market_price_logs').insert({
        hub_id: hub.id, item_key: item.item_key, catalog_product_id: item.catalog_product_id, name: item.name, unit: item.unit,
        market_zone: item.market_zone, price: entry.price, batch_item_id: item.id, logged_by: m.user_id, offline_id: entry.offline_id ?? null,
      });
      if (logError && logError.code !== '23505') throw new Error(logError.message);
      if (item.actual_buy_price === entry.price) continue;
      // A new price clears an earlier approval: the supervisor approved the old number.
      const { error: updateError } = await db.from('procurement_batch_items')
        .update({ actual_buy_price: entry.price, approved_by: null, approved_at: null })
        .eq('id', item.id).eq('procured', false);
      if (updateError) throw new Error(updateError.message);
      changed.push({ item: item.name, price: entry.price, was: item.actual_buy_price });
    }
    const { rows, matrix } = await batchView(batch.id, hub);
    const flags = new Map(matrix.items.map((item) => [item.item_key, item.needs_approval]));
    for (const row of rows) {
      const needs = flags.get(row.item_key) ?? false;
      if (needs !== row.needs_approval) {
        const { error: flagError } = await db.from('procurement_batch_items').update({ needs_approval: needs }).eq('id', row.id);
        if (flagError) throw new Error(flagError.message);
      }
    }
    if (changed.length) await audit(m, 'price.set', 'batch', batch.id, hub.id, { changes: changed });
    return res.json({ ok: true, changed: changed.length, totals: matrix.totals, engine: matrix.engine });
  }));

  // One tap at the market: record the price paid and mark the item bought. A price under the margin floor
  // is kept, but the item waits for a supervisor before it counts as bought.
  router.post('/eoffice/batches/:id/items/:itemId/buy', ...route('eoffice.procure', async ({ req, res, m, hubs }) => {
    const { price, offline_id } = z.object({ price: z.number().int().min(0).max(100_000_000), offline_id: z.string().max(80).optional() }).parse(req.body);
    const { batch, hub } = await batchInScope(hubs, uuid.parse(req.params.id));
    if (batch.status !== 'buying') throw new HttpError(409, 'This market run is closed.');
    const { data: item, error } = await db.from('procurement_batch_items').select('*').eq('id', uuid.parse(req.params.itemId)).eq('batch_id', batch.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!item) throw new HttpError(404, 'Item not found.');
    if (item.procured && item.actual_buy_price === price) return res.json({ ok: true, procured: true, needs_approval: false });
    if (offline_id) {
      const { data: seen } = await db.from('market_price_logs').select('id').eq('offline_id', offline_id).maybeSingle();
      if (seen) return res.json({ ok: true, repeated: true });
    }
    const { error: logError } = await db.from('market_price_logs').insert({
      hub_id: hub.id, item_key: item.item_key, catalog_product_id: item.catalog_product_id, name: item.name, unit: item.unit,
      market_zone: item.market_zone, price, batch_item_id: item.id, logged_by: m.user_id, offline_id: offline_id ?? null,
    });
    if (logError && logError.code !== '23505') throw new Error(logError.message);
    const priceChanged = item.actual_buy_price !== price;
    if (priceChanged) {
      const { error: updateError } = await db.from('procurement_batch_items')
        .update({ actual_buy_price: price, approved_by: null, approved_at: null, procured: false, procured_by: null, procured_at: null }).eq('id', item.id);
      if (updateError) throw new Error(updateError.message);
    }
    const { rows, matrix } = await batchView(batch.id, hub);
    const flags = new Map(matrix.items.map((entry) => [entry.item_key, entry.needs_approval]));
    for (const row of rows) {
      const needs = flags.get(row.item_key) ?? false;
      if (needs !== row.needs_approval) {
        const { error: flagError } = await db.from('procurement_batch_items').update({ needs_approval: needs }).eq('id', row.id);
        if (flagError) throw new Error(flagError.message);
      }
    }
    const needsApproval = (flags.get(item.item_key) ?? false) && !(item.approved_by && !priceChanged);
    if (!needsApproval) {
      const { error: buyError } = await db.from('procurement_batch_items')
        .update({ procured: true, procured_by: m.user_id, procured_at: new Date().toISOString() }).eq('id', item.id);
      if (buyError) throw new Error(buyError.message);
    }
    await audit(m, needsApproval ? 'price.set' : 'item.procured', needsApproval ? 'batch' : 'batch_item', needsApproval ? batch.id : item.id, hub.id,
      needsApproval ? { changes: [{ item: item.name, price, was: item.actual_buy_price }] } : { batch: batch.id, item: item.name, price });
    return res.json({ ok: true, procured: !needsApproval, needs_approval: needsApproval, totals: matrix.totals });
  }));

  router.post('/eoffice/batches/:id/items/:itemId/approve', ...route('eoffice.approve', async ({ req, res, m, hubs }) => {
    const { batch, hub } = await batchInScope(hubs, uuid.parse(req.params.id));
    const { reason } = z.object({ reason: z.string().trim().min(3, 'Say why this price is accepted.').max(300) }).parse(req.body);
    const { data: item, error } = await db.from('procurement_batch_items').select('*').eq('id', uuid.parse(req.params.itemId)).eq('batch_id', batch.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!item) throw new HttpError(404, 'Item not found.');
    if (!item.needs_approval || item.actual_buy_price === null) throw new HttpError(409, 'This item does not need approval.');
    const { error: updateError } = await db.from('procurement_batch_items')
      .update({ needs_approval: false, approved_by: m.user_id, approved_at: new Date().toISOString() })
      .eq('id', item.id).eq('actual_buy_price', item.actual_buy_price);
    if (updateError) throw new Error(updateError.message);
    await audit(m, 'price.approve', 'batch_item', item.id, hub.id, { batch: batch.id, item: item.name, price: item.actual_buy_price, reason });
    return res.json({ ok: true });
  }));

  router.post('/eoffice/batches/:id/items/:itemId/procured', ...route('eoffice.procure', async ({ req, res, m, hubs }) => {
    const { procured } = z.object({ procured: z.boolean() }).parse(req.body);
    const { batch, hub } = await batchInScope(hubs, uuid.parse(req.params.id));
    if (batch.status !== 'buying') throw new HttpError(409, 'This market run is closed.');
    const { data: item, error } = await db.from('procurement_batch_items').select('*').eq('id', uuid.parse(req.params.itemId)).eq('batch_id', batch.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!item) throw new HttpError(404, 'Item not found.');
    if (procured && item.actual_buy_price === null) throw new HttpError(409, 'Enter the price you paid first.');
    if (procured && item.needs_approval) throw new HttpError(409, 'This price is below the margin floor. A supervisor must approve it first.');
    const { error: updateError } = await db.from('procurement_batch_items')
      .update(procured ? { procured: true, procured_by: m.user_id, procured_at: new Date().toISOString() } : { procured: false, procured_by: null, procured_at: null })
      .eq('id', item.id);
    if (updateError) throw new Error(updateError.message);
    await audit(m, procured ? 'item.procured' : 'item.unprocured', 'batch_item', item.id, hub.id, { batch: batch.id, item: item.name, price: item.actual_buy_price });
    return res.json({ ok: true });
  }));

  async function slipsFor(batchId: string) {
    const { data: items, error } = await db.from('procurement_batch_items').select('id').eq('batch_id', batchId);
    if (error) throw new Error(error.message);
    const itemIds = (items ?? []).map((item) => item.id);
    if (!itemIds.length) return { slips: [], dispatch: [], engine: 'gateway' as const };
    const { data: lines, error: linesError } = await db.from('eoffice_quote_lines').select('id, quote_id, name, unit, grade, qty, line_total').in('batch_item_id', itemIds).limit(2000);
    if (linesError) throw new Error(linesError.message);
    const quoteIds = [...new Set((lines ?? []).map((line) => line.quote_id))];
    const { data: quotes, error: quotesError } = await db.from('eoffice_quotes')
      .select('id, code, status, source, order_id, customer_name, customer_phone, delivery_area, delivery_address, delivery_window, delivery_fee, discount, dest_lat, dest_lng, directions').in('id', quoteIds);
    if (quotesError) throw new Error(quotesError.message);
    const status = new Map((quotes ?? []).map((quote) => [quote.id, quote.status]));
    const where = new Map<string, { destination: ReturnType<typeof validPin>; directions: string | null }>();
    for (const quote of quotes ?? []) where.set(quote.id, await whereTo(quote));
    const raw = await services.split({
      quotes: (quotes ?? []).map(({ status: _status, dest_lat: _lat, dest_lng: _lng, directions: _directions, source: _source, order_id: _order, discount: _discount, ...quote }) => quote),
      lines: (lines ?? []).map((line) => ({ line_id: line.id, quote_id: line.quote_id, name: line.name, unit: line.unit, grade: line.grade, qty: Number(line.qty), line_total: line.line_total })),
    });
    // A promo discount comes off what the driver collects.
    const discountOf = new Map((quotes ?? []).map((quote) => [quote.id, Number(quote.discount ?? 0)]));
    const result = withDiscounts(raw, discountOf);
    return { ...result, slips: result.slips.map((slip) => ({ ...slip, status: status.get(slip.id) ?? 'procured', ...(where.get(slip.id) ?? { destination: null, directions: null }) })) };
  }

  router.post('/eoffice/batches/:id/split', ...route('eoffice.procure', async ({ req, res, m, hubs }) => {
    const { batch, hub } = await batchInScope(hubs, uuid.parse(req.params.id));
    if (batch.status !== 'buying') throw new HttpError(409, 'This market run is already split.');
    const { data: items, error } = await db.from('procurement_batch_items').select('name, procured').eq('batch_id', batch.id);
    if (error) throw new Error(error.message);
    const waiting = (items ?? []).filter((item) => !item.procured);
    if (waiting.length) throw new HttpError(409, `Still to buy: ${waiting.slice(0, 4).map((item) => item.name).join(', ')}${waiting.length > 4 ? ` and ${waiting.length - 4} more` : ''}.`);
    const { data: moved, error: batchError } = await db.from('procurement_batches').update({ status: 'split', split_at: new Date().toISOString() })
      .eq('id', batch.id).eq('status', 'buying').select('id').maybeSingle();
    if (batchError) throw new Error(batchError.message);
    if (!moved) throw new HttpError(409, 'Someone else just split this run. Refresh.');
    const result = await slipsFor(batch.id);
    const quoteIds = result.slips.map((slip) => slip.id);
    if (quoteIds.length) {
      const { error: statusError } = await db.from('eoffice_quotes').update({ status: 'procured', updated_at: new Date().toISOString() }).in('id', quoteIds).eq('status', 'procuring');
      if (statusError) throw new Error(statusError.message);
    }
    await audit(m, 'batch.split', 'batch', batch.id, hub.id, { slips: result.slips.length, routes: result.dispatch.length, engine: result.engine });
    return res.json({ ...result, slips: result.slips.map((slip) => ({ ...slip, status: slip.status === 'procuring' ? 'procured' : slip.status })) });
  }));

  router.get('/eoffice/batches/:id/slips', ...route(null, async ({ req, res, m, hubs }) => {
    if (!has(m, 'eoffice.dispatch') && !has(m, 'eoffice.procure')) throw new HttpError(403, 'Your role is not allowed to do this in the eOffice.');
    const { batch } = await batchInScope(hubs, uuid.parse(req.params.id));
    return res.json(await slipsFor(batch.id));
  }));

  // ---------- Ledger, audit and hubs ----------
  router.get('/eoffice/ledger', ...route('eoffice.ledger', async ({ req, res, hubs }) => {
    const query = z.object({ hub_id: uuid, from: day, to: day }).parse(req.query);
    const hub = hubFrom(hubs, query.hub_id);
    const [{ data: quotes, error }, { data: batches, error: batchError }] = await Promise.all([
      db.from('eoffice_quotes').select('delivery_date, status, source, payment_method, subtotal, delivery_fee, discount, eoffice_quote_lines(micro)')
        .eq('hub_id', hub.id).gte('delivery_date', query.from).lte('delivery_date', query.to)
        .limit(5000),
      db.from('procurement_batches').select('batch_date, status, procurement_batch_items(selling_value, total_qty, actual_buy_price)')
        .eq('hub_id', hub.id).gte('batch_date', query.from).lte('batch_date', query.to).neq('status', 'cancelled').limit(500),
    ]);
    if (error || batchError) throw new Error(error?.message ?? batchError?.message);
    const { data: moves, error: movesError } = await db.from('eoffice_activities').select('kind, amount, payment_method, created_at')
      .eq('hub_id', hub.id).gte('created_at', `${query.from}T00:00:00+03:00`).lte('created_at', `${query.to}T23:59:59.999+03:00`).limit(5000);
    if (movesError) throw new Error(movesError.message);
    const channels = channelTotals((quotes ?? []) as ChannelQuote[]);
    const cash = cashTotals((moves ?? []) as CashMove[], (quotes ?? []) as ChannelQuote[]);
    const summary = await services.ledger({
      quotes: (quotes ?? []).map((quote) => ({
        delivery_date: quote.delivery_date, status: quote.status, subtotal: quote.subtotal, delivery_fee: quote.delivery_fee, discount: Number(quote.discount ?? 0),
        has_micro: ((quote.eoffice_quote_lines ?? []) as { micro: boolean }[]).some((line) => line.micro),
      })),
      batches: (batches ?? []).map((batch) => {
        const priced = ((batch.procurement_batch_items ?? []) as { selling_value: number; total_qty: number; actual_buy_price: number | null }[])
          .filter((item) => item.actual_buy_price !== null);
        return {
          batch_date: batch.batch_date,
          bought_sales: priced.reduce((sum, item) => sum + item.selling_value, 0),
          market_cost: priced.reduce((sum, item) => sum + Math.floor(item.actual_buy_price! * Number(item.total_qty) + 0.5), 0),
        };
      }),
    });
    return res.json({ ...summary, channels, cash });
  }));

  router.get('/eoffice/audit', ...route('eoffice.ledger', async ({ req, res, hubs }) => {
    const hub = hubFrom(hubs, req.query.hub_id);
    const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 90);
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const { data, error } = await db.from('audit_trails').select('id, at, actor_name, action, entity, entity_id, detail, hash')
      .eq('hub_id', hub.id).gte('at', since).order('id', { ascending: false }).limit(800);
    if (error) throw new Error(error.message);
    return res.json({ entries: (data ?? []).map((entry) => ({ ...entry, channel: channelOf(entry.action, entry.detail ?? {}) })), days });
  }));

  // ---------- Point of sale (walk-in sales at a mall or store) ----------
  // Shop-floor sales can be small: any positive line counts.
  const posLine = lineInput.extend({ line_total: z.number().int().min(1).max(100_000_000) });
  const posInput = z.object({
    hub_id: uuid,
    lines: z.array(posLine).min(1).max(80),
    payment_method: z.enum(['cash', 'mobile_money', 'card', 'bank', 'credit']),
    customer: z.object({
      name: z.string().trim().max(120).optional(),
      phone: z.string().trim().max(20).regex(/^[+0-9 ()-]*$/, 'Use digits for the phone number.').optional(),
    }).default({}),
    note: z.string().trim().max(300).optional(),
    offline_id: z.string().trim().min(6).max(80).optional(),
  });

  router.post('/eoffice/pos/sales', ...route('eoffice.intake', async ({ req, res, m, hubs }) => {
    const input = posInput.parse(req.body);
    const hub = hubFrom(hubs, input.hub_id);
    if (input.offline_id) {
      const { data: seen } = await db.from('eoffice_quotes').select('id, code, subtotal').eq('offline_id', input.offline_id).maybeSingle();
      if (seen) return res.json({ sale: seen, repeated: true });
    }
    const phone = (input.customer.phone ?? '').replace(/[^0-9+]/g, '');
    if (phone && (phone.length < 7 || phone.length > 20)) throw new HttpError(400, 'Check the phone number, or leave it empty.');
    if (input.payment_method === 'credit' && (!phone || !input.customer.name?.trim())) throw new HttpError(400, 'A sale on credit needs the customer’s name and phone number.');
    const catalog = await loadCatalog();
    const byId = new Map(catalog.map((entry) => [entry.id, entry]));
    const lines = input.lines.map((line, position) => {
      const entry = line.catalog_product_id ? byId.get(line.catalog_product_id) : undefined;
      return {
        position, catalog_product_id: entry?.id ?? null, name: line.name, unit: line.unit, grade: line.grade,
        category: entry?.category ?? 'Other', qty: line.qty, unit_price: line.unit_price, line_total: line.line_total,
        micro: false, off_catalog: !entry, packed: true,
      };
    });
    const subtotal = lines.reduce((sum, line) => sum + line.line_total, 0);
    const today = tanzaniaDay();
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Africa/Dar_es_Salaam' }).format(new Date()));
    const { data: sale, error } = await db.from('eoffice_quotes').insert({
      hub_id: hub.id, status: 'delivered', source: 'pos', payment_method: input.payment_method, offline_id: input.offline_id ?? null,
      customer_name: input.customer.name?.trim() && input.customer.name.trim().length >= 2 ? input.customer.name.trim() : 'Walk-in customer',
      customer_phone: phone, delivery_area: 'In store', delivery_address: hub.name,
      delivery_window: hour < 12 ? 'morning' : 'evening', delivery_date: today, delivery_fee: 0, subtotal,
      notes: input.note || null, created_by: m.user_id, created_by_name: m.full_name || 'Team member', accepted_by: m.user_id,
    }).select('id, code, subtotal, created_at').single();
    if (error?.code === '23505' && input.offline_id) {
      const { data: seen } = await db.from('eoffice_quotes').select('id, code, subtotal').eq('offline_id', input.offline_id).maybeSingle();
      if (seen) return res.json({ sale: seen, repeated: true });
    }
    if (error || !sale) throw new Error(error?.message ?? 'Sale was not saved.');
    const { error: linesError } = await db.from('eoffice_quote_lines').insert(lines.map((line) => ({ ...line, quote_id: sale.id })));
    if (linesError) {
      await db.from('eoffice_quotes').update({ status: 'cancelled', notes: 'Lines could not be saved.' }).eq('id', sale.id);
      throw new Error(linesError.message);
    }
    await audit(m, 'pos.sale', 'quote', sale.id, hub.id, {
      code: sale.code, total: subtotal, items: lines.length, payment: input.payment_method, channel: 'store',
      customer: input.customer.name?.trim() || null,
    });
    return res.status(201).json({ sale: { ...sale, lines } });
  }));

  router.get('/eoffice/pos/today', ...route('eoffice.intake', async ({ req, res, hubs }) => {
    const hub = hubFrom(hubs, req.query.hub_id);
    const today = tanzaniaDay();
    const [sales, moves] = await Promise.all([
      db.from('eoffice_quotes').select('id, code, status, customer_name, subtotal, payment_method, created_at, created_by_name')
        .eq('hub_id', hub.id).eq('source', 'pos').eq('delivery_date', today).order('created_at', { ascending: false }).limit(300),
      db.from('eoffice_activities').select('id, kind, amount, note, payment_method, created_at, created_by_name')
        .eq('hub_id', hub.id).gte('created_at', `${today}T00:00:00+03:00`).order('created_at', { ascending: false }).limit(300),
    ]);
    if (sales.error || moves.error) throw new Error(sales.error?.message ?? moves.error?.message);
    const live = (sales.data ?? []).filter((sale) => sale.status !== 'cancelled');
    const byMethod: Record<string, number> = {};
    for (const sale of live) byMethod[sale.payment_method ?? 'cash'] = (byMethod[sale.payment_method ?? 'cash'] ?? 0) + Number(sale.subtotal);
    return res.json({
      today, sales: sales.data ?? [], activities: moves.data ?? [],
      totals: { sales: live.reduce((sum, sale) => sum + Number(sale.subtotal), 0), count: live.length, by_method: byMethod, cash: cashTotals((moves.data ?? []) as CashMove[], live.map((sale) => ({ ...sale, source: 'pos', delivery_fee: 0 })) as ChannelQuote[]) },
    });
  }));

  // ---------- On-ground activity (cash, expenses, stock received, wastage, notes) ----------
  const activityInput = z.object({
    hub_id: uuid,
    kind: z.enum(['cash_in', 'cash_out', 'expense', 'stock_in', 'wastage', 'note']),
    amount: z.number().int().min(0).max(100_000_000).nullable().default(null),
    note: z.string().trim().min(2, 'Add a short note.').max(400),
    payment_method: z.enum(['cash', 'mobile_money', 'card', 'bank', 'credit']).nullable().default(null),
    offline_id: z.string().trim().min(6).max(80).optional(),
  });

  router.post('/eoffice/activities', ...route(null, async ({ req, res, m, hubs }) => {
    const input = activityInput.parse(req.body);
    const hub = hubFrom(hubs, input.hub_id);
    if (['cash_in', 'cash_out', 'expense'].includes(input.kind) && !input.amount) throw new HttpError(400, 'Enter the amount.');
    const { data, error } = await db.from('eoffice_activities').insert({
      hub_id: hub.id, kind: input.kind, amount: input.amount, note: input.note, payment_method: input.payment_method,
      created_by: m.user_id, created_by_name: m.full_name || 'Team member', offline_id: input.offline_id ?? null,
    }).select('*').single();
    if (error?.code === '23505') return res.json({ activity: null, repeated: true });
    if (error || !data) throw new Error(error?.message ?? 'Not saved.');
    await audit(m, `activity.${input.kind}`, 'activity', data.id, hub.id, { amount: input.amount, note: input.note, payment: input.payment_method, channel: 'store' });
    return res.status(201).json({ activity: data });
  }));

  router.get('/eoffice/audit/verify', ...route('eoffice.ledger', async ({ res }) => {
    // The chain covers every hub, so the check reads the most recent part of the whole trail.
    const { data, error } = await db.from('audit_trails').select('id, body, prev_hash, hash').order('id', { ascending: false }).limit(5000);
    if (error) throw new Error(error.message);
    const entries = (data ?? []).reverse().map((entry) => ({ ...entry, id: Number(entry.id) }));
    return res.json(await services.verify(entries));
  }));

  // ---------- Malls (managers) ----------
  const place = z.object({
    country_code: z.string().regex(/^[A-Z]{2}$/),
    region_code: z.string().trim().min(1).max(10),
    district_name: z.string().trim().max(100).nullable().default(null),
  });
  const mallInput = place.extend({
    code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,6}$/, 'Use 2 to 6 capital letters for the code, e.g. ARU.'),
    name: z.string().trim().min(3).max(80),
    address: z.string().trim().max(300).nullable().default(null),
    phone: z.string().trim().max(20).regex(/^[+0-9 ()-]*$/).nullable().default(null),
    latitude: z.number().min(-90).max(90).nullable().default(null),
    longitude: z.number().min(-180).max(180).nullable().default(null),
    morning_cutoff: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('10:00'),
    margin_floor_pct: z.number().min(0).max(90).default(15),
    default_delivery_fee: z.number().int().min(0).max(500_000).default(0),
  });

  /** Checks the location against the platform's list and fills in names and a reference point. */
  function resolvePlace(input: z.infer<typeof place>) {
    const region = State.getStateByCodeAndCountry(input.region_code, input.country_code);
    if (!region) throw new HttpError(400, 'Choose a region from the list.');
    let district: { name: string; latitude?: string | null; longitude?: string | null } | undefined;
    if (input.district_name) {
      district = City.getCitiesOfState(input.country_code, input.region_code).find((city) => city.name === input.district_name);
      if (!district) throw new HttpError(400, 'Choose a district from the list.');
    }
    const point = district ?? region;
    return {
      country_code: input.country_code, region_code: region.isoCode, region_name: region.name,
      district_code: district?.name ?? null, district_name: district?.name ?? null,
      reference: { latitude: point.latitude ? Number(point.latitude) : null, longitude: point.longitude ? Number(point.longitude) : null },
    };
  }

  router.post('/eoffice/malls', ...route('eoffice.manage', async ({ req, res, m }) => {
    const input = mallInput.parse(req.body);
    const located = resolvePlace(input);
    const { reference, ...where } = located;
    const { data, error } = await db.from('regional_hubs').insert({
      code: input.code, name: input.name, address: input.address, phone: input.phone,
      latitude: input.latitude ?? reference.latitude, longitude: input.longitude ?? reference.longitude,
      morning_cutoff: input.morning_cutoff, margin_floor_pct: input.margin_floor_pct, default_delivery_fee: input.default_delivery_fee,
      ...where,
    }).select(HUB_COLUMNS).single();
    if (error) throw error.code === '23505' ? new HttpError(409, 'A mall with that code already exists.') : new Error(error.message);
    await audit(m, 'mall.create', 'hub', data.id, data.id, { code: data.code, name: data.name, region: located.region_name, district: located.district_name });
    return res.status(201).json({ mall: data });
  }));

  const hubPatch = z.object({
    name: z.string().trim().min(3).max(80).optional(),
    address: z.string().trim().max(300).nullable().optional(),
    phone: z.string().trim().max(20).regex(/^[+0-9 ()-]*$/).nullable().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    margin_floor_pct: z.number().min(0).max(90).optional(),
    morning_cutoff: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    default_delivery_fee: z.number().int().min(0).max(500_000).optional(),
    market_zones: z.record(z.string().max(60), z.string().trim().min(1).max(60)).optional(),
    active: z.boolean().optional(),
  }).refine((value) => Object.keys(value).length > 0, { message: 'Nothing to change.' });

  router.patch(['/eoffice/hubs/:id', '/eoffice/malls/:id'], ...route('eoffice.manage', async ({ req, res, m, hubs }) => {
    const hub = hubFrom(hubs, uuid.parse(req.params.id));
    const patch = hubPatch.parse(req.body);
    const { data, error } = await db.from('regional_hubs').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', hub.id).select(HUB_COLUMNS).single();
    if (error) throw new Error(error.message);
    const before: Record<string, unknown> = {};
    for (const key of Object.keys(patch)) before[key] = hub[key as keyof Hub];
    await audit(m, 'mall.update', 'hub', hub.id, hub.id, { before, after: patch });
    return res.json({ hub: data, mall: data });
  }));

  return router;
}

/** Turns the database's reasons for refusing an item removal into plain sentences. */
export function removalError(message: string) {
  if (message.includes('ORDER_LOCKED')) return new HttpError(409, 'This order is already on the road or finished. Items can no longer change.');
  if (message.includes('ORDER_PAID_ONLINE')) return new HttpError(409, 'This order was paid online. Removing items needs a refund, so change it with the customer first.');
  if (message.includes('WOULD_EMPTY_ORDER')) return new HttpError(409, 'An order needs at least one item. Cancel it instead.');
  if (message.includes('ITEM_NOT_IN_ORDER')) return new HttpError(400, 'One of these items is no longer on the order. Refresh.');
  if (message.includes('ORDER_NOT_FOUND')) return new HttpError(404, 'Order not found.');
  return new Error(message);
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

