/**
 * Turns the sealed audit trail into something people read: days, and inside each day a story per
 * order, market run or store floor, written as short sentences.
 */
export type Channel = 'online' | 'store' | 'office' | 'market' | 'road' | 'system';
export type AuditEntry = {
  id: number; at: string; actor_name: string; action: string; entity: string; entity_id: string;
  detail: Record<string, unknown>; hash: string; channel?: Channel;
};
export type StoryKind = 'order' | 'sale' | 'run' | 'floor' | 'intake' | 'setup';
export type Story = {
  key: string; kind: StoryKind; title: string; channels: Channel[]; people: string[];
  steps: AuditEntry[]; last: string; amount: number;
};
export type Day = { date: string; label: string; stories: Story[]; count: number; byChannel: Partial<Record<Channel, number>>; sales: number };

const STATUS_WORD: Record<string, string> = {
  quoted: 'Quoted', accepted: 'Accepted', procuring: 'At the market', procured: 'Bought', packed: 'Packed',
  dispatched: 'On the road', delivered: 'Delivered', cancelled: 'Cancelled',
};
const METHOD: Record<string, string> = { cash: 'Cash', mobile_money: 'Mobile money', card: 'Card', bank: 'Bank', credit: 'On credit', cash_on_delivery: 'Cash on delivery' };

const money = (value: unknown) => `TZS ${Math.round(Number(value) || 0).toLocaleString('en-US')}`;
const str = (value: unknown) => (typeof value === 'string' && value ? value : '');

export function channelOf(entry: Pick<AuditEntry, 'action' | 'detail' | 'channel'>): Channel {
  if (entry.channel) return entry.channel;
  const fixed = str(entry.detail?.channel);
  if (['online', 'store', 'office', 'market', 'road'].includes(fixed)) return fixed as Channel;
  const action = entry.action;
  if (action.startsWith('online.')) return 'online';
  if (action.startsWith('pos.') || action.startsWith('activity.')) return 'store';
  if (/^(batch|price|item)\./.test(action)) return 'market';
  if (['quote.packed', 'quote.dispatched', 'quote.delivered', 'quote.location'].includes(action)) return 'road';
  if (action.startsWith('quote.') || action.startsWith('intake.')) return 'office';
  return 'system';
}

/** One readable sentence for an entry. The person's name is shown beside it, so it is left out here. */
export function sentence(entry: Pick<AuditEntry, 'action' | 'detail'>): string {
  const d = entry.detail ?? {};
  switch (entry.action) {
    case 'online.placed': return `Order placed online · ${money(d.total)}${d.payment ? ` · ${METHOD[str(d.payment)] ?? str(d.payment)}` : ''}`;
    case 'online.status': return `${STATUS_WORD[str(d.to)] ?? str(d.to)} in the admin panel${d.from ? ` (was ${(STATUS_WORD[str(d.from)] ?? str(d.from)).toLowerCase()})` : ''}`;
    case 'quote.create': return `Quotation written · ${money(d.subtotal)}${Number(d.lines) ? ` · ${d.lines} items` : ''}`;
    case 'quote.create_accepted': return `Order taken · ${money(d.subtotal)}${Number(d.lines) ? ` · ${d.lines} items` : ''}`;
    case 'quote.accepted': return 'Customer agreed';
    case 'quote.cancelled': return 'Cancelled';
    case 'quote.items_removed': {
      const items = Array.isArray(d.items) ? (d.items as { name?: string }[]).map((item) => item?.name).filter(Boolean) : [];
      return `Removed ${items.length ? items.join(', ') : 'items'} from the order${d.reason ? ` (${str(d.reason)})` : ''}`;
    }
    case 'quote.packed': return 'Packed';
    case 'quote.dispatched': return 'Out for delivery';
    case 'quote.delivered': return 'Delivered';
    case 'quote.location': return d.pinned ? 'Map pin set for the driver' : 'Map pin removed';
    case 'quote.message': return 'Message written to the customer';
    case 'pos.sale': return `Sold ${Number(d.items) || 0} item${Number(d.items) === 1 ? '' : 's'} · ${money(d.total)} · ${METHOD[str(d.payment)] ?? 'Cash'}${d.customer ? ` · ${str(d.customer)}` : ''}`;
    case 'activity.cash_in': return `Cash in ${money(d.amount)}${d.note ? `: ${str(d.note)}` : ''}`;
    case 'activity.cash_out': return `Cash out ${money(d.amount)}${d.note ? `: ${str(d.note)}` : ''}`;
    case 'activity.expense': return `Expense ${money(d.amount)}${d.note ? `: ${str(d.note)}` : ''}`;
    case 'activity.stock_in': return `Stock received${d.note ? `: ${str(d.note)}` : ''}`;
    case 'activity.wastage': return `Wastage${d.note ? `: ${str(d.note)}` : ''}`;
    case 'activity.note': return str(d.note) || 'Note';
    case 'intake.read': return `Read a ${d.source === 'image' ? 'photo' : 'message'} with Smart intake · ${Number(d.lines) || 0} items found`;
    case 'batch.start': return `Market run started · ${Number(d.items) || 0} items for ${Number(d.quotes) || 0} orders`;
    case 'price.set': {
      const changes = Array.isArray(d.changes) ? (d.changes as { item?: string }[]) : [];
      const names = changes.map((change) => change.item).filter(Boolean) as string[];
      return `Prices entered${names.length ? `: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}` : ''}`;
    }
    case 'price.approve': return `Low-margin price approved${d.item ? ` for ${str(d.item)}` : ''}${d.reason ? `: ${str(d.reason)}` : ''}`;
    case 'item.procured': return `Bought ${str(d.item) || 'an item'}${d.price != null ? ` at ${money(d.price)}` : ''}`;
    case 'item.unprocured': return `Unmarked ${str(d.item) || 'an item'}`;
    case 'batch.split': return `Split into ${Number(d.slips) || 0} packing slips`;
    case 'mall.create': return `Opened ${str(d.name) || 'a new mall'}`;
    case 'mall.update': case 'hub.update': return 'Mall settings changed';
    case 'settings.primary_mall': return 'Primary mall changed';
    default: return entry.action.replace(/[._]/g, ' ');
  }
}

/** Which story an entry belongs to, and what to call it. */
export function storyOf(entry: AuditEntry): { key: string; kind: StoryKind; title: string } {
  const d = entry.detail ?? {};
  if (entry.action === 'pos.sale') return { key: 'sales', kind: 'sale', title: 'Point of sale' };
  if (entry.action.startsWith('activity.')) return { key: 'floor', kind: 'floor', title: 'Store floor' };
  if (entry.action === 'intake.read') return { key: 'intake', kind: 'intake', title: 'Smart intake' };
  if (entry.entity === 'quote') {
    const code = str(d.code);
    const order = str(d.order);
    return { key: `quote:${entry.entity_id}`, kind: 'order', title: code ? `${code}${order ? ` · online ${order}` : ''}` : 'Order' };
  }
  if (entry.entity === 'batch') return { key: `run:${entry.entity_id}`, kind: 'run', title: 'Market run' };
  if (entry.entity === 'batch_item') return { key: `run:${str(d.batch) || entry.entity_id}`, kind: 'run', title: 'Market run' };
  return { key: 'setup', kind: 'setup', title: 'Office setup' };
}

const AMOUNT_ACTIONS = new Set(['pos.sale', 'online.placed', 'quote.create', 'quote.create_accepted']);

/** The Tanzania calendar day of a timestamp. */
export const tzDay = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3_600_000).toISOString().slice(0, 10);

export function dayLabel(date: string, today: string) {
  const diff = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
  const long = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return diff === 0 ? `Today · ${long}` : diff === 1 ? `Yesterday · ${long}` : long;
}

/** Groups entries (newest first) into days, and each day into stories ordered by their latest step. */
export function groupTrail(entries: AuditEntry[], today: string): Day[] {
  const days = new Map<string, Day & { index: Map<string, Story> }>();
  const sorted = [...entries].sort((a, b) => b.id - a.id);
  for (const entry of sorted) {
    const date = tzDay(entry.at);
    let day = days.get(date);
    if (!day) {
      day = { date, label: dayLabel(date, today), stories: [], count: 0, byChannel: {}, sales: 0, index: new Map() };
      days.set(date, day);
    }
    const channel = channelOf(entry);
    day.count += 1;
    day.byChannel[channel] = (day.byChannel[channel] ?? 0) + 1;
    if (entry.action === 'pos.sale') day.sales += Number(entry.detail?.total) || 0;
    const { key, kind, title } = storyOf(entry);
    let story = day.index.get(key);
    if (!story) {
      story = { key, kind, title, channels: [], people: [], steps: [], last: entry.at, amount: 0 };
      day.index.set(key, story);
      day.stories.push(story);
    }
    story.steps.push(entry);
    if (!story.channels.includes(channel)) story.channels.push(channel);
    if (!story.people.includes(entry.actor_name)) story.people.push(entry.actor_name);
    if (AMOUNT_ACTIONS.has(entry.action)) story.amount += Number(entry.detail?.total ?? entry.detail?.subtotal) || 0;
  }
  return [...days.values()].map(({ index: _index, ...day }) => day);
}

/** Entries matching a channel and a free-text search (person, code, item, note). */
export function filterTrail(entries: AuditEntry[], channel: Channel | 'all', query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    if (channel !== 'all' && channelOf(entry) !== channel) return false;
    if (!words.length) return true;
    const text = `${entry.actor_name} ${sentence(entry)} ${str(entry.detail?.code)} ${str(entry.detail?.order)}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
