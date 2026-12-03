import { NextResponse, type NextRequest } from 'next/server';
import { SIGNED_IN_HINT_COOKIE, sessionCookieDomain, sessionCookieName } from './session-cookie';

export function requestIsSecure(request: NextRequest) {
  const forwarded = request.headers.get('x-forwarded-proto')?.split(',')[0].trim();
  return (forwarded ?? request.nextUrl.protocol.replace(/:$/, '')) === 'https';
}

export function requestHost(request: NextRequest) {
  return request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? request.nextUrl.host;
}

/** Calls the API's server-only web-session endpoints with the shared secret. */
export async function callSessionApi<T>(path: string, body: unknown): Promise<{ ok: boolean; status: number; data: T | null }> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  const secret = process.env.WEB_SESSION_SECRET;
  if (!apiUrl || !secret) return { ok: false, status: 503, data: null };
  try {
    const response = await fetch(`${apiUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-saplaya-web-secret': secret },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    return { ok: response.ok, status: response.status, data: response.ok ? await response.json() as T : null };
  } catch {
    return { ok: false, status: 503, data: null };
  }
}

export function readSessionCookie(request: NextRequest) {
  return request.cookies.get(sessionCookieName(requestIsSecure(request)))?.value ?? null;
}

export function setSessionCookie(response: NextResponse, request: NextRequest, value: string, maxAgeMs: number) {
  const secure = requestIsSecure(request);
  response.cookies.set(sessionCookieName(secure), value, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(maxAgeMs / 1000),
    domain: sessionCookieDomain(requestHost(request)),
  });
  response.cookies.set(SIGNED_IN_HINT_COOKIE, '1', {
    httpOnly: false, secure, sameSite: 'lax', path: '/', maxAge: Math.floor(maxAgeMs / 1000), domain: sessionCookieDomain(requestHost(request)),
  });
}

export function clearSessionCookie(response: NextResponse, request: NextRequest) {
  const secure = requestIsSecure(request);
  response.cookies.set(sessionCookieName(secure), '', {
    httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: 0, domain: sessionCookieDomain(requestHost(request)),
  });
  response.cookies.set(SIGNED_IN_HINT_COOKIE, '', { path: '/', maxAge: 0, domain: sessionCookieDomain(requestHost(request)) });
}

/** Same-origin check for state-changing session calls (CSRF defence on top of SameSite=Lax). */
export function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    return originHost === requestHost(request).split(',')[0].trim().toLowerCase();
  } catch {
    return false;
  }
}
