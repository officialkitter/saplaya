import { Router, type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/** The subset of firebase-admin Auth used for web sessions (injected so tests can fake it). */
export type WebSessionAuth = {
  verifyIdToken(token: string, checkRevoked?: boolean): Promise<{ uid: string; auth_time: number; role?: unknown }>;
  createSessionCookie(idToken: string, options: { expiresIn: number }): Promise<string>;
  verifySessionCookie(cookie: string, checkRevoked?: boolean): Promise<{ uid: string }>;
  createCustomToken(uid: string): Promise<string>;
  revokeRefreshTokens(uid: string): Promise<void>;
};

export type MeRequest = Request & { userId?: string; isAnonymous?: boolean; authProvider?: 'supabase' | 'firebase' };

export type MeDeps = {
  db: SupabaseClient;
  requireUser: (req: MeRequest, res: Response, next: NextFunction) => unknown;
  firebaseAuth: () => WebSessionAuth;
  /** Shared secret between the Next.js server and this API for session-cookie exchange. */
  webSessionSecret: string | undefined;
};

export const SESSION_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const RECENT_SIGN_IN_S = 5 * 60;

export const profileInput = z.object({
  full_name: z.string().trim().min(2).max(120),
  phone: z.string().trim().regex(/^\+[1-9]\d{6,14}$/, 'Use international format, e.g. +255700000000.'),
  avatar_url: z.string().url().max(1000).nullable().optional(),
  default_address: z.object({
    label: z.string().trim().min(1).max(60).default('Home'),
    address: z.string().trim().min(3).max(300),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }).nullable().optional(),
});

type ProfileRow = { full_name: string | null; phone: string | null; avatar_url: string | null } | null;

/** A customer must finish registration until they have a real name and phone. */
export function needsRegistration(profile: ProfileRow) {
  return !profile || (profile.full_name ?? '').trim().length < 2 || !(profile.phone ?? '').trim();
}

export function secretMatches(expected: string | undefined, provided: unknown) {
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createMeRouter({ db, requireUser, firebaseAuth, webSessionSecret }: MeDeps) {
  const router = Router();

  const signedIn = (req: MeRequest, res: Response, next: NextFunction) => {
    if (!req.userId) return res.status(401).json({ error: 'A verified customer identity is required.' });
    if (req.isAnonymous) return res.status(403).json({ error: 'Log in or register to use your account.' });
    return next();
  };

  router.get('/me/profile', requireUser, signedIn, async (req: MeRequest, res) => {
    const [profileResult, addressResult] = await Promise.all([
      db.from('customer_profiles').select('full_name, phone, avatar_url').eq('customer_id', req.userId!).maybeSingle(),
      db.from('customer_addresses').select('id, label, address, lat, lng').eq('customer_id', req.userId!).eq('is_default', true).maybeSingle(),
    ]);
    if (profileResult.error || addressResult.error) {
      console.error('Could not load customer profile.', profileResult.error?.message ?? addressResult.error?.message);
      return res.status(503).json({ error: 'Could not load your account.' });
    }
    const profile = profileResult.data as ProfileRow;
    return res.json({
      customer_id: req.userId,
      profile,
      default_address: addressResult.data ?? null,
      needs_registration: needsRegistration(profile),
    });
  });

  router.put('/me/profile', requireUser, signedIn, async (req: MeRequest, res) => {
    const parsed = profileInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Check your name and phone number.', details: parsed.error.flatten() });
    const { full_name, phone, avatar_url, default_address } = parsed.data;
    const { error } = await db.from('customer_profiles').upsert({
      customer_id: req.userId,
      full_name,
      phone,
      ...(avatar_url !== undefined ? { avatar_url } : {}),
      updated_at: new Date().toISOString(),
    });
    if (error) {
      console.error('Could not save customer profile.', error.message);
      return res.status(503).json({ error: 'Could not save your account details.' });
    }
    if (default_address) {
      const clear = await db.from('customer_addresses').update({ is_default: false }).eq('customer_id', req.userId!).eq('is_default', true);
      const insert = clear.error ? clear : await db.from('customer_addresses').insert({ customer_id: req.userId, ...default_address, is_default: true });
      if (insert.error) {
        console.error('Could not save default delivery area.', insert.error.message);
        return res.status(503).json({ error: 'Your details were saved, but not your delivery area. Please try again.' });
      }
    }
    return res.json({ ok: true });
  });

  router.post('/me/avatar-upload', requireUser, signedIn, async (req: MeRequest, res) => {
    const parsed = z.object({ content_type: z.enum(['image/jpeg', 'image/png', 'image/webp']) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Choose a JPEG, PNG or WebP photo.' });
    const extension = parsed.data.content_type === 'image/jpeg' ? 'jpg' : parsed.data.content_type.slice('image/'.length);
    const bucket = db.storage.from('customer-avatars');
    const { data, error } = await bucket.createSignedUploadUrl(`${req.userId}/${randomUUID()}.${extension}`, { upsert: false });
    if (error) {
      console.error('Could not create customer avatar upload URL.', error.message);
      return res.status(503).json({ error: 'Could not prepare your photo upload.' });
    }
    return res.json({ path: data.path, token: data.token, public_url: bucket.getPublicUrl(data.path).data.publicUrl });
  });

  router.post('/me/merge-guest', requireUser, signedIn, async (req: MeRequest, res) => {
    const parsed = z.object({ guest_token: z.string().min(20).max(4000) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'A guest session token is required.' });
    const { data, error } = await db.auth.getUser(parsed.data.guest_token);
    if (error || !data.user) return res.status(400).json({ error: 'The guest session has expired; nothing to merge.' });
    if (!data.user.is_anonymous) return res.status(400).json({ error: 'Only guest sessions can be merged.' });
    if (data.user.id === req.userId) return res.json({ merged: false });
    const result = await db.rpc('merge_guest_customer', { p_guest: data.user.id, p_customer: req.userId });
    if (result.error) {
      console.error('Guest merge failed.', result.error.message);
      const conflict = result.error.message.includes('another account');
      return res.status(conflict ? 409 : 503).json({ error: conflict ? 'This guest basket already belongs to another account.' : 'Could not move your guest orders. Please try again.' });
    }
    return res.json({ merged: true, moved: result.data });
  });

  // ---- Shared web session (.saplaya.org cookie) -------------------------------------------
  // Only the Next.js server calls these, with the shared secret. The browser never sees the
  // Firebase session cookie value outside an HttpOnly cookie.
  const serverOnly = (req: Request, res: Response, next: NextFunction) => {
    if (!secretMatches(webSessionSecret, req.get('x-saplaya-web-secret'))) return res.status(403).json({ error: 'Forbidden' });
    return next();
  };

  router.post('/auth/web-session', serverOnly, async (req, res) => {
    const parsed = z.object({ id_token: z.string().min(20).max(8000) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'An ID token is required.' });
    try {
      const auth = firebaseAuth();
      const decoded = await auth.verifyIdToken(parsed.data.id_token, true);
      if (decoded.role !== 'authenticated') return res.status(401).json({ error: 'Finish account setup first.' });
      if (Date.now() / 1000 - decoded.auth_time > RECENT_SIGN_IN_S) {
        return res.status(401).json({ error: 'Sign in again to continue.' });
      }
      const sessionCookie = await auth.createSessionCookie(parsed.data.id_token, { expiresIn: SESSION_MAX_AGE_MS });
      return res.json({ session_cookie: sessionCookie, max_age_ms: SESSION_MAX_AGE_MS });
    } catch {
      return res.status(401).json({ error: 'Could not start a web session.' });
    }
  });

  router.post('/auth/web-session/handoff', serverOnly, async (req, res) => {
    const parsed = z.object({ session_cookie: z.string().min(20).max(8000) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'A session is required.' });
    try {
      const auth = firebaseAuth();
      const { uid } = await auth.verifySessionCookie(parsed.data.session_cookie, true);
      return res.json({ custom_token: await auth.createCustomToken(uid) });
    } catch {
      return res.status(401).json({ error: 'Session expired.' });
    }
  });

  router.post('/auth/web-session/revoke', serverOnly, async (req, res) => {
    const parsed = z.object({ session_cookie: z.string().min(20).max(8000) }).safeParse(req.body);
    if (!parsed.success) return res.json({ revoked: false });
    try {
      const auth = firebaseAuth();
      const { uid } = await auth.verifySessionCookie(parsed.data.session_cookie, false);
      await auth.revokeRefreshTokens(uid);
      return res.json({ revoked: true });
    } catch {
      return res.json({ revoked: false });
    }
  });

  return router;
}
