/**
 * Online pricing, as the admin edits it. The backend (backend/src/pricing.ts) and the database
 * (public.online_unit_price) decide the real prices; this copy only explains them on screen.
 */
export type OnlinePricing = {
  markup: { enabled: boolean; percent: number };
  round: { enabled: boolean; to: 50 | 100 | 500 | 1000 };
  season: { enabled: boolean; percent: number; categories: Record<string, number>; note: string };
  offer: { enabled: boolean; percent: number; label: string; categories: string[]; starts_at: string | null; ends_at: string | null };
};

export const DEFAULT_PRICING: OnlinePricing = {
  markup: { enabled: true, percent: 10 },
  round: { enabled: true, to: 100 },
  season: { enabled: false, percent: 0, categories: {}, note: '' },
  offer: { enabled: false, percent: 0, label: '', categories: [], starts_at: null, ends_at: null },
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function offerRunning(pricing: OnlinePricing, category: string | null, now = Date.now()) {
  const { offer } = pricing;
  if (!offer.enabled || offer.percent <= 0) return false;
  if (offer.starts_at && Date.parse(offer.starts_at) > now) return false;
  if (offer.ends_at && Date.parse(offer.ends_at) <= now) return false;
  return offer.categories.length === 0 || offer.categories.includes(category ?? '');
}

export function pricingParts(pricing: OnlinePricing, category: string | null, now = Date.now()) {
  return {
    markup: pricing.markup.enabled ? clamp(pricing.markup.percent, 0, 100) : 0,
    season: pricing.season.enabled ? clamp(pricing.season.percent + (pricing.season.categories[category ?? ''] ?? 0), -50, 200) : 0,
    offer: offerRunning(pricing, category, now) ? clamp(pricing.offer.percent, 0, 90) : 0,
  };
}

/** Whole-number arithmetic (tenths of a percent), like the server, so the example is exact. */
export function onlinePrice(store: number, pricing: OnlinePricing, category: string | null = null, now = Date.now()) {
  const { markup, season, offer } = pricingParts(pricing, category, now);
  const top = Math.round(store) * (1000 + Math.round(markup * 10)) * (1000 + Math.round(season * 10)) * (1000 - Math.round(offer * 10));
  if (pricing.round.enabled) return Math.max(pricing.round.to, Math.ceil(top / (1e9 * pricing.round.to)) * pricing.round.to);
  return Math.max(1, Math.round(top / 1e9));
}

/** The steps from store price to online price, for the worked example. */
export function priceSteps(store: number, pricing: OnlinePricing, category: string | null = null) {
  const { markup, season, offer } = pricingParts(pricing, category);
  let running = store;
  const steps: { label: string; value: number }[] = [{ label: 'Store price', value: store }];
  if (markup) { running = running * (1 + markup / 100); steps.push({ label: `Online markup +${markup}%`, value: running }); }
  if (season) { running = running * (1 + season / 100); steps.push({ label: `Market adjustment ${season > 0 ? '+' : ''}${season}%`, value: running }); }
  if (offer) { running = running * (1 - offer / 100); steps.push({ label: `Offer -${offer}%`, value: running }); }
  const final = onlinePrice(store, pricing, category);
  if (pricing.round.enabled) steps.push({ label: `Rounded up to the next ${pricing.round.to}`, value: final });
  return { steps, final };
}
