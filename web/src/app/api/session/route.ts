import { NextResponse, type NextRequest } from 'next/server';
import { callSessionApi, clearSessionCookie, readSessionCookie, sameOrigin, setSessionCookie } from '@/lib/session-server';

export const dynamic = 'force-dynamic';

/** Exchange a fresh Firebase ID token for an HttpOnly session cookie shared by www and app. */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await request.json().catch(() => null) as { id_token?: unknown } | null;
  if (typeof body?.id_token !== 'string') return NextResponse.json({ error: 'An ID token is required.' }, { status: 400 });
  const result = await callSessionApi<{ session_cookie: string; max_age_ms: number }>('/auth/web-session', { id_token: body.id_token });
  if (!result.ok || !result.data) return NextResponse.json({ shared: false }, { status: result.status === 401 ? 401 : 200 });
  const response = NextResponse.json({ shared: true });
  setSessionCookie(response, request, result.data.session_cookie, result.data.max_age_ms);
  return response;
}

/** Sign out everywhere: revoke refresh tokens and clear the shared cookie. */
export async function DELETE(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const cookie = readSessionCookie(request);
  if (cookie) await callSessionApi('/auth/web-session/revoke', { session_cookie: cookie });
  const response = NextResponse.json({ signed_out: true });
  clearSessionCookie(response, request);
  return response;
}
