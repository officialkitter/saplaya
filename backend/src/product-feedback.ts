import { Router, type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { clientIp, createRateLimiter, hashIp } from './public-forms.js';

/**
 * Product reviews and "Dukuduku" enquiries.
 * Posts are public at once after spam checks (rate limit, honeypot, no links); staff can hide
 * any post and answer enquiries. Reviews of every farm's listing of the same catalog product
 * are shown together, so a product page is not empty just because a new farm listed it.
 */

type Middleware = (req: Request, res: Response, next: NextFunction) => unknown;
type FeedbackRequest = Request & { userId?: string; isAnonymous?: boolean };

type Deps = {
  db: SupabaseClient;
  /** Sets req.userId when a valid token is sent; never rejects. */
  optionalUser: Middleware;
  /** Staff permission check for moderation routes. */
  requireModerator: Middleware;
  ipSalt?: string;
  limiter?: (key: string) => { allowed: boolean; retryAfter: number };
};

const LINK_PATTERN = /(https?:\/\/|www\.|\.(com|net|org|xyz|ru|info|biz|top)\b)/i;
const uuid = z.string().uuid();

const name = z.string().trim().min(2, 'Enter your name (at least 2 characters).').max(60);
const honeypot = z.string().max(0).optional().or(z.literal(''));

export const reviewInput = z.object({
  name,
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(3, 'Write a few words about the product.').max(1000),
  website: honeypot,
});

export const enquiryInput = z.object({
  name,
  question: z.string().trim().min(3, 'Write your question (at least 3 characters).').max(600),
  website: honeypot,
});

export function containsLink(text: string) {
  return LINK_PATTERN.test(text);
}

/** Average, count and 5→1 star breakdown of visible reviews. */
export function summarizeRatings(ratings: number[]) {
  const breakdown = [0, 0, 0, 0, 0];
  let sum = 0;
  for (const rating of ratings) {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) continue;
    breakdown[5 - rating] += 1;
    sum += rating;
  }
  const count = breakdown.reduce((total, value) => total + value, 0);
  return { average: count ? Math.round((sum / count) * 10) / 10 : 0, count, breakdown };
}

/** First name plus initial, so full names are never shown publicly. */
export function publicAuthor(authorName: string) {
  const parts = authorName.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Customer';
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
}

export function createProductFeedbackRouter({ db, optionalUser, requireModerator, ipSalt = 'saplaya', limiter }: Deps) {
  const router = Router();
  const allow = limiter ?? createRateLimiter({ windowMs: 10 * 60 * 1000, perKey: 5, global: 300 });

  /** The listing plus the ids of every listing of the same catalog product. */
  async function productScope(productId: string) {
    const { data: product, error } = await db.from('products').select('id, name, catalog_product_id, active').eq('id', productId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!product) return null;
    let ids = [product.id as string];
    if (product.catalog_product_id) {
      const { data: siblings, error: siblingError } = await db.from('products').select('id').eq('catalog_product_id', product.catalog_product_id).limit(200);
      if (siblingError) throw new Error(siblingError.message);
      ids = [...new Set([...ids, ...(siblings ?? []).map((row) => row.id as string)])];
    }
    return { product, ids };
  }

  router.get('/products/:id/feedback', async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    if (!id.success) return res.status(404).json({ error: 'Product not found.' });
    try {
      const scope = await productScope(id.data);
      if (!scope) return res.status(404).json({ error: 'Product not found.' });
      const [reviews, ratings, enquiries] = await Promise.all([
        db.from('product_reviews').select('id, author_name, rating, body, created_at').in('product_id', scope.ids).eq('hidden', false).order('created_at', { ascending: false }).limit(30),
        db.from('product_reviews').select('rating').in('product_id', scope.ids).eq('hidden', false).limit(5000),
        db.from('product_enquiries').select('id, author_name, question, answer, answered_at, created_at').in('product_id', scope.ids).eq('hidden', false).order('created_at', { ascending: false }).limit(30),
      ]);
      const failed = reviews.error ?? ratings.error ?? enquiries.error;
      if (failed) {
        console.error('Could not load product feedback:', failed.message);
        return res.status(503).json({ error: 'Reviews are temporarily unavailable.' });
      }
      res.setHeader('Cache-Control', 'public, max-age=30');
      return res.json({
        summary: summarizeRatings((ratings.data ?? []).map((row) => Number(row.rating))),
        reviews: (reviews.data ?? []).map((row) => ({ ...row, author_name: publicAuthor(row.author_name) })),
        enquiries: (enquiries.data ?? []).map((row) => ({ ...row, author_name: publicAuthor(row.author_name) })),
      });
    } catch (error) {
      console.error('Could not load product feedback:', error instanceof Error ? error.message : error);
      return res.status(503).json({ error: 'Reviews are temporarily unavailable.' });
    }
  });

  /** Average rating per listing, for cards and the featured list. */
  router.get('/products-ratings', async (req, res) => {
    const ids = String(req.query.ids ?? '').split(',').map((value) => value.trim()).filter((value) => uuid.safeParse(value).success).slice(0, 60);
    if (!ids.length) return res.json({ ratings: {} });
    const { data, error } = await db.from('product_reviews').select('product_id, rating').in('product_id', ids).eq('hidden', false).limit(10000);
    if (error) return res.status(503).json({ error: 'Ratings are temporarily unavailable.' });
    const grouped = new Map<string, number[]>();
    for (const row of data ?? []) grouped.set(row.product_id, [...(grouped.get(row.product_id) ?? []), Number(row.rating)]);
    const ratings: Record<string, { average: number; count: number }> = {};
    for (const [productId, values] of grouped) {
      const { average, count } = summarizeRatings(values);
      ratings[productId] = { average, count };
    }
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.json({ ratings });
  });

  /** Latest visible reviews across the Market, for the moving review strip. */
  router.get('/reviews/recent', async (_req, res) => {
    const { data, error } = await db
      .from('product_reviews')
      .select('id, product_id, author_name, rating, body, created_at, products(name)')
      .eq('hidden', false)
      .gte('rating', 3)
      .order('created_at', { ascending: false })
      .limit(16);
    if (error) return res.status(503).json({ error: 'Reviews are temporarily unavailable.' });
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.json({
      reviews: (data ?? []).map((row) => {
        const relation = (row as { products?: { name?: string } | { name?: string }[] }).products;
        const product = Array.isArray(relation) ? relation[0] : relation;
        return {
          id: row.id, product_id: row.product_id, product_name: product?.name ?? '', author_name: publicAuthor(row.author_name),
          rating: row.rating, body: row.body, created_at: row.created_at,
        };
      }),
    });
  });

  const guard = (req: Request, res: Response) => {
    const verdict = allow(hashIp(clientIp(req), ipSalt));
    if (!verdict.allowed) {
      res.setHeader('Retry-After', String(verdict.retryAfter));
      res.status(429).json({ error: 'Please wait a few minutes before posting again.' });
      return false;
    }
    return true;
  };

  router.post('/products/:id/reviews', optionalUser, async (req: FeedbackRequest, res) => {
    const id = uuid.safeParse(req.params.id);
    if (!id.success) return res.status(404).json({ error: 'Product not found.' });
    const parsed = reviewInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check your review and try again.' });
    if (parsed.data.website) return res.status(201).json({ ok: true }); // bot: accept silently, store nothing
    if (containsLink(parsed.data.body) || containsLink(parsed.data.name)) return res.status(400).json({ error: 'Please remove links from your review.' });
    if (!guard(req, res)) return undefined;
    try {
      const scope = await productScope(id.data);
      if (!scope) return res.status(404).json({ error: 'Product not found.' });
      const { data, error } = await db.from('product_reviews').insert({
        product_id: scope.product.id,
        catalog_product_id: scope.product.catalog_product_id ?? null,
        customer_id: req.userId ?? null,
        author_name: parsed.data.name,
        rating: parsed.data.rating,
        body: parsed.data.body,
        ip_hash: hashIp(clientIp(req), ipSalt),
      }).select('id, author_name, rating, body, created_at').single();
      if (error) throw new Error(error.message);
      return res.status(201).json({ review: { ...data, author_name: publicAuthor(data.author_name) } });
    } catch (error) {
      console.error('Could not save review:', error instanceof Error ? error.message : error);
      return res.status(503).json({ error: 'Your review could not be saved. Please try again.' });
    }
  });

  router.post('/products/:id/enquiries', optionalUser, async (req: FeedbackRequest, res) => {
    const id = uuid.safeParse(req.params.id);
    if (!id.success) return res.status(404).json({ error: 'Product not found.' });
    const parsed = enquiryInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check your question and try again.' });
    if (parsed.data.website) return res.status(201).json({ ok: true });
    if (containsLink(parsed.data.question) || containsLink(parsed.data.name)) return res.status(400).json({ error: 'Please remove links from your question.' });
    if (!guard(req, res)) return undefined;
    try {
      const scope = await productScope(id.data);
      if (!scope) return res.status(404).json({ error: 'Product not found.' });
      const { data, error } = await db.from('product_enquiries').insert({
        product_id: scope.product.id,
        catalog_product_id: scope.product.catalog_product_id ?? null,
        customer_id: req.userId ?? null,
        author_name: parsed.data.name,
        question: parsed.data.question,
        ip_hash: hashIp(clientIp(req), ipSalt),
      }).select('id, author_name, question, answer, answered_at, created_at').single();
      if (error) throw new Error(error.message);
      return res.status(201).json({ enquiry: { ...data, author_name: publicAuthor(data.author_name) } });
    } catch (error) {
      console.error('Could not save enquiry:', error instanceof Error ? error.message : error);
      return res.status(503).json({ error: 'Your question could not be sent. Please try again.' });
    }
  });

  // ---------------------------------------------------------------- staff moderation
  const kind = z.enum(['reviews', 'enquiries']);
  const table = (value: 'reviews' | 'enquiries') => (value === 'reviews' ? 'product_reviews' : 'product_enquiries');

  router.get('/admin/feedback/:kind', requireModerator, async (req, res) => {
    const parsedKind = kind.safeParse(req.params.kind);
    if (!parsedKind.success) return res.status(404).json({ error: 'Unknown feedback type.' });
    const columns = parsedKind.data === 'reviews'
      ? 'id, product_id, author_name, rating, body, hidden, created_at, products(name)'
      : 'id, product_id, author_name, question, answer, answered_at, hidden, created_at, products(name)';
    let query = db.from(table(parsedKind.data)).select(columns).order('created_at', { ascending: false }).limit(200);
    if (req.query.unanswered === 'true' && parsedKind.data === 'enquiries') query = query.is('answer', null);
    const { data, error } = await query;
    if (error) return res.status(500).json({ error: 'Could not load feedback.' });
    return res.json({ items: data ?? [] });
  });

  const moderation = z.object({
    hidden: z.boolean().optional(),
    answer: z.string().trim().min(1).max(1000).nullable().optional(),
  }).refine((value) => value.hidden !== undefined || value.answer !== undefined, { message: 'Nothing to change.' });

  router.patch('/admin/feedback/:kind/:id', requireModerator, async (req: FeedbackRequest, res) => {
    const parsedKind = kind.safeParse(req.params.kind);
    const id = uuid.safeParse(req.params.id);
    const parsed = moderation.safeParse(req.body);
    if (!parsedKind.success || !id.success) return res.status(404).json({ error: 'Not found.' });
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid change.' });
    if (parsed.data.answer !== undefined && parsedKind.data !== 'enquiries') return res.status(400).json({ error: 'Only enquiries can be answered.' });
    const update: Record<string, unknown> = {};
    if (parsed.data.hidden !== undefined) update.hidden = parsed.data.hidden;
    if (parsed.data.answer !== undefined) {
      update.answer = parsed.data.answer;
      update.answered_at = parsed.data.answer ? new Date().toISOString() : null;
      update.answered_by = parsed.data.answer ? req.userId ?? null : null;
    }
    const { data, error } = await db.from(table(parsedKind.data)).update(update).eq('id', id.data).select('id').maybeSingle();
    if (error) return res.status(500).json({ error: 'Could not save the change.' });
    if (!data) return res.status(404).json({ error: 'Not found.' });
    return res.json({ ok: true });
  });

  return router;
}
