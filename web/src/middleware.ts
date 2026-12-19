import { NextRequest, NextResponse } from 'next/server';
import { errorPageStatus } from '@/lib/error-status';
import { marketRedirectPath, marketRewritePath } from '@/lib/market-routing';

const CANONICAL_HOST = 'www.saplaya.org';
const OFFICIAL_HOSTS = new Set(['saplaya.org', CANONICAL_HOST]);
const MARKET_HOST = 'app.saplaya.org';

function withSecurityHeaders(response: NextResponse) {
  response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(self), payment=(self)');
  response.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  // Only Saplaya may frame Saplaya (the Pesapal step returns into our own frame); blocks clickjacking.
  response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  response.headers.set('Content-Security-Policy', "frame-ancestors 'self'; base-uri 'self'; object-src 'none'");
  return response;
}

/** app.saplaya.org: serve the Market app (internal /m folder) at the root; shared routes pass through. */
function marketHost(request: NextRequest, protocol: string) {
  if (protocol === 'http') {
    const secureUrl = request.nextUrl.clone();
    secureUrl.protocol = 'https:';
    secureUrl.hostname = MARKET_HOST;
    secureUrl.port = '';
    return NextResponse.redirect(secureUrl, 301);
  }
  const target = marketRewritePath(request.nextUrl.pathname);
  if (!target) return withSecurityHeaders(NextResponse.next());
  const url = request.nextUrl.clone();
  url.pathname = target;
  return withSecurityHeaders(NextResponse.rewrite(url));
}

function route(request: NextRequest) {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0].trim();
  const host = (forwardedHost ?? request.nextUrl.host).replace(/:\d+$/, '').toLowerCase();
  const forwardedProtocol = request.headers.get('x-forwarded-proto')?.split(',')[0].trim().toLowerCase();
  const protocol = forwardedProtocol ?? request.nextUrl.protocol.replace(/:$/, '').toLowerCase();

  if (host === MARKET_HOST) return marketHost(request, protocol);
  if (!OFFICIAL_HOSTS.has(host)) return NextResponse.next();

  // Once the Market is live on app.saplaya.org, send internal /m links there. Until then /m serves on www.
  const marketPath = process.env.NEXT_PUBLIC_MARKET_ORIGIN ? marketRedirectPath(request.nextUrl.pathname) : null;
  if (marketPath) {
    const url = new URL(`https://${MARKET_HOST}${marketPath}`);
    url.search = request.nextUrl.search;
    return NextResponse.redirect(url, 308);
  }

  if (host === CANONICAL_HOST && protocol === 'https') {
    return withSecurityHeaders(NextResponse.next());
  }

  if (host === 'saplaya.org') {
    const canonicalUrl = request.nextUrl.clone();
    canonicalUrl.protocol = 'https:';
    canonicalUrl.hostname = CANONICAL_HOST;
    canonicalUrl.port = '';
    return NextResponse.redirect(canonicalUrl, 301);
  }
  return NextResponse.next();
}

/** Runs the host routing, then gives error pages their real status code. */
export function middleware(request: NextRequest) {
  const response = route(request);
  const status = errorPageStatus(request.nextUrl.pathname);
  if (!status || response.headers.get('x-middleware-next') !== '1') return response;
  const withStatus = NextResponse.rewrite(request.nextUrl, { status });
  response.headers.forEach((value, key) => {
    if (!key.startsWith('x-middleware-')) withStatus.headers.set(key, value);
  });
  withStatus.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return withStatus;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
