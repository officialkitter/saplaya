import { Router, type NextFunction, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { MeRequest } from './me';
import type { NotifyFn } from './plans';
import { localDate } from './plans';

/** Preference groups a customer can switch on or off. */
export const NOTIFICATION_EVENTS = ['order_updates', 'planned_orders', 'list_activity', 'wishlist_alerts', 'harvest_today', 'promotions'] as const;
export type NotificationEvent = typeof NOTIFICATION_EVENTS[number];

const TYPE_EVENTS: Record<string, NotificationEvent> = {
  order_placed: 'order_updates',
  order_paid: 'order_updates',
  order_status: 'order_updates',
  plan_due: 'planned_orders',
  plan_reminder: 'planned_orders',
  list_edited: 'list_activity',
  back_in_stock: 'wishlist_alerts',
  price_changed: 'wishlist_alerts',
  harvested_today: 'harvest_today',
};

export function eventForType(type: string): NotificationEvent {
  if (TYPE_EVENTS[type]) return TYPE_EVENTS[type];
  if (type.startsWith('plan_')) return 'planned_orders';
  if (type.startsWith('order_')) return 'order_updates';
  return 'promotions';
}

export type ChannelPreference = { in_app: boolean; push: boolean; email: boolean; sms: boolean };
export const DEFAULT_PREFERENCE: ChannelPreference = { in_app: true, push: true, email: false, sms: false };

export type PushMessage = { title: string; body: string; link?: string; data: Record<string, string> };
export type PushSender = (tokens: string[], message: PushMessage) => Promise<{ invalidTokens: string[]; failureCount: number }>;

type MessagingLike = {
  sendEachForMulticast(message: {
    tokens: string[];
    notification: { title: string; body: string };
    data: Record<string, string>;
    webpush?: { fcmOptions?: { link?: string }; notification?: Record<string, unknown> };
  }): Promise<{ failureCount: number; responses: Array<{ success: boolean; error?: { code?: string } }> }>;
};

const INVALID_TOKEN_CODES = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

/** Firebase Cloud Messaging sender shared by Android, iOS and web push tokens. */
export function firebasePushSender(getMessaging: () => MessagingLike): PushSender {
  return async (tokens, message) => {
    const result = await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title: message.title, body: message.body },
      data: message.data,
      ...(message.link?.startsWith('https://')
        ? { webpush: { fcmOptions: { link: message.link }, notification: { icon: '/saplaya-icon.png' } } }
        : {}),
    });
    const invalidTokens = tokens.filter((_, index) => {
      const response = result.responses[index];
      return Boolean(response && !response.success && response.error?.code && INVALID_TOKEN_CODES.has(response.error.code));
    });
    return { invalidTokens, failureCount: result.failureCount };
  };
}

/** Absolute URL for a Market path, used for web push click-through. */
export function absoluteLink(link: string | undefined, origin: string) {
  if (!link) return undefined;
  if (/^https:\/\//.test(link)) return link;
  if (!link.startsWith('/')) return undefined;
  return `${origin.replace(/\/+$/, '')}${link}`;
}

/** FCM data values must be strings. */
export function stringData(data: Record<string, unknown> | undefined) {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(data ?? {})) {
    if (value === undefined || value === null) continue;
    out[key] = typeof value === 'string' ? value : JSON.stringify(value);
  }
  return out;
}

export type NotifierDeps = {
  db: SupabaseClient;
  sendPush?: PushSender | null;
  marketOrigin?: string;
  now?: () => number;
};

/**
 * Creates customer notifications on the server: respects preferences, saves the in-app row
 * (deduplicated by dedupeKey), then sends push to the customer's devices.
 */
export function createNotifier({ db, sendPush, marketOrigin = 'https://app.saplaya.org', now = Date.now }: NotifierDeps): NotifyFn {
  // Push-only dedupe for customers who turned the in-app inbox off.
  const recentPush = new Map<string, number>();
  const PUSH_DEDUPE_MS = 6 * 60 * 60 * 1000;

  return async (userId, message) => {
    const event = eventForType(message.type);
    const { data: pref, error: prefError } = await db.from('notification_preferences')
      .select('in_app, push')
      .eq('customer_id', userId)
      .eq('event', event)
      .maybeSingle();
    if (prefError) console.error('Could not load notification preferences:', prefError.message);
    const channels = { ...DEFAULT_PREFERENCE, ...(pref ?? {}) };
    if (!channels.in_app && !channels.push) return;

    let notificationId: string | null = null;
    if (channels.in_app) {
      const { data, error } = await db.from('notifications').insert({
        user_id: userId,
        audience: 'customer',
        category: event,
        type: message.type,
        subject: message.subject,
        body: message.body,
        link: message.link ?? null,
        data: message.data ?? {},
        dedupe_key: message.dedupeKey ?? null,
      }).select('id').maybeSingle();
      if (error) {
        if (error.code === '23505') return; // Already notified for this event.
        console.error('Could not save a customer notification:', error.message);
      } else {
        notificationId = data?.id ?? null;
      }
    } else if (message.dedupeKey) {
      const key = `${userId}:${message.dedupeKey}`;
      const sentAt = recentPush.get(key);
      if (sentAt && now() - sentAt < PUSH_DEDUPE_MS) return;
      recentPush.set(key, now());
      if (recentPush.size > 5000) recentPush.clear();
    }

    if (!channels.push || !sendPush) return;
    const { data: registrations, error: tokenError } = await db.from('customer_push_tokens')
      .select('id, token')
      .eq('customer_id', userId);
    if (tokenError) {
      console.error('Could not load customer notification tokens:', tokenError.message);
      return;
    }
    if (!registrations?.length) return;
    const tokens = registrations.map((registration: { token: string }) => registration.token);
    try {
      const result = await sendPush(tokens, {
        title: message.subject,
        body: message.body,
        link: absoluteLink(message.link, marketOrigin),
        data: stringData({ ...message.data, type: message.type, link: message.link, notification_id: notificationId }),
      });
      if (result.invalidTokens.length) {
        const { error } = await db.from('customer_push_tokens').delete().in('token', result.invalidTokens);
        if (error) console.error('Could not remove expired customer notification tokens:', error.message);
      }
      if (notificationId) {
        const failed = result.failureCount >= tokens.length;
        await db.from('notifications').update({
          push_sent: !failed,
          push_sent_at: new Date(now()).toISOString(),
          push_error: failed ? 'No device accepted the notification.' : null,
        }).eq('id', notificationId);
      }
    } catch (cause) {
      console.error('Customer push failed:', cause instanceof Error ? cause.message : cause);
    }
  };
}

const readInput = z.object({ ids: z.union([z.literal('all'), z.array(z.string().uuid()).min(1).max(200)]) });
const preferenceInput = z.object({
  preferences: z.array(z.object({
    event: z.enum(NOTIFICATION_EVENTS),
    in_app: z.boolean(),
    push: z.boolean(),
    email: z.boolean().optional(),
    sms: z.boolean().optional(),
  })).min(1).max(NOTIFICATION_EVENTS.length),
});

export function withDefaults(rows: Array<{ event: string } & Partial<ChannelPreference>>) {
  return NOTIFICATION_EVENTS.map((event) => {
    const row = rows.find((candidate) => candidate.event === event);
    return {
      event,
      in_app: row?.in_app ?? DEFAULT_PREFERENCE.in_app,
      push: row?.push ?? DEFAULT_PREFERENCE.push,
      email: row?.email ?? DEFAULT_PREFERENCE.email,
      sms: row?.sms ?? DEFAULT_PREFERENCE.sms,
    };
  });
}

/** In-app inbox and preferences for signed-in customers. */
export function createNotificationsRouter({ db, requireUser }: {
  db: SupabaseClient;
  requireUser: (req: MeRequest, res: Response, next: NextFunction) => unknown;
}) {
  const router = Router();
  const signedIn = (req: MeRequest, res: Response, next: NextFunction) => {
    if (!req.userId) return res.status(401).json({ error: 'A verified customer identity is required.' });
    if (req.isAnonymous) return res.status(403).json({ error: 'Log in to see notifications.' });
    return next();
  };

  router.get('/me/notifications', requireUser, signedIn, async (req: MeRequest, res) => {
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '20'), 10) || 20));
    const before = typeof req.query.before === 'string' && !Number.isNaN(Date.parse(req.query.before)) ? req.query.before : null;
    let query = db.from('notifications')
      .select('id, type, category, subject, body, link, read, created_at')
      .eq('user_id', req.userId!)
      .eq('audience', 'customer')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (before) query = query.lt('created_at', before);
    const [{ data, error }, { count, error: countError }] = await Promise.all([
      query,
      db.from('notifications').select('id', { count: 'exact', head: true })
        .eq('user_id', req.userId!).eq('audience', 'customer').eq('read', false),
    ]);
    if (error || countError) {
      console.error('Could not load notifications:', (error ?? countError)?.message);
      return res.status(500).json({ error: 'Could not load notifications.' });
    }
    return res.json({ items: data ?? [], unread: count ?? 0 });
  });

  router.post('/me/notifications/read', requireUser, signedIn, async (req: MeRequest, res) => {
    const parsed = readInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    let query = db.from('notifications')
      .update({ read: true, read_at: new Date().toISOString() })
      .eq('user_id', req.userId!)
      .eq('audience', 'customer')
      .eq('read', false);
    if (parsed.data.ids !== 'all') query = query.in('id', parsed.data.ids);
    const { error } = await query;
    if (error) {
      console.error('Could not mark notifications read:', error.message);
      return res.status(500).json({ error: 'Could not update notifications.' });
    }
    return res.json({ ok: true });
  });

  router.get('/me/notification-preferences', requireUser, signedIn, async (req: MeRequest, res) => {
    const { data, error } = await db.from('notification_preferences')
      .select('event, in_app, push, email, sms')
      .eq('customer_id', req.userId!);
    if (error) {
      console.error('Could not load notification preferences:', error.message);
      return res.status(500).json({ error: 'Could not load notification settings.' });
    }
    return res.json({ preferences: withDefaults(data ?? []) });
  });

  router.put('/me/notification-preferences', requireUser, signedIn, async (req: MeRequest, res) => {
    const parsed = preferenceInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const updatedAt = new Date().toISOString();
    const rows = parsed.data.preferences.map((preference) => ({
      customer_id: req.userId!,
      event: preference.event,
      in_app: preference.in_app,
      push: preference.push,
      email: preference.email ?? false,
      sms: preference.sms ?? false,
      updated_at: updatedAt,
    }));
    const { error } = await db.from('notification_preferences').upsert(rows, { onConflict: 'customer_id,event' });
    if (error) {
      console.error('Could not save notification preferences:', error.message);
      return res.status(500).json({ error: 'Could not save notification settings.' });
    }
    const { data } = await db.from('notification_preferences').select('event, in_app, push, email, sms').eq('customer_id', req.userId!);
    return res.json({ preferences: withDefaults(data ?? rows) });
  });

  return router;
}

type WatchedProduct = { id: string; name: string; stock: number | null; retail_price: number | null; harvested_at: string | null; active: boolean | null };
type Snapshot = { product_id: string; in_stock: boolean; retail_price: number | null; harvested_at: string | null };
export type ProductChange = { productId: string; name: string; kind: 'back_in_stock' | 'price_changed' | 'harvested_today'; detail: string };

const inStock = (product: WatchedProduct) => product.active !== false && Number(product.stock ?? 0) > 0;

/** Compares products with their last snapshot. New products (no snapshot) never notify. */
export function diffProducts(products: WatchedProduct[], snapshots: Snapshot[], now: Date): ProductChange[] {
  const today = localDate(now);
  const byId = new Map(snapshots.map((snapshot) => [snapshot.product_id, snapshot]));
  const changes: ProductChange[] = [];
  for (const product of products) {
    const previous = byId.get(product.id);
    if (!previous) continue;
    if (!previous.in_stock && inStock(product)) {
      changes.push({ productId: product.id, name: product.name, kind: 'back_in_stock', detail: `${product.name} is back in stock.` });
    }
    const price = product.retail_price === null ? null : Number(product.retail_price);
    const oldPrice = previous.retail_price === null ? null : Number(previous.retail_price);
    if (price !== null && oldPrice !== null && price !== oldPrice && inStock(product)) {
      const direction = price < oldPrice ? 'dropped' : 'changed';
      changes.push({ productId: product.id, name: product.name, kind: 'price_changed', detail: `The price of ${product.name} ${direction} to TSh ${price.toLocaleString('en-US')}.` });
    }
    if (product.harvested_at && product.harvested_at !== previous.harvested_at && localDate(new Date(product.harvested_at)) === today && inStock(product)) {
      changes.push({ productId: product.id, name: product.name, kind: 'harvested_today', detail: `${product.name} was harvested today.` });
    }
  }
  return changes;
}

const WATCH_SUBJECT: Record<ProductChange['kind'], string> = {
  back_in_stock: 'Back in stock',
  price_changed: 'Price update',
  harvested_today: 'Harvested today',
};

/** Cron step: notify list owners and members about watched products. */
export async function runProductWatch(db: SupabaseClient, notify: NotifyFn, now = new Date()) {
  const { data: items, error: itemsError } = await db.from('shopping_list_items')
    .select('product_id, list_id')
    .not('product_id', 'is', null)
    .limit(10000);
  if (itemsError) throw new Error(`Could not load watched products: ${itemsError.message}`);
  const productIds = [...new Set((items ?? []).map((item: { product_id: string }) => item.product_id))];
  if (!productIds.length) return { watched: 0, changes: 0, notified: 0 };

  const [{ data: products, error: productError }, { data: snapshots, error: snapshotError }] = await Promise.all([
    db.from('products').select('id, name, stock, retail_price, harvested_at, active').in('id', productIds),
    db.from('product_watch_snapshots').select('product_id, in_stock, retail_price, harvested_at').in('product_id', productIds),
  ]);
  if (productError || snapshotError) throw new Error(`Could not load product snapshots: ${(productError ?? snapshotError)?.message}`);

  const changes = diffProducts((products ?? []) as WatchedProduct[], (snapshots ?? []) as Snapshot[], now);
  const { error: saveError } = await db.from('product_watch_snapshots').upsert(
    ((products ?? []) as WatchedProduct[]).map((product) => ({
      product_id: product.id,
      in_stock: inStock(product),
      retail_price: product.retail_price,
      harvested_at: product.harvested_at,
      captured_at: now.toISOString(),
    })),
    { onConflict: 'product_id' },
  );
  if (saveError) throw new Error(`Could not save product snapshots: ${saveError.message}`);
  if (!changes.length) return { watched: productIds.length, changes: 0, notified: 0 };

  const changedIds = new Set(changes.map((change) => change.productId));
  const listIds = [...new Set((items ?? [])
    .filter((item: { product_id: string }) => changedIds.has(item.product_id))
    .map((item: { list_id: string }) => item.list_id))];
  const [{ data: lists }, { data: members }] = await Promise.all([
    db.from('shopping_lists').select('id, owner_id').in('id', listIds),
    db.from('shopping_list_members').select('list_id, customer_id').in('list_id', listIds),
  ]);
  const peopleByList = new Map<string, Set<string>>();
  for (const list of (lists ?? []) as Array<{ id: string; owner_id: string }>) peopleByList.set(list.id, new Set([list.owner_id]));
  for (const member of (members ?? []) as Array<{ list_id: string; customer_id: string }>) peopleByList.get(member.list_id)?.add(member.customer_id);

  const today = localDate(now);
  let notified = 0;
  for (const change of changes) {
    const recipients = new Set<string>();
    for (const item of (items ?? []) as Array<{ product_id: string; list_id: string }>) {
      if (item.product_id !== change.productId) continue;
      for (const person of peopleByList.get(item.list_id) ?? []) recipients.add(person);
    }
    for (const recipient of recipients) {
      await notify(recipient, {
        type: change.kind,
        subject: WATCH_SUBJECT[change.kind],
        body: change.detail,
        link: `/market?product=${change.productId}`,
        data: { product_id: change.productId },
        dedupeKey: `watch:${change.productId}:${change.kind}:${today}`,
      });
      notified += 1;
    }
  }
  return { watched: productIds.length, changes: changes.length, notified };
}
