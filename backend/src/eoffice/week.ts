/**
 * The weekly order summary: every order taken at a mall in seven days, from every channel,
 * compared with the week before.
 */
export type WeekQuote = {
  id: string; status: string; source: string; payment_method?: string | null; subtotal: number; delivery_fee: number; discount?: number | null;
  customer_name: string; customer_phone: string; created_at: string;
};
export type WeekLine = { quote_id: string; name: string; unit: string; qty: number; line_total: number };
export type WeekBatch = { market_cost: number; bought_sales: number };

const CHANNEL = (source: string) => (source === 'platform' ? 'online' : source === 'pos' ? 'store' : 'office');
/** Tanzania calendar day of a timestamp. */
export const tzDay = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null);

/** Summary of the seven days ending on `end` (inclusive). `previous` is the seven days before. */
export function weekSummary(input: { end: string; quotes: WeekQuote[]; previous: WeekQuote[]; lines: WeekLine[]; batches?: WeekBatch[] }) {
  const start = addDays(input.end, -6);
  const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  const live = (quote: WeekQuote) => quote.status !== 'cancelled' && quote.status !== 'quoted';
  const value = (quote: WeekQuote) => Number(quote.subtotal) + Number(quote.delivery_fee) - Number(quote.discount ?? 0);
  const booked = input.quotes.filter(live);
  const total = booked.reduce((sum, quote) => sum + value(quote), 0);
  const previousBooked = input.previous.filter(live);
  const previousTotal = previousBooked.reduce((sum, quote) => sum + value(quote), 0);

  const byDay = days.map((date) => {
    const rows = booked.filter((quote) => tzDay(quote.created_at) === date);
    return { date, orders: rows.length, value: rows.reduce((sum, quote) => sum + value(quote), 0) };
  });
  const channels = { online: { orders: 0, value: 0 }, office: { orders: 0, value: 0 }, store: { orders: 0, value: 0 } };
  for (const quote of booked) { const key = CHANNEL(quote.source); channels[key].orders += 1; channels[key].value += value(quote); }
  const statuses: Record<string, number> = {};
  for (const quote of input.quotes) statuses[quote.status] = (statuses[quote.status] ?? 0) + 1;

  const liveIds = new Set(booked.map((quote) => quote.id));
  const items = new Map<string, { name: string; unit: string; qty: number; value: number; orders: Set<string> }>();
  for (const line of input.lines) {
    if (!liveIds.has(line.quote_id)) continue;
    const key = `${line.name.toLowerCase()}|${line.unit}`;
    const item = items.get(key) ?? { name: line.name, unit: line.unit, qty: 0, value: 0, orders: new Set<string>() };
    item.qty += Number(line.qty); item.value += Number(line.line_total); item.orders.add(line.quote_id);
    items.set(key, item);
  }
  const topItems = [...items.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)).slice(0, 8)
    .map(({ orders, ...item }) => ({ ...item, qty: Math.round(item.qty * 1000) / 1000, orders: orders.size }));

  const customers = new Map<string, { name: string; orders: number; value: number }>();
  for (const quote of booked) {
    if (quote.source === 'pos' && !quote.customer_phone) continue; // anonymous walk-ins
    const key = quote.customer_phone || quote.customer_name;
    const entry = customers.get(key) ?? { name: quote.customer_name, orders: 0, value: 0 };
    entry.orders += 1; entry.value += value(quote);
    customers.set(key, entry);
  }
  const topCustomers = [...customers.values()].sort((a, b) => b.value - a.value).slice(0, 5);
  const best = byDay.reduce((top, day) => (day.value > top.value ? day : top), byDay[0]);
  const cost = (input.batches ?? []).reduce((sum, batch) => sum + batch.market_cost, 0);
  const bought = (input.batches ?? []).reduce((sum, batch) => sum + batch.bought_sales, 0);

  return {
    start, end: input.end,
    totals: {
      orders: booked.length, value: total, average: booked.length ? Math.round(total / booked.length) : 0,
      delivered: input.quotes.filter((quote) => quote.status === 'delivered').length,
      cancelled: input.quotes.filter((quote) => quote.status === 'cancelled').length,
      waiting: input.quotes.filter((quote) => quote.status === 'quoted').length,
      customers: customers.size,
    },
    previous: { orders: previousBooked.length, value: previousTotal },
    change: { orders: change(booked.length, previousBooked.length), value: change(total, previousTotal) },
    by_day: byDay, best_day: best && best.value > 0 ? best.date : null,
    channels, statuses, top_items: topItems, top_customers: topCustomers,
    market: input.batches ? { bought_sales: bought, market_cost: cost, gross_profit: bought - cost } : null,
  };
}
