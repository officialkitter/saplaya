/**
 * eOffice rules, kept free of I/O so the same contract can be checked against the Go
 * procurement service and the Java ledger service (see eoffice/contracts/fixtures).
 * When those services are not configured the gateway uses these functions directly.
 */
import { createHash } from 'node:crypto';

/** Round half up to `places` decimals. Go and Java use the same rule, so all three agree. */
export function roundHalfUp(value: number, places = 0) {
  const factor = 10 ** places;
  return Math.floor(value * factor + 0.5) / factor;
}

export function itemKey(line: { catalog_product_id?: string | null; name: string; unit: string; grade?: string | null }) {
  if (line.catalog_product_id) return `cat:${line.catalog_product_id}`;
  const clean = (value: string | null | undefined) => (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `off:${clean(line.name)}|${clean(line.unit)}|${clean(line.grade)}`;
}

// ---------- Consolidation: the morning runner list ----------

export type RunnerLine = {
  line_id: string; quote_id: string; quote_code: string; customer_name: string; created_at: string;
  catalog_product_id: string | null; name: string; unit: string; grade: string | null; category: string;
  qty: number; line_total: number;
};
export type ConsolidateInput = { date: string; run: 'morning' | 'evening'; cutoff: string; zones: Record<string, string>; lines: RunnerLine[] };
export type RunnerItem = {
  item_key: string; catalog_product_id: string | null; name: string; unit: string; grade: string | null; category: string;
  market_zone: string; total_qty: number; selling_value: number; customers: number; line_ids: string[];
};
export type ConsolidateOutput = { items: RunnerItem[]; late_quote_ids: string[] };

/** Tanzania has no daylight saving: East Africa Time is always UTC+3. */
export function cutoffInstant(date: string, cutoff: string) {
  const [hours, minutes] = cutoff.split(':').map(Number);
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), hours - 3, minutes);
}

export function consolidate(input: ConsolidateInput): ConsolidateOutput {
  const cutoffAt = cutoffInstant(input.date, input.cutoff);
  const late = new Set<string>();
  const items = new Map<string, RunnerItem & { customerSet: Set<string> }>();
  for (const line of input.lines) {
    if (input.run === 'morning' && Date.parse(line.created_at) >= cutoffAt) {
      late.add(line.quote_id);
      continue;
    }
    const key = itemKey(line);
    let item = items.get(key);
    if (!item) {
      item = {
        item_key: key, catalog_product_id: line.catalog_product_id, name: line.name.trim(), unit: line.unit.trim(), grade: line.grade?.trim() || null,
        category: line.category || 'Other', market_zone: input.zones[line.category] ?? 'General',
        total_qty: 0, selling_value: 0, customers: 0, line_ids: [], customerSet: new Set(),
      };
      items.set(key, item);
    }
    item.total_qty = roundHalfUp(item.total_qty + line.qty, 3);
    item.selling_value += line.line_total;
    item.line_ids.push(line.line_id);
    item.customerSet.add(line.quote_id);
    item.customers = item.customerSet.size;
  }
  const out = [...items.values()].map(({ customerSet: _ignored, ...item }) => ({ ...item, line_ids: [...item.line_ids].sort() }));
  out.sort((a, b) => cmp(a.market_zone, b.market_zone) || cmp(a.category, b.category) || cmp(a.name, b.name) || cmp(a.item_key, b.item_key));
  return { items: out, late_quote_ids: [...late].sort() };
}

function cmp(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// ---------- Buy vs sell matrix and margin guardrails ----------

export type MatrixItemInput = {
  item_key: string; name: string; total_qty: number; selling_value: number;
  baseline_buy_price: number | null; actual_buy_price: number | null; approved: boolean;
};
export type MarginStatus = 'unpriced' | 'ok' | 'thin' | 'below_floor' | 'loss';
export type MatrixItem = {
  item_key: string; unit_sell: number; buy_price: number | null; price_source: 'actual' | 'baseline' | 'none';
  cost: number | null; profit: number | null; margin_pct: number | null; status: MarginStatus; needs_approval: boolean;
};
export type MatrixOutput = {
  items: MatrixItem[];
  totals: { sales: number; cost: number; gross_profit: number; margin_pct: number | null; priced_items: number; unpriced_items: number;
    needs_approval: number; delivery_fees: number; total_with_delivery: number };
};

/** A margin within this many points above the floor is shown as a warning. */
export const THIN_BAND = 5;

export function marginStatus(marginPct: number | null, floorPct: number): MarginStatus {
  if (marginPct === null) return 'unpriced';
  if (marginPct < 0) return 'loss';
  if (marginPct < floorPct) return 'below_floor';
  if (marginPct < floorPct + THIN_BAND) return 'thin';
  return 'ok';
}

export function priceMatrix(input: { floor_pct: number; delivery_fees: number; items: MatrixItemInput[] }): MatrixOutput {
  let sales = 0; let cost = 0; let pricedSales = 0; let priced = 0; let unpriced = 0; let approvals = 0;
  const items = input.items.map((item): MatrixItem => {
    const buy = item.actual_buy_price ?? item.baseline_buy_price;
    const source = item.actual_buy_price !== null ? 'actual' : item.baseline_buy_price !== null ? 'baseline' : 'none';
    const unitSell = item.total_qty > 0 ? roundHalfUp(item.selling_value / item.total_qty) : 0;
    const itemCost = buy === null ? null : roundHalfUp(buy * item.total_qty);
    const profit = itemCost === null ? null : item.selling_value - itemCost;
    const margin = profit === null || item.selling_value <= 0 ? null : roundHalfUp((profit / item.selling_value) * 100, 1);
    const status = marginStatus(margin, input.floor_pct);
    // Only a real market price can block buying; an estimate only warns.
    const needsApproval = source === 'actual' && (status === 'below_floor' || status === 'loss') && !item.approved;
    sales += item.selling_value;
    if (itemCost === null) unpriced += 1;
    else { priced += 1; cost += itemCost; pricedSales += item.selling_value; }
    if (needsApproval) approvals += 1;
    return { item_key: item.item_key, unit_sell: unitSell, buy_price: buy, price_source: source, cost: itemCost, profit, margin_pct: margin, status, needs_approval: needsApproval };
  });
  const grossProfit = pricedSales - cost;
  return {
    items,
    totals: {
      sales, cost, gross_profit: grossProfit,
      margin_pct: pricedSales > 0 ? roundHalfUp((grossProfit / pricedSales) * 100, 1) : null,
      priced_items: priced, unpriced_items: unpriced, needs_approval: approvals,
      delivery_fees: input.delivery_fees, total_with_delivery: sales + input.delivery_fees,
    },
  };
}

// ---------- Packing slips and dispatch queue ----------

export type SlipQuote = {
  id: string; code: string; customer_name: string; customer_phone: string; delivery_area: string;
  delivery_address: string | null; delivery_window: string; delivery_fee: number;
};
export type SlipLine = { line_id: string; quote_id: string; name: string; unit: string; grade: string | null; qty: number; line_total: number };
export type Slip = SlipQuote & { items: Omit<SlipLine, 'quote_id'>[]; subtotal: number; total: number };
export type SplitOutput = { slips: Slip[]; dispatch: { delivery_area: string; delivery_window: string; quote_ids: string[]; stops: number; cash_to_collect: number }[] };

export function splitSlips(input: { quotes: SlipQuote[]; lines: SlipLine[] }): SplitOutput {
  const byQuote = new Map<string, SlipLine[]>();
  for (const line of input.lines) byQuote.set(line.quote_id, [...(byQuote.get(line.quote_id) ?? []), line]);
  const slips = input.quotes
    .filter((quote) => byQuote.has(quote.id))
    .map((quote): Slip => {
      const items = (byQuote.get(quote.id) ?? [])
        .map(({ quote_id: _quote, ...line }) => line)
        .sort((a, b) => cmp(a.name, b.name) || cmp(a.line_id, b.line_id));
      const subtotal = items.reduce((sum, line) => sum + line.line_total, 0);
      return { ...quote, items, subtotal, total: subtotal + quote.delivery_fee };
    })
    .sort((a, b) => cmp(a.delivery_window, b.delivery_window) || cmp(a.delivery_area, b.delivery_area) || cmp(a.code, b.code));
  const queues = new Map<string, SplitOutput['dispatch'][number]>();
  for (const slip of slips) {
    const key = `${slip.delivery_window}|${slip.delivery_area}`;
    const queue = queues.get(key) ?? { delivery_area: slip.delivery_area, delivery_window: slip.delivery_window, quote_ids: [], stops: 0, cash_to_collect: 0 };
    queue.quote_ids.push(slip.id);
    queue.stops += 1;
    queue.cash_to_collect += slip.total;
    queues.set(key, queue);
  }
  return { slips, dispatch: [...queues.values()] };
}

/** Takes each quote's promo discount off its slip total and off its route's cash to collect. */
export function withDiscounts<T extends SplitOutput>(split: T, discountOf: Map<string, number>): T {
  const slips = split.slips.map((slip) => {
    const discount = Math.max(0, discountOf.get(slip.id) ?? 0);
    return discount ? { ...slip, discount, total: Math.max(0, slip.total - discount) } : slip;
  });
  const dispatch = split.dispatch.map((queue) => ({
    ...queue,
    cash_to_collect: Math.max(0, queue.cash_to_collect - queue.quote_ids.reduce((sum, id) => sum + Math.max(0, discountOf.get(id) ?? 0), 0)),
  }));
  return { ...split, slips, dispatch };
}

// ---------- Ledger and audit chain ----------

export type LedgerInput = {
  quotes: { delivery_date: string; status: string; subtotal: number; delivery_fee: number; discount?: number; has_micro: boolean }[];
  batches: { batch_date: string; bought_sales: number; market_cost: number }[];
};
export type LedgerDay = {
  date: string; orders: number; micro_orders: number; booked_sales: number; delivery_fees: number;
  bought_sales: number; market_cost: number; gross_profit: number; margin_pct: number | null;
};
export function ledgerSummary(input: LedgerInput) {
  const days = new Map<string, LedgerDay>();
  const day = (date: string) => {
    let entry = days.get(date);
    if (!entry) {
      entry = { date, orders: 0, micro_orders: 0, booked_sales: 0, delivery_fees: 0, bought_sales: 0, market_cost: 0, gross_profit: 0, margin_pct: null };
      days.set(date, entry);
    }
    return entry;
  };
  for (const quote of input.quotes) {
    if (quote.status === 'cancelled') continue;
    const entry = day(quote.delivery_date);
    entry.orders += 1;
    if (quote.has_micro) entry.micro_orders += 1;
    entry.booked_sales += quote.subtotal - (quote.discount ?? 0);
    entry.delivery_fees += quote.delivery_fee;
  }
  for (const batch of input.batches) {
    const entry = day(batch.batch_date);
    entry.bought_sales += batch.bought_sales;
    entry.market_cost += batch.market_cost;
  }
  const list = [...days.values()].sort((a, b) => cmp(a.date, b.date));
  for (const entry of list) {
    entry.gross_profit = entry.bought_sales - entry.market_cost;
    entry.margin_pct = entry.bought_sales > 0 ? roundHalfUp((entry.gross_profit / entry.bought_sales) * 100, 1) : null;
  }
  const totals = list.reduce((sum, entry) => ({
    orders: sum.orders + entry.orders, micro_orders: sum.micro_orders + entry.micro_orders,
    booked_sales: sum.booked_sales + entry.booked_sales, delivery_fees: sum.delivery_fees + entry.delivery_fees,
    bought_sales: sum.bought_sales + entry.bought_sales, market_cost: sum.market_cost + entry.market_cost,
  }), { orders: 0, micro_orders: 0, booked_sales: 0, delivery_fees: 0, bought_sales: 0, market_cost: 0 });
  const gross = totals.bought_sales - totals.market_cost;
  return {
    days: list,
    totals: { ...totals, gross_profit: gross, margin_pct: totals.bought_sales > 0 ? roundHalfUp((gross / totals.bought_sales) * 100, 1) : null },
  };
}

export const GENESIS_HASH = '0'.repeat(64);
export type AuditEntry = { id: number; body: string; prev_hash: string; hash: string };

/** Recomputes every hash. A window that starts mid-chain trusts its first prev_hash. */
export function verifyChain(entries: AuditEntry[]) {
  let previous: string | null = null;
  for (const entry of entries) {
    if (previous !== null && entry.prev_hash !== previous) return { ok: false, checked: entries.length, first_bad_id: entry.id, reason: 'broken_link' as const };
    const expected = createHash('sha256').update(`${entry.prev_hash}|${entry.body}`, 'utf8').digest('hex');
    if (expected !== entry.hash) return { ok: false, checked: entries.length, first_bad_id: entry.id, reason: 'hash_mismatch' as const };
    previous = entry.hash;
  }
  return { ok: true, checked: entries.length, first_bad_id: null, reason: null };
}
