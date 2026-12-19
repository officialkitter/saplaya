import { Router, type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
const THEMES = ['christmas', 'new_year', 'national', 'eid', 'celebration'] as const;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const occasionInput = z.object({
  title: z.string().trim().min(2).max(80),
  message: z.string().trim().max(160).default(''),
  theme: z.enum(THEMES).default('celebration'),
  starts_on: day,
  ends_on: day,
}).refine((value) => value.ends_on >= value.starts_on, { message: 'The last day must be on or after the first day.', path: ['ends_on'] })
  .refine((value) => (Date.parse(value.ends_on) - Date.parse(value.starts_on)) / 86_400_000 <= 31, { message: 'An occasion can run for up to 31 days.', path: ['ends_on'] });

/** Today in Tanzania, as YYYY-MM-DD. */
export function tanzaniaDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Dar_es_Salaam', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Special days staff announce (Eid, Easter, launches). Fixed-date holidays are built into the web app. */
export function createOccasionsRouter({ db, requireManager, userId }: { db: SupabaseClient; requireManager: Handler; userId: (req: Request) => string | undefined }) {
  const router = Router();

  router.get('/occasions', async (_req, res) => {
    const today = tanzaniaDay();
    const { data, error } = await db.from('site_occasions')
      .select('id, title, message, theme, starts_on, ends_on')
      .eq('active', true)
      .lte('starts_on', today)
      .gte('ends_on', today)
      .order('starts_on', { ascending: false })
      .limit(3);
    if (error) return res.status(503).json({ error: 'Occasions are not available.' });
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json({ today, occasions: data ?? [] });
  });

  router.get('/admin/occasions', requireManager, async (_req, res) => {
    const { data, error } = await db.from('site_occasions')
      .select('id, title, message, theme, starts_on, ends_on, active')
      .gte('ends_on', tanzaniaDay(new Date(Date.now() - 60 * 86_400_000)))
      .order('starts_on', { ascending: true })
      .limit(100);
    if (error) return res.status(500).json({ error: 'Could not load special days.' });
    return res.json(data ?? []);
  });

  router.post('/admin/occasions', requireManager, async (req, res) => {
    const parsed = occasionInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check the special day.' });
    const { data, error } = await db.from('site_occasions')
      .insert({ ...parsed.data, created_by: userId(req) ?? null })
      .select('id, title, message, theme, starts_on, ends_on, active')
      .single();
    if (error) return res.status(500).json({ error: 'Could not save the special day.' });
    return res.status(201).json(data);
  });

  /** Hide or show again; nothing is deleted. */
  router.patch('/admin/occasions/:id', requireManager, async (req, res) => {
    const parsed = z.object({ active: z.boolean() }).safeParse(req.body);
    const id = z.string().uuid().safeParse(req.params.id);
    if (!parsed.success || !id.success) return res.status(400).json({ error: 'Invalid request.' });
    const { data, error } = await db.from('site_occasions').update({ active: parsed.data.active }).eq('id', id.data)
      .select('id, title, message, theme, starts_on, ends_on, active').maybeSingle();
    if (error) return res.status(500).json({ error: 'Could not update the special day.' });
    if (!data) return res.status(404).json({ error: 'Not found' });
    return res.json(data);
  });

  return router;
}
