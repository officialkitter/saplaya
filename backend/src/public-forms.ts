import { Router, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { z } from 'zod';

/** Client IP: the rightmost X-Forwarded-For entry is the one our proxy appended. */
export function clientIp(req: Pick<Request, 'headers' | 'socket'>) {
  const forwarded = req.headers['x-forwarded-for'];
  const value = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
  const last = value?.split(',').map((part) => part.trim()).filter(Boolean).at(-1);
  return last ?? req.socket?.remoteAddress ?? 'unknown';
}

export function hashIp(ip: string, salt: string) {
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex').slice(0, 32);
}

/** Fixed-window limiter per key plus a global ceiling, kept in memory. */
export function createRateLimiter({ windowMs, perKey, global, now = Date.now }: { windowMs: number; perKey: number; global: number; now?: () => number }) {
  const hits = new Map<string, { count: number; start: number }>();
  let total = { count: 0, start: now() };
  return (key: string) => {
    const at = now();
    if (at - total.start >= windowMs) total = { count: 0, start: at };
    const entry = hits.get(key);
    const current = entry && at - entry.start < windowMs ? entry : { count: 0, start: at };
    if (current.count >= perKey || total.count >= global) {
      return { allowed: false, retryAfter: Math.ceil((current.start + windowMs - at) / 1000) };
    }
    current.count += 1;
    total.count += 1;
    hits.set(key, current);
    if (hits.size > 10_000) {
      for (const [candidate, value] of hits) if (at - value.start >= windowMs) hits.delete(candidate);
    }
    return { allowed: true, retryAfter: 0 };
  };
}

const optionalText = (max: number) => z.string().trim().max(max).optional().transform((value) => value || undefined);

export const contactInput = z.object({
  name: z.string().trim().min(2).max(80),
  email: optionalText(200).pipe(z.string().email().optional()),
  phone: optionalText(16).pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, 'Use an international number, e.g. +255…').optional()),
  topic: z.enum(['order', 'delivery', 'wholesale', 'farmer', 'account', 'other']),
  order_ref: optionalText(40),
  message: z.string().trim().min(10).max(3000),
  source: z.enum(['www', 'app']).default('www'),
  /** Honeypot: real people never see or fill this field. */
  website: z.string().max(200).optional(),
}).refine((value) => value.email || value.phone, { message: 'Add an email or phone number so we can reply.', path: ['email'] });

type Deps = {
  db: SupabaseClient;
  /** Optional: resolves a signed-in customer from the Authorization header, without requiring one. */
  optionalUserId?: (req: Request) => Promise<string | null>;
  ipSalt?: string;
  limiter?: ReturnType<typeof createRateLimiter>;
};

export function createPublicFormsRouter({ db, optionalUserId, ipSalt = 'saplaya', limiter }: Deps) {
  const router = Router();
  const contactLimiter = limiter ?? createRateLimiter({ windowMs: 10 * 60 * 1000, perKey: 5, global: 300 });

  router.post('/contact', async (req: Request, res: Response) => {
    const ip = clientIp(req);
    const limit = contactLimiter(`contact:${ip}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfter));
      return res.status(429).json({ error: 'You’ve sent several messages already. Please try again in a few minutes.' });
    }
    const parsed = contactInput.safeParse(req.body);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return res.status(400).json({ error: first?.message ?? 'Check the form and try again.', field: first?.path.join('.') });
    }
    // Bots fill the honeypot; pretend success so they move on.
    if (parsed.data.website) return res.status(201).json({ received: true });
    const customerId = optionalUserId ? await optionalUserId(req).catch(() => null) : null;
    const { website: _honeypot, ...message } = parsed.data;
    const { error } = await db.from('contact_messages').insert({
      ...message,
      email: message.email ?? null,
      phone: message.phone ?? null,
      order_ref: message.order_ref ?? null,
      customer_id: customerId,
      ip_hash: hashIp(ip, ipSalt),
      user_agent: String(req.headers['user-agent'] ?? '').slice(0, 300) || null,
    });
    if (error) {
      console.error('Could not save a contact message:', error.message);
      return res.status(500).json({ error: 'We could not send your message. Please try again.' });
    }
    return res.status(201).json({ received: true });
  });

  return router;
}
