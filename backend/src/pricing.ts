/**
 * Store price vs online price.
 *
 * The price an admin enters is the store price: the eOffice, the point of sale and orders the
 * team places for a customer use it unchanged. The website and the app sell at the online
 * price: store price + markup, +/- seasonal adjustment, - offer, rounded UP to a clean step.
 *
 * This must give the same number as public.online_unit_price in the database, which checks
 * every online order line. Both work in whole numbers (tenths of a percent), so they agree.
 */
import { z } from 'zod';

export type OnlinePricing = {
  markup: { enabled: boolean; percent: number };
  round: { enabled: boolean; to: 50 | 100 | 500 | 1000 };
  season: { enabled: boolean; percent: number; categories: Record<string, number>; note: string };
  offer: { enabled: boolean; percent: number; label: string; categories: string[]; starts_at: string | null; ends_at: string | null };
};

export const DEFAULT_ONLINE_PRICING: OnlinePricing = {
  markup: { enabled: true, percent: 10 },
  round: { enabled: true, to: 100 },
  season: { enabled: false, percent: 0, categories: {}, note: '' },
  offer: { enabled: false, percent: 0, label: '', categories: [], starts_at: null, ends_at: null },
};

const oneDecimal = (min: number, max: number) => z.number().finite().min(min).max(max)
  .refine((value) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-9, 'Use at most one decimal place.');

export const onlinePricingSchema = z.object({
  markup: z.object({ enabled: z.boolean(), percent: oneDecimal(0, 100) }),
  round: z.object({ enabled: z.boolean(), to: z.union([z.literal(50), z.literal(100), z.literal(500), z.literal(1000)]) }),
  season: z.object({
    enabled: z.boolean(),
    percent: oneDecimal(-50, 100),
    categories: z.record(z.string().trim().min(1).max(60), oneDecimal(-50, 100)).refine((value) => Object.keys(value).length <= 60, 'Too many categories.'),
    note: z.string().trim().max(200).default(''),
  }),
  offer: z.object({
    enabled: z.boolean(),
    percent: oneDecimal(0, 90),
    label: z.string().trim().max(60).default(''),
    categories: z.array(z.string().trim().min(1).max(60)).max(60).default([]),
    starts_at: z.string().datetime({ offset: true }).nullable().default(null),
    ends_at: z.string().datetime({ offset: true }).nullable().default(null),
  }).refine((offer) => !offer.starts_at || !offer.ends_at || Date.parse(offer.ends_at) > Date.parse(offer.starts_at), {
    message: 'The offer must end after it starts.', path: ['ends_at'],
  }),
});

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const num = (value: unknown, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

/** Reads whatever is stored, falling back to the defaults field by field. */
export function onlinePricingFrom(raw: unknown): OnlinePricing {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const step = num(value.round?.to, 100);
  return {
    markup: { enabled: value.markup?.enabled === true, percent: num(value.markup?.percent, 10) },
    round: { enabled: value.round?.enabled !== false, to: ([50, 100, 500, 1000].includes(step) ? step : 100) as OnlinePricing['round']['to'] },
    season: {
      enabled: value.season?.enabled === true,
      percent: num(value.season?.percent),
      categories: Object.fromEntries(Object.entries(value.season?.categories ?? {}).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) as Record<string, number>,
      note: typeof value.season?.note === 'string' ? value.season.note : '',
    },
    offer: {
      enabled: value.offer?.enabled === true,
      percent: num(value.offer?.percent),
      label: typeof value.offer?.label === 'string' ? value.offer.label : '',
      categories: Array.isArray(value.offer?.categories) ? value.offer.categories.filter((c: unknown): c is string => typeof c === 'string') : [],
      starts_at: typeof value.offer?.starts_at === 'string' && value.offer.starts_at ? value.offer.starts_at : null,
      ends_at: typeof value.offer?.ends_at === 'string' && value.offer.ends_at ? value.offer.ends_at : null,
    },
  };
}

/** Whether the offer applies to this category right now. */
export function offerActive(pricing: OnlinePricing, category: string | null | undefined, now = Date.now()) {
  const { offer } = pricing;
  if (!offer.enabled || offer.percent <= 0) return false;
  if (offer.starts_at && Date.parse(offer.starts_at) > now) return false;
  if (offer.ends_at && Date.parse(offer.ends_at) <= now) return false;
  return offer.categories.length === 0 || offer.categories.includes(category ?? '');
}

/** The pieces that make up an online price, for the admin preview and the product card. */
export function onlinePercentages(pricing: OnlinePricing, category: string | null | undefined, now = Date.now()) {
  const markup = pricing.markup.enabled ? clamp(pricing.markup.percent, 0, 100) : 0;
  const season = pricing.season.enabled
    ? clamp(pricing.season.percent + num(pricing.season.categories[category ?? '']), -50, 200)
    : 0;
  const offer = offerActive(pricing, category, now) ? clamp(pricing.offer.percent, 0, 90) : 0;
  return { markup, season, offer };
}

/** Online price of one unit from its store price. Mirrors public.online_unit_price. */
export function onlineUnitPrice(storePrice: number, pricing: OnlinePricing, category?: string | null, now = Date.now()): number {
  const { markup, season, offer } = onlinePercentages(pricing, category, now);
  const tenths = (percent: number) => Math.round(percent * 10);
  // Whole numbers throughout: price x (1000 + 10m) x (1000 + 10s) x (1000 - 10o), over 10^9.
  const top = BigInt(Math.round(storePrice)) * BigInt(1000 + tenths(markup)) * BigInt(1000 + tenths(season)) * BigInt(1000 - tenths(offer));
  const scale = 1_000_000_000n;
  if (pricing.round.enabled) {
    const step = BigInt(pricing.round.to);
    const divisor = scale * step;
    const steps = top <= 0n ? 0n : (top + divisor - 1n) / divisor;
    return Math.max(pricing.round.to, Number(steps * step));
  }
  // Round half up, like Postgres round() on a positive numeric.
  return Math.max(1, Number((top * 2n + scale) / (scale * 2n)));
}

/** Price for a sales channel: the store price for the office, the online price otherwise. */
export function channelPrice(storePrice: number, channel: PriceChannel, pricing: OnlinePricing, category?: string | null, now = Date.now()) {
  return channel === 'office' ? storePrice : onlineUnitPrice(storePrice, pricing, category, now);
}

export type PriceChannel = 'online' | 'office';

/** What the storefront tells shoppers about a running offer (never the markup). */
export function publicOffer(pricing: OnlinePricing, now = Date.now()) {
  if (!offerActive(pricing, null, now) && !(pricing.offer.enabled && pricing.offer.categories.length && offerWindowOpen(pricing, now))) return null;
  return {
    label: pricing.offer.label || `${pricing.offer.percent}% off`,
    percent: pricing.offer.percent,
    categories: pricing.offer.categories,
    ends_at: pricing.offer.ends_at,
  };
}

function offerWindowOpen(pricing: OnlinePricing, now: number) {
  const { offer } = pricing;
  return offer.percent > 0
    && (!offer.starts_at || Date.parse(offer.starts_at) <= now)
    && (!offer.ends_at || Date.parse(offer.ends_at) > now);
}

/** Price before the offer, so a card can show the old price struck through. */
export function priceBeforeOffer(storePrice: number, pricing: OnlinePricing, category?: string | null, now = Date.now()) {
  if (!offerActive(pricing, category, now)) return null;
  const withoutOffer = { ...pricing, offer: { ...pricing.offer, enabled: false } };
  const before = onlineUnitPrice(storePrice, withoutOffer, category, now);
  return before > onlineUnitPrice(storePrice, pricing, category, now) ? before : null;
}
