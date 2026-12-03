/** Shared-session cookie used across www.saplaya.org and app.saplaya.org. */
export const SESSION_COOKIE = '__Secure-saplaya_sid';
/** Local/preview fallback: __Secure- cookies need HTTPS, so plain-HTTP dev uses another name. */
export const DEV_SESSION_COOKIE = 'saplaya_sid';

/** Only share the cookie across subdomains on the real saplaya.org hosts. */
export function sessionCookieDomain(host: string | null | undefined) {
  const bare = (host ?? '').split(',')[0].trim().replace(/:\d+$/, '').toLowerCase();
  return bare === 'saplaya.org' || bare.endsWith('.saplaya.org') ? '.saplaya.org' : undefined;
}

export function sessionCookieName(secure: boolean) {
  return secure ? SESSION_COOKIE : DEV_SESSION_COOKIE;
}

/** Non-secret, JS-readable hint so pages only try a session handoff when one may exist. */
export const SIGNED_IN_HINT_COOKIE = 'saplaya_signed_in';
