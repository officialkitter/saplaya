import { Router, type NextFunction, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { MeRequest } from './me.js';

export type ListEvent = { listId: string; listName: string; actorId: string; recipients: string[] };

export type ListsDeps = {
  db: SupabaseClient;
  requireUser: (req: MeRequest, res: Response, next: NextFunction) => unknown;
  /** Called after someone edits a shared list, with the other members to notify. */
  onSharedListEdited?: (event: ListEvent) => Promise<void> | void;
};

const uuid = z.string().uuid();
const itemInput = z.object({
  id: z.string().uuid().optional(),
  product_id: z.string().uuid().nullable(),
  name: z.string().trim().min(1).max(120),
  qty: z.number().positive().max(10000),
  unit: z.string().trim().max(20).default(''),
  note: z.string().trim().max(300).default(''),
  checked: z.boolean().default(false),
});
export const listInput = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(['list', 'wishlist']).default('list'),
  items: z.array(itemInput).max(300),
});

export const hashShareToken = (token: string) => createHash('sha256').update(token).digest('hex');

type ListRow = {
  id: string; owner_id: string; name: string; kind: 'list' | 'wishlist'; updated_at: string; share_role: string | null;
  shopping_list_items: { id: string; product_id: string | null; name: string; qty: number; unit: string; note: string; checked: boolean; position: number }[];
};

export function presentList(row: ListRow, role: 'owner' | 'editor' | 'viewer') {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    role,
    updated_at: row.updated_at,
    shared: Boolean(row.share_role),
    items: [...(row.shopping_list_items ?? [])].sort((a, b) => a.position - b.position).map(({ position: _position, ...item }) => ({ ...item, qty: Number(item.qty) })),
  };
}

const LIST_FIELDS = 'id, owner_id, name, kind, updated_at, share_role, shopping_list_items(id, product_id, name, qty, unit, note, checked, position)';

export function createListsRouter({ db, requireUser, onSharedListEdited }: ListsDeps) {
  const router = Router();
  const signedIn = (req: MeRequest, res: Response, next: NextFunction) => {
    if (!req.userId) return res.status(401).json({ error: 'A verified customer identity is required.' });
    if (req.isAnonymous) return res.status(403).json({ error: 'Log in to save lists to your account.' });
    return next();
  };

  router.get('/me/lists', requireUser, signedIn, async (req: MeRequest, res) => {
    const [owned, memberships] = await Promise.all([
      db.from('shopping_lists').select(LIST_FIELDS).eq('owner_id', req.userId!).order('updated_at', { ascending: false }),
      db.from('shopping_list_members').select('role, shopping_lists(' + LIST_FIELDS + ')').eq('customer_id', req.userId!),
    ]);
    if (owned.error || memberships.error) {
      console.error('Could not load lists.', owned.error?.message ?? memberships.error?.message);
      return res.status(503).json({ error: 'Could not load your lists.' });
    }
    const shared = ((memberships.data ?? []) as unknown as { role: 'viewer' | 'editor'; shopping_lists: ListRow | null }[])
      .filter((row) => row.shopping_lists)
      .map((row) => presentList(row.shopping_lists!, row.role));
    return res.json({ lists: [...((owned.data ?? []) as unknown as ListRow[]).map((row) => presentList(row, 'owner')), ...shared] });
  });

  router.put('/me/lists/:id', requireUser, signedIn, async (req: MeRequest, res) => {
    const id = uuid.safeParse(req.params.id);
    const parsed = listInput.safeParse(req.body);
    if (!id.success || !parsed.success) return res.status(400).json({ error: 'Check the list name and items.' });
    const { data, error } = await db.rpc('save_shopping_list', { p_actor: req.userId, p_list: { id: id.data, ...parsed.data } });
    if (error) {
      const forbidden = /not allowed/.test(error.message);
      const limited = /limit|too many/.test(error.message);
      if (!forbidden && !limited) console.error('Could not save list.', error.message);
      return res.status(forbidden ? 403 : limited ? 422 : 503).json({
        error: forbidden ? 'You can view this list but not edit it.' : limited ? 'This list or your account has reached its limit.' : 'Could not save your list.',
      });
    }
    const savedId = String(data);
    if (onSharedListEdited) {
      const [{ data: list }, { data: members }] = await Promise.all([
        db.from('shopping_lists').select('owner_id, name').eq('id', savedId).maybeSingle(),
        db.from('shopping_list_members').select('customer_id').eq('list_id', savedId),
      ]);
      const recipients = [list?.owner_id, ...(members ?? []).map((member: { customer_id: string }) => member.customer_id)]
        .filter((value): value is string => Boolean(value) && value !== req.userId);
      if (list && recipients.length) {
        void Promise.resolve(onSharedListEdited({ listId: savedId, listName: list.name, actorId: req.userId!, recipients }))
          .catch((cause: unknown) => console.error('Shared list notification failed.', cause instanceof Error ? cause.message : cause));
      }
    }
    return res.json({ id: savedId });
  });

  router.delete('/me/lists/:id', requireUser, signedIn, async (req: MeRequest, res) => {
    const id = uuid.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: 'Unknown list.' });
    const { data: list } = await db.from('shopping_lists').select('owner_id, kind').eq('id', id.data).maybeSingle();
    if (list && list.owner_id === req.userId) {
      if (list.kind === 'wishlist') return res.status(400).json({ error: 'Your wishlist cannot be deleted.' });
      const { error } = await db.from('shopping_lists').delete().eq('id', id.data).eq('owner_id', req.userId!);
      if (error) return res.status(503).json({ error: 'Could not delete this list.' });
      return res.json({ deleted: true });
    }
    // Members "delete" a shared list by leaving it.
    const { error } = await db.from('shopping_list_members').delete().eq('list_id', id.data).eq('customer_id', req.userId!);
    if (error) return res.status(503).json({ error: 'Could not leave this list.' });
    return res.json({ left: true });
  });

  router.post('/me/lists/:id/share', requireUser, signedIn, async (req: MeRequest, res) => {
    const id = uuid.safeParse(req.params.id);
    const role = z.object({ role: z.enum(['viewer', 'editor']) }).safeParse(req.body);
    if (!id.success || !role.success) return res.status(400).json({ error: 'Choose view or edit access.' });
    const token = randomBytes(24).toString('base64url');
    const { data, error } = await db.from('shopping_lists')
      .update({ share_token_hash: hashShareToken(token), share_role: role.data.role })
      .eq('id', id.data).eq('owner_id', req.userId!).neq('kind', 'wishlist')
      .select('id').maybeSingle();
    if (error) return res.status(503).json({ error: 'Could not create a share link.' });
    if (!data) return res.status(404).json({ error: 'Only the list owner can share it.' });
    return res.json({ token, role: role.data.role });
  });

  router.delete('/me/lists/:id/share', requireUser, signedIn, async (req: MeRequest, res) => {
    const id = uuid.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: 'Unknown list.' });
    const { error } = await db.from('shopping_lists').update({ share_token_hash: null, share_role: null }).eq('id', id.data).eq('owner_id', req.userId!);
    if (error) return res.status(503).json({ error: 'Could not turn off sharing.' });
    return res.json({ shared: false });
  });

  router.post('/me/lists/join', requireUser, signedIn, async (req: MeRequest, res) => {
    const parsed = z.object({ token: z.string().min(20).max(100) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'This share link is not valid.' });
    const { data: list } = await db.from('shopping_lists').select('id, owner_id, share_role').eq('share_token_hash', hashShareToken(parsed.data.token)).maybeSingle();
    if (!list?.share_role) return res.status(404).json({ error: 'This share link has expired or was turned off.' });
    if (list.owner_id === req.userId) return res.json({ id: list.id, role: 'owner' });
    const { error } = await db.from('shopping_list_members').upsert({ list_id: list.id, customer_id: req.userId, role: list.share_role }, { onConflict: 'list_id,customer_id' });
    if (error) return res.status(503).json({ error: 'Could not join this list.' });
    return res.json({ id: list.id, role: list.share_role });
  });

  /** Read-only view for anyone holding a share link (no account needed to look). */
  router.get('/lists/shared/:token', async (req, res) => {
    const token = z.string().min(20).max(100).safeParse(req.params.token);
    if (!token.success) return res.status(404).json({ error: 'Not found.' });
    const { data, error } = await db.from('shopping_lists').select(LIST_FIELDS).eq('share_token_hash', hashShareToken(token.data)).maybeSingle();
    if (error || !data || !(data as unknown as ListRow).share_role) return res.status(404).json({ error: 'This share link has expired or was turned off.' });
    res.set('Cache-Control', 'private, no-store');
    const row = data as unknown as ListRow;
    return res.json({ list: presentList(row, 'viewer'), share_role: row.share_role });
  });

  return router;
}
