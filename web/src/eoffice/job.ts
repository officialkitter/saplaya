/**
 * Reads an employee's job title and description and shapes their office around it: which
 * sections come first, what the "Your role" card lists, and what their daily report asks for.
 * It runs on the device with no network, so it works offline. It never changes permissions:
 * those stay with the administrator in Admin -> Team.
 */
import type { Perm } from './api';

export type Area = 'sales' | 'store' | 'market' | 'dispatch' | 'finance' | 'management' | 'admin';
export type OfficeTab = 'overview' | 'week' | 'store' | 'intake' | 'quotes' | 'market' | 'dispatch' | 'ledger' | 'work';
export type MetricKey = 'orders_new' | 'orders_value' | 'orders_cancelled' | 'platform_orders' | 'store_sales' | 'due' | 'delivered' | 'cash_in' | 'cash_out' | 'expenses';

export const AREAS: Record<Area, { label: string; words: string[]; tabs: OfficeTab[]; metrics: MetricKey[]; prompts: string[] }> = {
  sales: {
    label: 'Orders and customers',
    words: ['order', 'customer', 'client', 'sales', 'sell', 'quote', 'quotation', 'call', 'whatsapp', 'intake', 'enquir', 'inquir', 'service', 'care', 'marketing'],
    tabs: ['intake', 'quotes'],
    metrics: ['orders_new', 'orders_value', 'platform_orders', 'orders_cancelled'],
    prompts: ['Orders taken and quotations sent', 'Customers followed up', 'Complaints or requests to pass on'],
  },
  store: {
    label: 'Store and cashier',
    words: ['store', 'shop', 'cashier', 'counter', 'pos', 'till', 'retail', 'shelf', 'stock', 'inventory', 'attendant'],
    tabs: ['store'],
    metrics: ['store_sales', 'cash_in'],
    prompts: ['Store sales and cash counted', 'Stock received, low or wasted'],
  },
  market: {
    label: 'Market buying',
    words: ['market', 'procure', 'purchas', 'buy', 'buyer', 'supplier', 'farmer', 'sourcing', 'vendor'],
    tabs: ['market'],
    metrics: ['orders_value'],
    prompts: ['Market runs and what was bought', 'Prices that changed and suppliers spoken to'],
  },
  dispatch: {
    label: 'Packing and delivery',
    words: ['deliver', 'dispatch', 'rider', 'driver', 'logistic', 'transport', 'pack', 'route', 'courier', 'boda', 'fleet'],
    tabs: ['dispatch'],
    metrics: ['due', 'delivered'],
    prompts: ['Deliveries made and any that failed', 'Vehicle, fuel or route problems'],
  },
  finance: {
    label: 'Money and records',
    words: ['account', 'finance', 'ledger', 'cash', 'payment', 'book', 'audit', 'bank', 'expense', 'reconcil', 'invoice', 'treasur', 'bursar'],
    tabs: ['ledger'],
    metrics: ['cash_in', 'cash_out', 'expenses', 'orders_value'],
    prompts: ['Money in and out, and anything that did not balance', 'Payments still to collect or make'],
  },
  management: {
    label: 'Leading the team',
    words: ['manager', 'manage', 'supervis', 'lead', 'head', 'director', 'coordinat', 'officer in charge', 'in-charge', 'chief', 'owner'],
    tabs: ['overview', 'week'],
    metrics: ['orders_new', 'orders_value', 'delivered', 'store_sales', 'expenses'],
    prompts: ['How the team did today', 'Decisions made and approvals given', 'Help needed from senior staff'],
  },
  admin: {
    label: 'Office administration',
    words: ['admin', 'secretary', 'records', 'reception', 'hr', 'human resource', 'clerk', 'assistant', 'filing', 'data entry'],
    tabs: ['quotes'],
    metrics: ['orders_new'],
    prompts: ['Documents, records and messages handled'],
  },
};

/** What each permission already says about the work, used when the title and description are empty. */
const PERM_AREAS: Partial<Record<Perm, Area>> = {
  'eoffice.intake': 'sales', 'eoffice.procure': 'market', 'eoffice.dispatch': 'dispatch', 'eoffice.ledger': 'finance', 'eoffice.manage': 'management',
};

export type JobProfile = {
  areas: Area[];
  duties: string[];
  tabOrder: OfficeTab[];
  metrics: MetricKey[];
  prompts: string[];
  fromDescription: boolean;
};

/** Splits a description into short duty lines (bullets, numbered lines, semicolons or sentences). */
export function dutiesFrom(description: string | null | undefined): string[] {
  if (!description?.trim()) return [];
  return description
    .split(/\r?\n|;|(?<=\.)\s+(?=[A-Z])/)
    .map((line) => line.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, '').replace(/\.$/, '').trim())
    .filter((line) => line.length >= 3)
    .slice(0, 12);
}

/** Words start at a word boundary; short words (hr, pos) must also end at one. */
function wordIn(text: string, word: string) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(word.length <= 3 ? `\\b${escaped}\\b` : `\\b${escaped}`).test(text);
}

export function analyzeJob(input: { title?: string | null; description?: string | null; department?: string | null; role?: string | null; perms: Perm[] }): JobProfile {
  // The title says most about the job, so its words count three times.
  const title = ` ${(input.title ?? '').toLowerCase()} `;
  const text = ` ${[input.department, input.role, input.description].filter(Boolean).join(' ').toLowerCase()} `;
  const score = new Map<Area, number>();
  for (const [area, spec] of Object.entries(AREAS) as [Area, typeof AREAS[Area]][]) {
    const hits = spec.words.reduce((sum, word) => sum + (wordIn(title, word) ? 3 : 0) + (wordIn(text, word) ? 1 : 0), 0);
    if (hits) score.set(area, hits);
  }
  const fromDescription = score.size > 0;
  if (!fromDescription) for (const perm of input.perms) { const area = PERM_AREAS[perm]; if (area) score.set(area, (score.get(area) ?? 0) + 1); }
  const areas = [...score.entries()].sort((a, b) => b[1] - a[1]).map(([area]) => area).slice(0, 4);

  const tabOrder: OfficeTab[] = ['overview'];
  for (const area of areas) for (const tab of AREAS[area].tabs) if (!tabOrder.includes(tab)) tabOrder.push(tab);
  tabOrder.push('work');
  const metrics = [...new Set(areas.flatMap((area) => AREAS[area].metrics))];
  const prompts = [...new Set(areas.flatMap((area) => AREAS[area].prompts))];
  return {
    areas, duties: dutiesFrom(input.description), tabOrder,
    metrics: metrics.length ? metrics : ['orders_new', 'orders_value'],
    prompts: prompts.length ? prompts : ['What you finished today', 'What is still in progress'],
    fromDescription,
  };
}

/** Puts the person's own sections first and keeps the rest in their usual order. */
export function orderTabs<T extends { id: string }>(tabs: T[], profile: JobProfile): T[] {
  const rank = (id: string) => { const index = profile.tabOrder.indexOf(id as OfficeTab); return index === -1 ? 100 : index; };
  return tabs.map((tab, index) => ({ tab, index })).sort((a, b) => rank(a.tab.id) - rank(b.tab.id) || a.index - b.index).map(({ tab }) => tab);
}

// ---------- Daily report ----------

export type NoteKind = 'done' | 'progress' | 'issue' | 'plan' | 'note';
export type WorkNote = { id?: string; offline_id?: string | null; day: string; kind: NoteKind; area: string | null; body: string; created_at: string; author_name?: string; pending?: boolean };
export type Daybook = {
  day: string;
  person: { name: string; role: string; department: string | null; job_title: string | null; job_description: string | null };
  mall: { id: string; name: string };
  metrics: Record<MetricKey, number>;
  actions: { at: string; action: string; entity: string; detail: Record<string, unknown> }[];
  notes: WorkNote[];
};

export const NOTE_KINDS: { value: NoteKind; label: string; heading: string }[] = [
  { value: 'done', label: 'Done', heading: 'Completed today' },
  { value: 'progress', label: 'In progress', heading: 'Still in progress' },
  { value: 'issue', label: 'Issue', heading: 'Issues and help needed' },
  { value: 'plan', label: 'Tomorrow', heading: 'Plan for tomorrow' },
  { value: 'note', label: 'Note', heading: 'Other notes' },
];

export const METRIC_LABELS: Record<MetricKey, { label: string; money: boolean }> = {
  orders_new: { label: 'New orders', money: false },
  orders_value: { label: 'Value of new orders', money: true },
  orders_cancelled: { label: 'Orders cancelled', money: false },
  platform_orders: { label: 'Website and app orders', money: false },
  store_sales: { label: 'Store sales', money: true },
  due: { label: 'Deliveries due', money: false },
  delivered: { label: 'Deliveries completed', money: false },
  cash_in: { label: 'Cash in', money: true },
  cash_out: { label: 'Cash out', money: true },
  expenses: { label: 'Expenses', money: true },
};

const money = (value: number) => `TZS ${Math.round(value).toLocaleString('en-US')}`;
export const longDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * The report as plain text: it pastes cleanly into WhatsApp, email or a document.
 * `actions` are already written as sentences by the caller.
 */
export type PeriodKind = 'day' | 'week' | 'month' | 'range';
export type Period = { kind: PeriodKind; from: string; to: string };
const addDays = (day: string, count: number) => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);
/** Monday to Sunday around a day; a calendar month; or the day itself. Never past today. */
export function periodFor(kind: Exclude<PeriodKind, 'range'>, day: string, today: string): Period {
  if (kind === 'day') return { kind, from: day, to: day };
  if (kind === 'week') {
    const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
    const from = addDays(day, -weekday);
    const to = addDays(from, 6);
    return { kind, from, to: to > today ? today : to };
  }
  const from = `${day.slice(0, 7)}-01`;
  const next = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 1)).toISOString().slice(0, 10);
  const to = addDays(next, -1);
  return { kind, from, to: to > today ? today : to };
}
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export function periodTitle(period: Period) {
  const name = { day: 'DAILY REPORT', week: 'WEEKLY REPORT', month: 'MONTHLY REPORT', range: 'REPORT' }[period.kind];
  if (period.from === period.to) return `${name} · ${longDay(period.from)}`;
  if (period.kind === 'month') return `${name} · ${new Date(`${period.from}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}`;
  return `${name} · ${shortDay(period.from)} to ${shortDay(period.to)} ${period.to.slice(0, 4)}`;
}

/**
 * A report as plain text: it pastes cleanly into WhatsApp, email or a document.
 * `actions` are already written as sentences by the caller.
 */
export function reportText(input: {
  day: string; name: string; title: string | null; department: string | null; mall: string | null;
  profile: JobProfile; metrics: Partial<Record<MetricKey, number>> | null; actions: { time: string; text: string; day?: string }[]; notes: WorkNote[]; offline: boolean;
  period?: Period; byDay?: { day: string; metrics: Partial<Record<MetricKey, number>> }[]; checklist?: { done: number; total: number } | null;
}): string {
  const period = input.period ?? { kind: 'day', from: input.day, to: input.day };
  const many = period.from !== period.to;
  const lines: string[] = [];
  lines.push(periodTitle(period));
  lines.push(`${input.name}${input.title ? `, ${input.title}` : ''}`);
  const where = [input.department, input.mall].filter(Boolean).join(' · ');
  if (where) lines.push(where);
  if (input.profile.areas.length) lines.push(`Role: ${input.profile.areas.map((area) => AREAS[area].label).join(', ')}`);
  lines.push('');

  const show = (key: MetricKey, value: number) => (METRIC_LABELS[key].money ? money(value) : String(value));
  if (input.metrics) {
    lines.push(many ? 'THE PERIOD IN NUMBERS' : 'TODAY IN NUMBERS');
    for (const key of input.profile.metrics) {
      const value = input.metrics[key];
      if (value === undefined) continue;
      lines.push(`- ${METRIC_LABELS[key].label}: ${show(key, value)}`);
    }
    lines.push('');
  }
  if (many && input.byDay?.length) {
    const keys = input.profile.metrics.slice(0, 3);
    lines.push('DAY BY DAY');
    for (const row of input.byDay) {
      const parts = keys.map((key) => `${METRIC_LABELS[key].label.toLowerCase()} ${show(key, row.metrics[key] ?? 0)}`);
      lines.push(`- ${shortDay(row.day)}: ${parts.join(', ')}`);
    }
    lines.push('');
  }
  if (input.checklist && input.checklist.total) lines.push(`Checklist: ${input.checklist.done} of ${input.checklist.total} done`, '');

  for (const kind of NOTE_KINDS) {
    const notes = input.notes.filter((note) => note.kind === kind.value);
    if (!notes.length) continue;
    lines.push(many ? kind.heading.replace(' today', '').toUpperCase() : kind.heading.toUpperCase());
    for (const note of notes) {
      const tag = note.area ? `[${AREAS[note.area as Area]?.label ?? note.area}] ` : '';
      lines.push(`- ${many ? `${shortDay(note.day)}: ` : ''}${tag}${note.body.replace(/\s*\n\s*/g, ' ')}`);
    }
    lines.push('');
  }

  if (input.actions.length) {
    lines.push('RECORDED IN THE eOFFICE');
    if (many) {
      // Over a week or month, count what was done rather than list every step.
      const counts = new Map<string, number>();
      for (const action of input.actions) { const what = action.text.replace(/\b[A-Z0-9]{4,}\b/g, '').replace(/TZS [\d,]+/g, '').replace(/\s+/g, ' ').trim(); counts.set(what, (counts.get(what) ?? 0) + 1); }
      for (const [what, count] of [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) lines.push(`- ${what} (${count})`);
      lines.push(`- ${input.actions.length} actions in total`);
    } else {
      for (const action of input.actions.slice(0, 40)) lines.push(`- ${action.time} ${action.text}`);
      if (input.actions.length > 40) lines.push(`- and ${input.actions.length - 40} more`);
    }
    lines.push('');
  }

  if (!input.notes.length && !input.actions.length) lines.push(many ? 'No notes or office activity were recorded in this period.' : 'No notes or office activity were recorded for this day.', '');
  if (input.offline) lines.push('(Prepared offline: office numbers may be missing or out of date.)');
  lines.push('Prepared in the Saplaya eOffice.');
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
