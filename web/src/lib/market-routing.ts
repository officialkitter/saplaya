/** Internal folder that holds the Market app's pages (served at the root of app.saplaya.org). */
export const MARKET_PREFIX = '/m';

/** Paths on app.saplaya.org that are shared with the main site and must not be rewritten. */
const SHARED_PREFIXES = [
  '/_next', '/api', '/__', '/checkout', '/products', '/auth', '/farmers', '/vendors', '/staff', '/login', '/admin',
  '/400', '/401', '/402', '/403', '/408', '/429', '/500', '/502', '/503', '/504', '/server-error', '/robots.txt', '/sitemap.xml', '/manifest',
];

function hasPrefix(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** For a request on app.saplaya.org: the internal path to render, or null to serve as-is. */
export function marketRewritePath(pathname: string): string | null {
  if (hasPrefix(pathname, MARKET_PREFIX)) return null;
  if (SHARED_PREFIXES.some((prefix) => hasPrefix(pathname, prefix))) return null;
  if (/\.[a-z0-9]+$/i.test(pathname)) return null; // public files (icons, service worker)
  return pathname === '/' ? MARKET_PREFIX : `${MARKET_PREFIX}${pathname}`;
}

/** For a request on www: where an internal /m path lives on the app host, or null. */
export function marketRedirectPath(pathname: string): string | null {
  if (!hasPrefix(pathname, MARKET_PREFIX)) return null;
  return pathname.slice(MARKET_PREFIX.length) || '/';
}
