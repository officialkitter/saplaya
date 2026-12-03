/** One place to rename the Market section later. */
export const MARKET_LABEL = { en: 'Market', sw: 'Sokoni' } as const;

export const APP_HOST = 'app.saplaya.org';
export const WWW_ORIGIN = 'https://www.saplaya.org';

/**
 * Absolute link into the Market app. In production this is https://app.saplaya.org/<path>;
 * locally and on preview deployments (no NEXT_PUBLIC_MARKET_ORIGIN) it falls back to the internal /m prefix.
 */
export function marketHref(path: string, params?: Record<string, string | undefined | null>) {
  const clean = path.startsWith('/') ? path : `/${path}`;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) if (value) search.set(key, value);
  const query = search.toString() ? `?${search.toString()}` : '';
  const origin = process.env.NEXT_PUBLIC_MARKET_ORIGIN?.replace(/\/+$/, '');
  return origin ? `${origin}${clean === '/' ? '' : clean}${query}` : `/m${clean === '/' ? '' : clean}${query}`;
}

/** Link back to the public site from inside the Market app. */
export function siteHref(path = '/') {
  const origin = process.env.NEXT_PUBLIC_MARKET_ORIGIN ? WWW_ORIGIN : '';
  return `${origin}${path}`;
}

/** Where a notification opens: stored links are Market paths ("/orders?tab=track"). */
export function notificationHref(link: string | null | undefined) {
  if (link && link.startsWith('/') && !link.startsWith('//')) return marketHref(link);
  return marketHref('/notifications');
}
