import type { NextFunction, Request, Response } from 'express';
import { clientIp, createRateLimiter } from './public-forms.js';

/**
 * API-wide protections: response headers that stop framing and sniffing, and per-visitor rate
 * limits. The general limit is far above what a person or the apps use; the strict limits cover
 * sign-in, sign-up, ordering, payments and the AI-backed endpoints, where abuse costs money or data.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.removeHeader('X-Powered-By');
  next();
}

type Rule = { test: (req: Request) => boolean; limit: ReturnType<typeof createRateLimiter>; name: string };

const strict = (patterns: RegExp[], perMinute: number, name: string): Rule => ({
  name,
  test: (req) => req.method === 'POST' && patterns.some((pattern) => pattern.test(req.path)),
  limit: createRateLimiter({ windowMs: 60_000, perKey: perMinute, global: perMinute * 400 }),
});

const RULES: Rule[] = [
  strict([/^\/auth\//, /^\/apply$/, /^\/supplier-applications$/], 10, 'sign-in and sign-up'),
  strict([/^\/orders\/cash$/, /^\/payments\/(initialize|confirm|push\/resend)$/, /^\/admin\/assist\/(orders|payments)\//], 15, 'orders and payments'),
  strict([/^\/eoffice\/intake$/, /\/message$/, /^\/highlights\/plan$/], 20, 'AI requests'),
  strict([/^\/checkout\/quote$/, /^\/admin\/assist\/checkout\/quote$/, /^\/location\/reverse-geocode$/], 60, 'quotes and maps'),
];
const general = createRateLimiter({ windowMs: 60_000, perKey: 600, global: 120_000 });

export function rateLimits(req: Request, res: Response, next: NextFunction) {
  // Payment providers call webhooks from their own servers; their signatures are checked instead.
  if (req.path.includes('-webhook') || req.path === '/health') return next();
  const ip = clientIp(req);
  for (const rule of RULES) {
    if (!rule.test(req)) continue;
    const verdict = rule.limit(`${rule.name}:${ip}`);
    if (!verdict.allowed) {
      res.setHeader('Retry-After', String(verdict.retryAfter));
      return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
    }
  }
  const verdict = general(ip);
  if (!verdict.allowed) {
    res.setHeader('Retry-After', String(verdict.retryAfter));
    return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
  }
  return next();
}
