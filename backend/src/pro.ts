import { randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { PaymentProvider } from './payments/providers.js';
import { localDate } from './plans.js';

/**
 * Saplaya Pro: a 30-day pass for the assistant (unlimited messages and voice, the stronger
 * model). Paid once per period through the payment gateway; nothing renews by itself.
 */
export const PRO_DAYS = 30;
export const PRO_REF = /^pro-[0-9a-f-]{36}$/i;

const positiveInt = (raw: string | undefined, fallback: number, min: number, max: number) => {
  const value = Number(raw);
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
};

/** Pro price in TZS for one pass (ASSISTANT_PRO_PRICE_TZS, default 10,000). */
export const proPrice = (env: NodeJS.ProcessEnv = process.env) => positiveInt(env.ASSISTANT_PRO_PRICE_TZS, 10_000, 500, 10_000_000);

/** Free Standard limits per day (ASSISTANT_STANDARD_DAILY_MESSAGES / _VOICE). Pro has none. */
export const standardLimits = (env: NodeJS.ProcessEnv = process.env) => ({
  messages: positiveInt(env.ASSISTANT_STANDARD_DAILY_MESSAGES, 30, 1, 10_000),
  voice: positiveInt(env.ASSISTANT_STANDARD_DAILY_VOICE, 5, 0, 10_000),
  images: positiveInt(env.ASSISTANT_STANDARD_DAILY_PHOTOS, 5, 0, 10_000),
});

export type Usage = { allowed: boolean; messages: number; voice: number };

/** Whether a pass is active for the shopper right now. */
export async function proUntil(db: SupabaseClient, userId: string, now = new Date()): Promise<string | null> {
  const { data, error } = await db.from('assistant_subscriptions').select('current_period_end').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  const end = data?.current_period_end as string | undefined;
  return end && Date.parse(end) > now.getTime() ? end : null;
}

/** Counts one message for today unless it passes a Standard limit. Pro counts but is never limited. */
export async function claimTurn(db: SupabaseClient, userId: string, voice: boolean, pro: boolean, now = new Date(), env = process.env): Promise<Usage> {
  const limits = standardLimits(env);
  const { data, error } = await db.rpc('claim_assistant_turn', {
    p_user: userId,
    p_day: localDate(now),
    p_voice: voice,
    p_message_limit: pro ? null : limits.messages,
    p_voice_limit: pro ? null : limits.voice,
  });
  if (error) throw new Error(error.message);
  const result = data as Partial<Usage> | null;
  return { allowed: result?.allowed === true, messages: Number(result?.messages ?? 0), voice: Number(result?.voice ?? 0) };
}

/** Counts photos for today unless they pass the Standard limit. Pro counts but is never limited. */
export async function claimImages(db: SupabaseClient, userId: string, count: number, pro: boolean, now = new Date(), env = process.env) {
  const limit = pro ? null : standardLimits(env).images;
  const { data, error } = await db.rpc('claim_assistant_images', { p_user: userId, p_day: localDate(now), p_count: count, p_limit: limit });
  if (error) throw new Error(error.message);
  const result = data as { allowed?: boolean; images?: number } | null;
  return { allowed: result?.allowed === true, images: Number(result?.images ?? 0), limit };
}

/** Today's use, for the plan card. */
export async function usageToday(db: SupabaseClient, userId: string, now = new Date()) {
  const { data } = await db.from('assistant_usage').select('messages, voice, images').eq('user_id', userId).eq('day', localDate(now)).maybeSingle();
  return { messages: Number(data?.messages ?? 0), voice: Number(data?.voice ?? 0), images: Number((data as { images?: unknown } | null)?.images ?? 0) };
}

type PaymentRow = { transaction_ref: string; user_id: string; provider: string; gateway_transaction_id: string | null; amount: number; currency: string; status: string };

/**
 * Checks a Pro payment with the provider and, when paid in full, extends the pass once.
 * Returns the payment state.
 */
export async function settleProPayment(db: SupabaseClient, provider: PaymentProvider | undefined, ref: string): Promise<'paid' | 'pending' | 'failed' | 'unknown'> {
  const { data, error } = await db.from('subscription_payments').select('transaction_ref, user_id, provider, gateway_transaction_id, amount, currency, status').eq('transaction_ref', ref).maybeSingle();
  if (error) throw new Error(error.message);
  const payment = data as PaymentRow | null;
  if (!payment?.gateway_transaction_id) return 'unknown';
  if (payment.status === 'paid') return 'paid';
  if (!provider || provider.id !== payment.provider) return 'unknown';
  const verified = await provider.verify(payment.gateway_transaction_id);
  if (verified.reference && verified.reference !== payment.transaction_ref) throw new Error('The payment provider returned another payment.');
  if (verified.state === 'failed') {
    await db.from('subscription_payments').update({ status: 'failed' }).eq('transaction_ref', ref).eq('status', 'pending');
    return 'failed';
  }
  if (verified.state !== 'paid') return 'pending';
  const { error: activateError } = await db.rpc('activate_pro_payment', {
    p_ref: ref,
    p_gateway_id: payment.gateway_transaction_id,
    p_amount: verified.amount ?? null,
    p_currency: verified.currency ?? payment.currency,
  });
  if (activateError) throw new Error(activateError.message);
  const { data: after } = await db.from('subscription_payments').select('status').eq('transaction_ref', ref).maybeSingle();
  if (after?.status !== 'paid') console.error('Pro payment was paid but did not match its amount:', ref);
  return after?.status === 'paid' ? 'paid' : 'pending';
}

type Middleware = (req: Request, res: Response, next: NextFunction) => unknown;
type ProRequest = Request & { userId?: string; isAnonymous?: boolean; authUser?: { email?: string | null; phone?: string | null; user_metadata?: Record<string, unknown> } };

const checkoutInput = z.object({
  phone: z.string().trim().regex(/^\+[1-9]\d{8,14}$/, 'Enter your phone number with the country code.'),
  email: z.string().trim().email().max(200).optional().or(z.literal('')),
  name: z.string().trim().max(100).optional(),
});

export function createProRouter({ db, requireUser, provider, publicApiBase, returnUrl, env = process.env, now = () => new Date() }: {
  db: SupabaseClient;
  requireUser: Middleware;
  /** The gateway that takes Pro payments (Pesapal), or undefined when it is not configured. */
  provider: () => PaymentProvider | undefined;
  publicApiBase: string | undefined;
  /** Where shoppers land after paying, e.g. https://app.saplaya.org/ */
  returnUrl: string;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
}) {
  const router = Router();

  router.get('/me/pro', requireUser, async (req: ProRequest, res) => {
    try {
      const [until, used] = await Promise.all([proUntil(db, req.userId!, now()), usageToday(db, req.userId!, now())]);
      res.json({
        plan: until ? 'pro' : 'standard',
        pro_until: until,
        price_tzs: proPrice(env),
        days: PRO_DAYS,
        can_buy: req.isAnonymous !== true && Boolean(provider() && publicApiBase),
        limits: until ? null : standardLimits(env),
        used,
      });
    } catch (error) {
      console.error('Could not load the assistant plan:', error instanceof Error ? error.message : error);
      res.status(503).json({ error: 'Could not load your plan. Please try again.' });
    }
  });

  /** The shopper's Pro payments, newest first, for the subscription page. */
  router.get('/me/pro/payments', requireUser, async (req: ProRequest, res) => {
    const { data, error } = await db.from('subscription_payments')
      .select('transaction_ref, amount, currency, days, status, created_at')
      .eq('user_id', req.userId!)
      .order('created_at', { ascending: false })
      .limit(24);
    if (error) {
      console.error('Could not load Pro payments:', error.message);
      return res.status(503).json({ error: 'Could not load your payments. Please try again.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ items: (data ?? []).map((row) => ({ reference: String(row.transaction_ref).slice(4, 12).toUpperCase(), amount: Number(row.amount), currency: row.currency, days: row.days, status: row.status, created_at: row.created_at })) });
  });

  router.post('/me/pro/checkout', requireUser, async (req: ProRequest, res) => {
    if (req.isAnonymous === true) return res.status(401).json({ error: 'Log in to get Pro.', code: 'login_required' });
    const gateway = provider();
    if (!gateway || !publicApiBase) return res.status(503).json({ error: 'Payments are not available right now.' });
    const parsed = checkoutInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check your details.' });
    const reference = `pro-${randomUUID()}`;
    const amount = proPrice(env);
    const metadataName = typeof req.authUser?.user_metadata?.full_name === 'string' ? req.authUser.user_metadata.full_name : '';
    const { error: insertError } = await db.from('subscription_payments').insert({
      transaction_ref: reference, user_id: req.userId, days: PRO_DAYS, amount, currency: 'TZS', provider: gateway.id,
    });
    if (insertError) {
      console.error('Could not start a Pro payment:', insertError.message);
      return res.status(500).json({ error: 'Could not start the payment. Please try again.' });
    }
    try {
      const checkout = await gateway.createCheckout({
        reference,
        amount,
        currency: 'TZS',
        description: `Saplaya Pro, ${PRO_DAYS} days`,
        callbackUrl: `${publicApiBase}/payments/pro-callback`,
        webhookUrl: `${publicApiBase}/api/v1/payments/${gateway.id}-webhook`,
        customer: { name: parsed.data.name || metadataName || 'Saplaya customer', email: parsed.data.email || req.authUser?.email || '', phone: parsed.data.phone },
      });
      await db.from('subscription_payments').update({ gateway_transaction_id: checkout.gatewayId, redirect_url: checkout.redirectUrl || null }).eq('transaction_ref', reference);
      if (!checkout.redirectUrl) return res.status(502).json({ error: 'Could not open the payment page. Please try again.' });
      res.status(201).json({ reference, redirect_url: checkout.redirectUrl, amount, currency: 'TZS' });
    } catch (error) {
      await db.from('subscription_payments').update({ status: 'failed' }).eq('transaction_ref', reference);
      console.error('Pro checkout failed:', error instanceof Error ? error.message : error);
      res.status(502).json({ error: 'Could not open the payment page. Please try again.' });
    }
  });

  /** The provider sends the shopper back here; the pass is checked and they return to the shop. */
  router.get('/payments/pro-callback', async (req, res) => {
    const ref = String(req.query.OrderMerchantReference ?? req.query.tx_ref ?? '');
    const target = new URL(returnUrl);
    if (!PRO_REF.test(ref)) {
      target.searchParams.set('pro', 'unknown');
      return res.redirect(302, target.toString());
    }
    let state: Awaited<ReturnType<typeof settleProPayment>> = 'unknown';
    try {
      state = await settleProPayment(db, provider(), ref);
    } catch (error) {
      console.error('Pro payment check failed:', error instanceof Error ? error.message : error);
    }
    target.searchParams.set('pro', state === 'paid' ? 'active' : state === 'failed' ? 'failed' : 'pending');
    res.redirect(302, target.toString());
  });

  return router;
}
