export type DailyDeliveryWindow = 'morning' | 'evening';

export function tanzaniaHour(now = new Date(), timeZone = 'Africa/Dar_es_Salaam'): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  return Number.isFinite(hour) ? hour : 0;
}

export function isDailyDeliveryWindowAvailable(
  window: DailyDeliveryWindow,
  now = new Date(),
): boolean {
  const hour = tanzaniaHour(now);
  if (window === 'morning') return true;
  return hour < 18;
}

/** Custom-time delivery runs from 07:00 to 19:00 Tanzania time (UTC+3, no daylight saving). */
export const CUSTOM_DELIVERY_HOURS = { start: 7, end: 19 } as const;
const TANZANIA_OFFSET_MS = 3 * 60 * 60 * 1000;

/**
 * Why a requested custom delivery time cannot be offered, or null when it can.
 * The slot must start on the hour or half hour, between 07:00 and 18:30, at least two hours
 * from now and within the next seven days.
 */
export function customSlotProblem(requested: string | undefined, now = new Date()): string | null {
  if (!requested) return 'Choose the time you want your custom delivery.';
  const at = new Date(requested);
  if (Number.isNaN(at.getTime())) return 'Choose a valid delivery time.';
  const local = new Date(at.getTime() + TANZANIA_OFFSET_MS);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  if (local.getUTCMinutes() % 30 !== 0 || local.getUTCSeconds() !== 0) return 'Choose a time on the hour or half hour.';
  if (minutes < CUSTOM_DELIVERY_HOURS.start * 60 || minutes > CUSTOM_DELIVERY_HOURS.end * 60 - 30) {
    return 'Custom delivery runs from 07:00 to 19:00. For any other hour, choose emergency delivery.';
  }
  if (at.getTime() < now.getTime() + 2 * 60 * 60 * 1000) return 'Choose a time at least two hours from now.';
  if (at.getTime() > now.getTime() + 7 * 24 * 60 * 60 * 1000) return 'Choose a time within the next seven days.';
  return null;
}

/** How soon an emergency delivery may be booked for a set time: the rider still needs the packing time. */
export const EMERGENCY_MIN_LEAD_MINUTES = 60;

/**
 * Emergency delivery goes as soon as the order is packed unless the shopper picks a time.
 * A picked time may be any hour of the day, on the hour or half hour, at least an hour away
 * and within the next seven days. Null means the time is fine (or none was given).
 */
export function emergencySlotProblem(requested: string | undefined, now = new Date()): string | null {
  if (!requested) return null;
  const at = new Date(requested);
  if (Number.isNaN(at.getTime())) return 'Choose a valid delivery time.';
  const local = new Date(at.getTime() + TANZANIA_OFFSET_MS);
  if (local.getUTCMinutes() % 30 !== 0 || local.getUTCSeconds() !== 0) return 'Choose a time on the hour or half hour.';
  if (at.getTime() < now.getTime() + EMERGENCY_MIN_LEAD_MINUTES * 60 * 1000) {
    return 'Choose a time at least an hour from now, or leave it empty for as soon as possible.';
  }
  if (at.getTime() > now.getTime() + 7 * 24 * 60 * 60 * 1000) return 'Choose a time within the next seven days.';
  return null;
}
