export type DailyDeliveryWindow = 'morning' | 'evening';

const TIME_ZONE = 'Africa/Dar_es_Salaam';

export function tanzaniaHour(now = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  return Number.isFinite(hour) ? hour : 0;
}

export function availableDailyDeliveryWindows(now = new Date(), includeTomorrow = true): DailyDeliveryWindow[] {
  const hour = tanzaniaHour(now);
  const windows: DailyDeliveryWindow[] = [];
  if (hour < 10) windows.push('morning');
  if (hour < 18) windows.push('evening');
  if (includeTomorrow && hour >= 10) windows.push('morning');
  return windows;
}

export function dailyDeliveryDay(window: DailyDeliveryWindow, now = new Date()) {
  const hour = tanzaniaHour(now);
  if (window === 'morning') return hour < 10 ? 'Today' : 'Tomorrow';
  return hour < 18 ? 'Today' : 'Tomorrow';
}

/** Custom-time delivery: a half-hour slot between 07:00 and 19:00 Tanzania time (UTC+3). */
export const CUSTOM_DELIVERY_HOURS = { start: 7, end: 19 } as const;
const OFFSET_MS = 3 * 60 * 60 * 1000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export type CustomSlotDay = { key: string; label: string; slots: { iso: string; label: string }[] };

function dayName(date: Date, offset: number) {
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

/** Days with custom slots still open: at least two hours ahead, for the next seven days. */
export function customDeliveryDays(now = new Date(), days = 7): CustomSlotDay[] {
  return slotDays(now, days, CUSTOM_DELIVERY_HOURS.start * 60, CUSTOM_DELIVERY_HOURS.end * 60 - 30, 2 * 60);
}

/** Emergency delivery may be booked for any half hour of the day, at least an hour ahead (the API checks the same). */
export function emergencyDeliveryDays(now = new Date(), days = 7): CustomSlotDay[] {
  return slotDays(now, days, 0, 23 * 60 + 30, 60);
}

/** Quick notes a shopper can tap for the rider; their own words can be added after them. */
export const DELIVERY_MEMOS = ['Call me when you arrive', 'Leave it at the gate', 'Ring the bell', 'Handle with extra care', 'Hand it to me only'] as const;
export const DELIVERY_NOTE_MAX = 300;
export function buildDeliveryNote(memos: readonly string[], text: string) {
  return [...memos, text.trim().replace(/\s+/g, ' ')].filter(Boolean).join('. ').slice(0, DELIVERY_NOTE_MAX);
}

function slotDays(now: Date, days: number, firstMinute: number, lastMinute: number, leadMinutes: number): CustomSlotDay[] {
  const earliest = now.getTime() + leadMinutes * 60 * 1000;
  const local = new Date(now.getTime() + OFFSET_MS);
  const result: CustomSlotDay[] = [];
  for (let offset = 0; offset < days; offset += 1) {
    const y = local.getUTCFullYear();
    const m = local.getUTCMonth();
    const d = local.getUTCDate() + offset;
    const slots: CustomSlotDay['slots'] = [];
    for (let minutes = firstMinute; minutes <= lastMinute; minutes += 30) {
      const at = Date.UTC(y, m, d, 0, minutes) - OFFSET_MS;
      if (at < earliest) continue;
      slots.push({ iso: new Date(at).toISOString(), label: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}` });
    }
    if (!slots.length) continue;
    const date = new Date(Date.UTC(y, m, d));
    result.push({ key: date.toISOString().slice(0, 10), label: dayName(date, offset), slots });
  }
  return result;
}

/** "Today at 14:30" for a requested custom delivery time. */
export function customSlotLabel(iso: string | null | undefined, now = new Date()) {
  if (!iso) return 'Custom time';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return 'Custom time';
  const local = new Date(at.getTime() + OFFSET_MS);
  const today = new Date(now.getTime() + OFFSET_MS);
  const offset = Math.round((Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / 86_400_000);
  const time = `${String(local.getUTCHours()).padStart(2, '0')}:${String(local.getUTCMinutes()).padStart(2, '0')}`;
  return `${dayName(new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate())), offset)} at ${time}`;
}
