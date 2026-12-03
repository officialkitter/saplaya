import { NextResponse, type NextRequest } from 'next/server';
import { callSessionApi, clearSessionCookie, readSessionCookie, sameOrigin } from '@/lib/session-server';

export const dynamic = 'force-dynamic';

/** Turns the shared cookie into a one-time Firebase custom token for this subdomain. */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const cookie = readSessionCookie(request);
  if (!cookie) return NextResponse.json({ custom_token: null });
  const result = await callSessionApi<{ custom_token: string }>('/auth/web-session/handoff', { session_cookie: cookie });
  if (result.ok && result.data) {
    return NextResponse.json({ custom_token: result.data.custom_token }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const response = NextResponse.json({ custom_token: null });
  if (result.status === 401) clearSessionCookie(response, request);
  return response;
}
