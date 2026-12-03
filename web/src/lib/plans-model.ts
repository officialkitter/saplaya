export type Cadence = 'once' | 'weekly' | 'biweekly';
export type PlanItem = { product_id: string | null; name: string; qty: number; unit: string };
export type PlanEstimate = {
  total: number;
  currency: 'TZS';
  issues: number;
  lines: { product_id: string | null; name: string; qty: number; unit_price: number | null; status: 'ok' | 'out_of_stock' | 'not_in_catalog' | 'limited_stock' | 'below_minimum' }[];
};
export type OrderPlan = {
  id: string;
  name: string;
  cadence: Cadence;
  next_run_on: string;
  delivery_window: string;
  mode: 'retail' | 'wholesale';
  budget: number | null;
  status: 'active' | 'paused' | 'completed' | 'cancelled';
  source_list_id: string | null;
  last_quote: PlanEstimate | null;
  last_quoted_at: string | null;
  confirmed_for: string | null;
  items: PlanItem[];
};

const DAY = 24 * 60 * 60 * 1000;
export const toIso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const fromIso = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDaysIso = (iso: string, days: number) => toIso(new Date(fromIso(iso).getTime() + days * DAY + 12 * 60 * 60 * 1000));

export const CADENCE_LABEL: Record<Cadence, string> = { once: 'One time', weekly: 'Every week', biweekly: 'Every two weeks' };

/** Dates on which a plan delivers between from and to (inclusive). Paused plans show nothing. */
export function occurrencesInRange(plan: Pick<OrderPlan, 'next_run_on' | 'cadence' | 'status'>, from: string, to: string) {
  if (plan.status !== 'active') return [];
  const step = plan.cadence === 'weekly' ? 7 : plan.cadence === 'biweekly' ? 14 : 0;
  const dates: string[] = [];
  let current = plan.next_run_on;
  for (let guard = 0; current <= to && guard < 400; guard += 1) {
    if (current >= from) dates.push(current);
    if (!step) break;
    current = addDaysIso(current, step);
  }
  return dates;
}

/** Monday-first grid of weeks covering the month that contains `iso`. */
export function monthGrid(iso: string) {
  const first = fromIso(`${iso.slice(0, 7)}-01`);
  const offset = (first.getDay() + 6) % 7;
  const start = addDaysIso(toIso(first), -offset);
  const weeks: string[][] = [];
  for (let week = 0; week < 6; week += 1) {
    const days = Array.from({ length: 7 }, (_, day) => addDaysIso(start, week * 7 + day));
    if (week > 3 && days[0].slice(0, 7) !== iso.slice(0, 7)) break;
    weeks.push(days);
  }
  return weeks;
}

/** Monday-first week containing `iso`. */
export function weekDays(iso: string) {
  const date = fromIso(iso);
  const start = addDaysIso(iso, -((date.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, day) => addDaysIso(start, day));
}

/** Human summary of how a plan compares with its budget. */
export function budgetStatus(total: number, budget: number | null) {
  if (budget === null || budget <= 0) return null;
  const ratio = total / budget;
  return { over: total > budget, remaining: budget - total, percent: Math.round(ratio * 100) };
}
