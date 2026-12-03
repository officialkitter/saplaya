import { readSharedCookie, removeSharedCookie, writeSharedCookie } from './shared-cookies';

/** Path of the page that finishes Google sign-in (served on both www and app; see market-routing). */
export const CUSTOMER_CALLBACK_PATH = '/auth/customer';
const CANONICAL_ORIGIN = 'https://www.saplaya.org';
const SAPLAYA_HOSTS = new Set(['saplaya.org', 'www.saplaya.org', 'app.saplaya.org']);
const GUEST_TOKEN_KEY = 'saplaya-guest-handoff';
const GUEST_TOKEN_TTL_S = 15 * 60;

function isSaplayaHost(host: string) {
  return SAPLAYA_HOSTS.has(host.toLowerCase());
}

/**
 * Where Google sends the customer back. On saplaya.org hosts this is always www (the address
 * allowed in Supabase); the shared cookie carries the session to app.saplaya.org afterwards.
 */
export function customerCallbackUrl(currentHref: string) {
  const current = new URL(currentHref);
  const origin = isSaplayaHost(current.hostname) ? CANONICAL_ORIGIN : current.origin;
  const callback = new URL(CUSTOMER_CALLBACK_PATH, origin);
  callback.searchParams.set('next', current.toString());
  return callback.toString();
}

/** Only returns to Saplaya pages (or this origin); anything else goes home. */
export function safeReturnUrl(next: string | null, currentOrigin: string) {
  if (!next) return '/';
  try {
    const url = new URL(next, currentOrigin);
    if (url.protocol !== 'https:' && url.origin !== currentOrigin) return '/';
    if (url.origin === currentOrigin || isSaplayaHost(url.hostname)) {
      if (url.pathname === CUSTOMER_CALLBACK_PATH) return '/';
      return url.origin === currentOrigin ? `${url.pathname}${url.search}${url.hash}` : url.toString();
    }
  } catch {
    // fall through
  }
  return '/';
}

/**
 * Keeps the guest's access token while they sign in, so their basket, lists and orders can be
 * moved into the account afterwards. Uses the shared cookie so it survives www <-> app hops.
 */
export function rememberGuestToken(token: string) {
  if (writeSharedCookie(GUEST_TOKEN_KEY, token, GUEST_TOKEN_TTL_S)) return;
  try { window.sessionStorage.setItem(GUEST_TOKEN_KEY, token); } catch { /* private mode */ }
}

export function takeRememberedGuestToken(): string | null {
  const shared = readSharedCookie(GUEST_TOKEN_KEY);
  if (shared) return shared;
  try { return window.sessionStorage.getItem(GUEST_TOKEN_KEY); } catch { return null; }
}

export function forgetRememberedGuestToken() {
  removeSharedCookie(GUEST_TOKEN_KEY);
  try { window.sessionStorage.removeItem(GUEST_TOKEN_KEY); } catch { /* private mode */ }
}
