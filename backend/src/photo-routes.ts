import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import { z } from 'zod';
import {
  CLEAN_PHOTO_PATTERN, PHOTO_SIZES, PhotoError, checkPhoto, photoFit, photoFrame, type PhotoFitChoice, cleanPhoto, downloadPhoto, heuristicScore, titleLooksOff,
  searchOpenverse, searchWikimedia, type CleanReport, type PhotoCandidate, type PhotoCheck,
} from './photos.js';

const BUCKET = 'catalog-product-images';

type Deps = {
  db: SupabaseClient;
  /** Lets through staff who manage the catalog. */
  requireCatalog: RequestHandler;
  anthropic: Pick<Anthropic, 'messages'> | null;
  model: string;
  /** Lets the shop pick up photo changes now instead of at its next refresh. */
  onPhotosChanged?: () => void;
};

async function mapLimit<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await run(items[index]);
    }
  }));
  return results;
}

const creditSchema = z.object({
  source: z.enum(['Wikimedia Commons', 'Openverse']),
  title: z.string().trim().max(200).nullable().optional(),
  author: z.string().trim().max(200).nullable().optional(),
  license: z.string().trim().min(2).max(60),
  license_url: z.string().url().max(500).nullable().optional(),
  page_url: z.string().url().max(1000),
});

const rankSchema = z.object({
  photos: z.array(z.object({
    index: z.number().int(),
    same_product: z.boolean(),
    score: z.number(),
    white_background: z.boolean(),
    note: z.string(),
  })),
});

const RANK_JSON_SCHEMA = {
  type: 'object',
  properties: {
    photos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          same_product: { type: 'boolean' },
          score: { type: 'integer' },
          white_background: { type: 'boolean' },
          note: { type: 'string' },
        },
        required: ['index', 'same_product', 'score', 'white_background', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['photos'],
  additionalProperties: false,
};

export type RankedCandidate = PhotoCandidate & {
  check: PhotoCheck | null;
  same_product: boolean | null;
  ai_score: number | null;
  ai_note: string | null;
  score: number;
};

/**
 * Asks Claude which photos show exactly this product, cleanly, on white. Returns null when the
 * model is unavailable, so the finder still works on pixel checks alone.
 */
export async function rankWithClaude(
  anthropic: Pick<Anthropic, 'messages'>,
  model: string,
  product: string,
  photos: { index: number; jpeg: Buffer }[],
): Promise<Map<number, z.infer<typeof rankSchema>['photos'][number]> | null> {
  const content: Anthropic.ContentBlockParam[] = [];
  for (const photo of photos) {
    content.push({ type: 'text', text: `Photo ${photo.index}:` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: photo.jpeg.toString('base64') } });
  }
  content.push({
    type: 'text',
    text: [
      `These photos are candidates for a grocery store listing of: "${product}".`,
      'Shoppers decide from this photo, so it must show exactly this product as they would receive it.',
      'For every photo, return its index and:',
      '- same_product: true only if it clearly shows this product (right item, and the right colour or variety when the listing names one). False for a dish, a plant in the field, a drawing, packaging that hides the product, or a different item.',
      '- white_background: true if the background is plain white or very light and plain.',
      '- score: 0 to 10 for use as a store photo. High: the product alone, whole, sharp, well lit, centred. Low: text, watermarks, logos, people or hands, clutter, blur, odd crops.',
      '- note: at most 12 words on what lowers the score, or "Good" if nothing does.',
    ].join('\n'),
  });
  try {
    const response = await anthropic.messages.create({
      model,
      max_tokens: 8000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: RANK_JSON_SCHEMA } },
      messages: [{ role: 'user', content }],
    } as Anthropic.MessageCreateParamsNonStreaming);
    if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') return null;
    const text = response.content.find((block): block is Anthropic.TextBlock => block.type === 'text')?.text;
    if (!text) return null;
    const parsed = rankSchema.safeParse(JSON.parse(text));
    if (!parsed.success) return null;
    return new Map(parsed.data.photos.map((photo) => [photo.index, { ...photo, score: Math.max(0, Math.min(10, photo.score)) }]));
  } catch (error) {
    console.error('Photo finder could not rank with Claude:', error instanceof Error ? error.message : 'Unknown error');
    return null;
  }
}

/** Orders candidates: right product first, then the model's score, then white background and size. */
export function combineScores(candidates: RankedCandidate[]): RankedCandidate[] {
  return candidates
    .map((candidate) => {
      // Without Claude, a drawing on white would beat a real photo; a title that says so costs it the lead.
      const pixels = (candidate.check ? heuristicScore(candidate.check) : 0) - (titleLooksOff(candidate.title) ? 40 : 0);
      const score = candidate.same_product === null
        ? pixels
        : (candidate.same_product ? 100 : 0) + (candidate.ai_score ?? 0) * 6 + pixels * 0.4;
      return { ...candidate, score: Math.round(score) };
    })
    .sort((a, b) => b.score - a.score);
}

export function createPhotoRouter({ db, requireCatalog, anthropic, model, onPhotosChanged }: Deps) {
  const router = Router();
  const publicPrefix = db.storage.from(BUCKET).getPublicUrl('catalog/').data.publicUrl;

  async function saveCheck(imageUrl: string, check: PhotoCheck) {
    const { error } = await db.from('photo_checks').upsert({ image_url: imageUrl, ...check, checked_at: new Date().toISOString() });
    if (error) console.error('Could not save a photo check:', error.message);
  }

  /** Cleans a photo and stores its sizes; returns the 1200 address. */
  async function storeClean(source: Buffer): Promise<{ image_url: string; report: CleanReport }> {
    const { files, report } = await cleanPhoto(source);
    const name = `catalog/clean/${randomUUID()}`;
    for (const size of PHOTO_SIZES) {
      const { error } = await db.storage.from(BUCKET).upload(`${name}-w${size}.webp`, files[size], {
        contentType: 'image/webp',
        cacheControl: '31536000',
        upsert: false,
      });
      if (error) throw new Error(`Could not store the cleaned photo: ${error.message}`);
    }
    const imageUrl = db.storage.from(BUCKET).getPublicUrl(`${name}-w1200.webp`).data.publicUrl;
    await saveCheck(imageUrl, await checkPhoto(files[1200]));
    return { image_url: imageUrl, report };
  }

  const failure = (res: any, error: unknown, fallback: string) => {
    if (error instanceof PhotoError) return res.status(422).json({ error: error.message });
    console.error(fallback, error instanceof Error ? error.message : 'Unknown error');
    return res.status(502).json({ error: fallback });
  };

  /** Open-licence photos of a product, best first, checked by pixels and (when configured) by Claude. */
  router.post('/admin/photos/find', requireCatalog, async (req, res) => {
    const parsed = z.object({
      query: z.string().trim().min(2).max(80),
      product: z.string().trim().min(2).max(160),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Enter what to search for, e.g. "red apple".' });
    const { query, product } = parsed.data;
    try {
      const batches = await Promise.all([
        searchOpenverse(`${query} isolated white background`).catch(() => []),
        searchOpenverse(`${query} isolated`).catch(() => []),
        searchOpenverse(query).catch(() => []),
        searchWikimedia(`${query} white background`).catch(() => []),
        searchWikimedia(query).catch(() => []),
      ]);
      const seen = new Set<string>();
      const found = batches.flat().filter((candidate) => {
        const key = candidate.image_url;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 24);

      const thumbs = await mapLimit(found, 6, async (candidate) => {
        try {
          const buffer = await downloadPhoto(candidate.thumb_url, 6 * 1024 * 1024);
          const check = await checkPhoto(buffer);
          // Thumbnails are small: the size that matters is the full photo's.
          const sized = candidate.width && candidate.height ? { ...check, width: candidate.width, height: candidate.height } : check;
          return { candidate, check: sized, buffer };
        } catch {
          return { candidate, check: null, buffer: null };
        }
      });
      let ranked: RankedCandidate[] = combineScores(thumbs.filter((item) => item.check).map(({ candidate, check }) => ({
        ...candidate, check, same_product: null, ai_score: null, ai_note: null, score: 0,
      })));

      let ai = false;
      if (anthropic && ranked.length) {
        const top = ranked.slice(0, 10);
        const jpegs = await mapLimit(top, 4, async (candidate) => {
          const buffer = thumbs.find((item) => item.candidate.id === candidate.id)?.buffer;
          return buffer ? sharp(buffer).rotate().flatten({ background: '#ffffff' }).resize(512, 512, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer() : null;
        });
        const verdicts = await rankWithClaude(anthropic, model, product, jpegs.flatMap((jpeg, index) => (jpeg ? [{ index, jpeg }] : [])));
        if (verdicts) {
          ai = true;
          ranked = combineScores([
            ...top.map((candidate, index) => {
              const verdict = verdicts.get(index);
              return verdict
                ? { ...candidate, same_product: verdict.same_product, ai_score: verdict.score, ai_note: verdict.note }
                : { ...candidate, same_product: false, ai_score: 0, ai_note: 'Not checked' };
            }),
          ]);
        }
      }
      return res.json({ ai, candidates: ranked.slice(0, 9) });
    } catch (error) {
      return failure(res, error, 'Photo search is unavailable right now. Try again shortly.');
    }
  });

  /**
   * Makes a store-ready copy of a photo: an uploaded one (our storage) or one picked in the finder
   * (then with its credit). Nothing on a product changes until the admin saves it.
   */
  router.post('/admin/photos/prepare', requireCatalog, async (req: any, res) => {
    const parsed = z.object({ image_url: z.string().url().max(2000), credit: creditSchema.optional() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Choose a photo first.' });
    if (!parsed.data.credit && !parsed.data.image_url.startsWith(publicPrefix)) {
      return res.status(400).json({ error: 'Upload the photo first, or pick one in the photo finder.' });
    }
    try {
      const stored = await storeClean(await downloadPhoto(parsed.data.image_url));
      if (parsed.data.credit) {
        const { error } = await db.from('photo_credits').upsert({ image_url: stored.image_url, ...parsed.data.credit, added_by: req.member?.id ?? null });
        if (error) console.error('Could not save a photo credit:', error.message);
      }
      return res.json(stored);
    } catch (error) {
      return failure(res, error, 'Could not prepare this photo.');
    }
  });

  /** Puts a prepared photo on a catalog option (and so on its farm listings); the old one is kept for undo. */
  router.put('/admin/photos/catalog/:id', requireCatalog, async (req, res) => {
    const id = z.string().uuid().safeParse(req.params.id);
    const body = z.object({ image_url: z.string().url().max(2000) }).safeParse(req.body);
    if (!id.success || !body.success || !body.data.image_url.startsWith(publicPrefix)) {
      return res.status(400).json({ error: 'Choose a prepared photo for this product.' });
    }
    const { data: current, error: readError } = await db.from('catalog_products').select('id, image_url, image_original_url').eq('id', id.data).maybeSingle();
    if (readError) return res.status(500).json({ error: 'Could not load this product.' });
    if (!current) return res.status(404).json({ error: 'Product not found.' });
    const { error } = await db.from('catalog_products').update({
      image_url: body.data.image_url,
      image_original_url: current.image_original_url ?? current.image_url,
    }).eq('id', id.data);
    if (error) return res.status(500).json({ error: 'Could not save the photo.' });
    return res.json({ id: id.data, image_url: body.data.image_url });
  });

  /** How a photo sits on the shop card: auto, fill the card, or whole on white. Shops update within five minutes. */
  router.put('/admin/photos/display', requireCatalog, async (req, res) => {
    const body = z.object({ image_url: z.string().url().max(2000), fit: z.enum(['auto', 'fill', 'white']) }).safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'Choose how this photo should sit on the card.' });
    const { error } = await db.from('photo_display').upsert({ ...body.data, updated_at: new Date().toISOString() });
    if (error) return res.status(500).json({ error: 'Could not save this choice.' });
    onPhotosChanged?.();
    return res.json(body.data);
  });

  /** Hides a photo from the shop (wrong product) or shows it again. */
  router.put('/admin/photos/visibility', requireCatalog, async (req, res) => {
    const body = z.object({
      image_url: z.string().url().max(2000),
      hidden: z.boolean(),
      reason: z.string().trim().max(200).optional(),
    }).safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'Choose a photo first.' });
    const { error } = await db.from('photo_display').upsert({
      image_url: body.data.image_url,
      hidden: body.data.hidden,
      hidden_reason: body.data.hidden ? body.data.reason ?? 'Shows a different product' : null,
      updated_at: new Date().toISOString(),
    });
    if (error) return res.status(500).json({ error: 'Could not save this change.' });
    onPhotosChanged?.();
    return res.json({ image_url: body.data.image_url, hidden: body.data.hidden });
  });

  /**
   * Approves or rejects a proposed replacement photo. Approving puts it on the product (the old
   * photo is kept for undo); nothing changes on the product before that.
   */
  router.post('/admin/photos/proposals/:id/review', requireCatalog, async (req: any, res) => {
    const id = z.string().uuid().safeParse(req.params.id);
    const body = z.object({ approve: z.boolean() }).safeParse(req.body);
    if (!id.success || !body.success) return res.status(400).json({ error: 'Choose approve or reject.' });
    const { data: proposal, error: readError } = await db.from('photo_proposals')
      .select('id, catalog_product_id, image_url, status').eq('id', id.data).maybeSingle();
    if (readError) return res.status(500).json({ error: 'Could not load this photo.' });
    if (!proposal) return res.status(404).json({ error: 'This photo was not found.' });
    if (proposal.status !== 'pending') return res.status(409).json({ error: 'This photo was already reviewed.' });
    if (body.data.approve) {
      const { data: current, error: productError } = await db.from('catalog_products')
        .select('image_url, image_original_url').eq('id', proposal.catalog_product_id).maybeSingle();
      if (productError || !current) return res.status(500).json({ error: 'Could not load the product.' });
      const { error } = await db.from('catalog_products').update({
        image_url: proposal.image_url,
        image_original_url: current.image_original_url ?? current.image_url,
      }).eq('id', proposal.catalog_product_id);
      if (error) return res.status(500).json({ error: 'Could not put this photo on the product.' });
      // Farm listings copy the catalog photo; move the ones still showing the old one (or none).
      const listings = current.image_url
        ? db.from('products').update({ image_url: proposal.image_url }).eq('catalog_product_id', proposal.catalog_product_id).or(`image_url.is.null,image_url.eq.${JSON.stringify(current.image_url)}`)
        : db.from('products').update({ image_url: proposal.image_url }).eq('catalog_product_id', proposal.catalog_product_id).is('image_url', null);
      const { error: listingError } = await listings;
      if (listingError) console.error('Could not move listings to the approved photo:', listingError.message);
    }
    const { error } = await db.from('photo_proposals').update({
      status: body.data.approve ? 'approved' : 'rejected',
      reviewed_at: new Date().toISOString(),
      reviewed_by: req.member?.id ?? null,
    }).eq('id', proposal.id).eq('status', 'pending');
    if (error) return res.status(500).json({ error: 'Could not save the review.' });
    onPhotosChanged?.();
    return res.json({ id: proposal.id, status: body.data.approve ? 'approved' : 'rejected' });
  });

  /** Brings back the photo the product had before it was cleaned or replaced. */
  router.post('/admin/photos/catalog/:id/revert', requireCatalog, async (req, res) => {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: 'Invalid product.' });
    const { data: current, error: readError } = await db.from('catalog_products').select('id, image_original_url').eq('id', id.data).maybeSingle();
    if (readError) return res.status(500).json({ error: 'Could not load this product.' });
    if (!current?.image_original_url) return res.status(409).json({ error: 'There is no earlier photo to bring back.' });
    const { error } = await db.from('catalog_products').update({ image_url: current.image_original_url, image_original_url: null }).eq('id', id.data);
    if (error) return res.status(500).json({ error: 'Could not bring back the earlier photo.' });
    return res.json({ id: id.data, image_url: current.image_original_url });
  });

  /** Every product on sale with its photo's state: missing, small, background not white, or good. */
  router.get('/admin/photos/audit', requireCatalog, async (_req, res) => {
    const { data: rows, error } = await db.from('catalog_products')
      .select('id, name, image_url, image_original_url, color, variety, product_families(name)')
      .eq('price_approved', true)
      .order('name');
    if (error) return res.status(500).json({ error: 'Could not load products.' });
    const urls = (rows ?? []).map((row: any) => row.image_url).filter(Boolean) as string[];
    const [{ data: checks }, { data: choices }, { data: credits }] = await Promise.all([
      urls.length ? db.from('photo_checks').select('*').in('image_url', urls) : Promise.resolve({ data: [] as any[] }),
      urls.length ? db.from('photo_display').select('image_url, fit, hidden, hidden_reason').in('image_url', urls) : Promise.resolve({ data: [] as any[] }),
      urls.length ? db.from('photo_credits').select('image_url, source, author, license, page_url').in('image_url', urls) : Promise.resolve({ data: [] as any[] }),
    ]);
    const checkBy = new Map<string, PhotoCheck>((checks ?? []).map((row: any) => [row.image_url, row]));
    // Measure photos not seen before (a few per request keeps the page quick).
    // Photos measured before the picture box was recorded are measured again.
    const unchecked = [...new Set(urls.filter((url) => !checkBy.get(url)?.content))].slice(0, 30);
    await mapLimit(unchecked, 4, async (url) => {
      try {
        const check = await checkPhoto(await downloadPhoto(url, 8 * 1024 * 1024));
        checkBy.set(url, check);
        await saveCheck(url, check);
      } catch {
        /* an unreadable photo is reported as missing below */
      }
    });
    const creditBy = new Map((credits ?? []).map((row: any) => [row.image_url, row]));
    const choiceBy = new Map<string, PhotoFitChoice>((choices ?? []).map((row: any) => [row.image_url, row.fit]));
    const hiddenBy = new Map<string, string | null>((choices ?? []).filter((row: any) => row.hidden).map((row: any) => [row.image_url, row.hidden_reason ?? null]));
    const { data: proposals } = await db.from('photo_proposals').select('id, catalog_product_id, image_url, note, created_at').eq('status', 'pending');
    const proposalBy = new Map<string, any>((proposals ?? []).map((row: any) => [row.catalog_product_id, row]));
    const items = (rows ?? []).map((row: any) => {
      const check = row.image_url ? checkBy.get(row.image_url) ?? null : null;
      const status = !row.image_url || !check ? 'missing'
        : Math.min(check.width, check.height) < 600 ? 'small'
          : check.white_border < 85 ? 'background' : 'good';
      return {
        id: row.id,
        name: row.name,
        family: row.product_families?.name ?? null,
        color: row.color,
        variety: row.variety,
        image_url: row.image_url,
        can_revert: Boolean(row.image_original_url),
        cleaned: Boolean(row.image_url && CLEAN_PHOTO_PATTERN.test(row.image_url)),
        check,
        credit: row.image_url ? creditBy.get(row.image_url) ?? null : null,
        /** The staff choice for the shop card, and what shoppers see with it. */
        fit_choice: (row.image_url && choiceBy.get(row.image_url)) || 'auto',
        fit: photoFit(check, (row.image_url && choiceBy.get(row.image_url)) || 'auto'),
        frame: check ? photoFrame(check, photoFit(check, (row.image_url && choiceBy.get(row.image_url)) || 'auto')) : null,
        /** Hidden from the shop because it shows the wrong product. */
        hidden: Boolean(row.image_url && hiddenBy.has(row.image_url)),
        hidden_reason: row.image_url ? hiddenBy.get(row.image_url) ?? null : null,
        /** A replacement photo waiting for approval. */
        proposal: proposalBy.get(row.id) ?? null,
        status: row.image_url && hiddenBy.has(row.image_url) ? 'hidden' : status,
      };
    });
    return res.json({ items, ai: Boolean(anthropic) });
  });

  /**
   * Cleans the next few photos that are not cleaned yet: white background where it is plain,
   * trimmed, centred and sized. The admin page calls it until nothing remains.
   */
  router.post('/admin/photos/clean-batch', requireCatalog, async (req, res) => {
    const options = z.object({
      limit: z.number().int().min(1).max(10).default(6),
      /** Products that failed in this run, so they are not tried again and again. */
      skip: z.array(z.string().uuid()).max(300).default([]),
    }).safeParse(req.body ?? {});
    const skip = new Set(options.success ? options.data.skip : []);
    const { data: rows, error } = await db.from('catalog_products')
      .select('id, name, image_url, image_original_url')
      .eq('price_approved', true)
      .not('image_url', 'is', null);
    if (error) return res.status(500).json({ error: 'Could not load products.' });
    const pending = (rows ?? []).filter((row: any) => !CLEAN_PHOTO_PATTERN.test(row.image_url) && !skip.has(row.id));
    const batch = pending.slice(0, options.success ? options.data.limit : 6);
    const results = await mapLimit(batch, 2, async (row: any) => {
      try {
        const stored = await storeClean(await downloadPhoto(row.image_url));
        const { error: updateError } = await db.from('catalog_products').update({
          image_url: stored.image_url,
          image_original_url: row.image_original_url ?? row.image_url,
        }).eq('id', row.id).eq('image_url', row.image_url);
        if (updateError) throw new Error(updateError.message);
        return { id: row.id, name: row.name, ok: true, image_url: stored.image_url, report: stored.report };
      } catch (cause) {
        return { id: row.id, name: row.name, ok: false, error: cause instanceof PhotoError ? cause.message : 'Could not clean this photo.' };
      }
    });
    const failed = results.filter((item) => !item.ok).length;
    return res.json({ results, remaining: pending.length - batch.length, failed });
  });

  return router;
}
