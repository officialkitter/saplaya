import express, { Router, type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { geminiJson } from '../gemini-json.js';
import { createRateLimiter } from '../public-forms.js';
import { contextNote, redactSensitive, runTurn, STANDARD_PROMPT, type BetaMessageParam, type StreamingClient } from './agent.js';
import { runGeminiTurn, type GeminiContent, type GeminiFetch } from './gemini.js';
import { PACKAGE_VALUES, type BasketLine, type MemoryStore, type ShopApi, type ToolState } from './tools.js';

type Middleware = (req: Request, res: Response, next: NextFunction) => unknown;
type AssistantRequest = Request & { userId?: string; isAnonymous?: boolean };

type Deps = {
  db: SupabaseClient;
  requireUser: Middleware;
  /** Saplaya Intelligence Pro (Claude). Null when no Claude credentials are configured. */
  client: StreamingClient | null;
  model: string;
  /** Pro is a paid tier; until subscriptions launch it stays off in production. Defaults to on. */
  proEnabled?: boolean;
  /** Standard Saplaya Intelligence (Gemini), free for everyone. Null when no Gemini key is configured. */
  standard?: { apiKey: string; model: string; fallbackModels?: string[]; fetchImpl?: GeminiFetch; /** For one-shot JSON calls (transcripts); tests script it. */ jsonFetch?: typeof fetch } | null;
  /** Calls the shop API with the shopper's bearer token. */
  shopApi: (token: string) => ShopApi;
  limiter?: (key: string) => { allowed: boolean; retryAfter: number };
  /** Pro passes and daily limits. Without it everyone may use every available model without limits (tests, local). */
  access?: {
    proUntil: (userId: string) => Promise<string | null>;
    claim: (userId: string, voice: boolean, pro: boolean) => Promise<{ allowed: boolean; messages: number; voice: number }>;
    /** Counts photos for today; Standard has a daily limit. */
    claimImages?: (userId: string, count: number, pro: boolean) => Promise<{ allowed: boolean; images: number; limit: number | null }>;
  };
  now?: () => number;
};

/** Long conversations start fresh instead of growing without bound. */
const MAX_STORED_MESSAGES = 80;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export const turnInput = z.object({
  session_id: z.string().uuid().optional(),
  text: z.string().trim().max(1000).default(''),
  /** Photos with the message, already made small by the app (JPEG, PNG or WebP, base64). */
  images: z.array(z.object({
    mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    data: z.string().min(100).max(1_400_000).regex(/^[A-Za-z0-9+/]+=*$/),
  })).max(3).default([]),
  /** Personal settings: how to address the shopper, what they said about themselves, answer length and language. */
  nickname: z.string().trim().max(40).optional().catch(undefined),
  about: z.string().trim().max(400).optional().catch(undefined),
  style: z.enum(['short', 'balanced', 'detailed']).optional().catch(undefined),
  reply_language: z.string().trim().max(35).regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/).optional().catch(undefined),
  /** The browser or device language (BCP 47), a hint only. Replies follow the language the person uses. */
  language: z.string().trim().max(35).regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/).optional().catch(undefined),
  memory: z.boolean().default(false),
  /** The delivery place the shopper set or allowed us to detect. */
  place: z.string().trim().max(160).optional().catch(undefined),
  /** The device IANA time zone, so times are the shopper's own. */
  time_zone: z.string().max(64).regex(/^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)*$/).optional().catch(undefined),
  /** Which Saplaya Intelligence model to use. Defaults to the standard one when it is configured. */
  tier: z.enum(['standard', 'pro']).optional(),
  /** Spoken rather than typed; counts toward the daily voice limit on Standard. */
  voice: z.boolean().default(false),
  basket: z.array(z.object({
    product_id: z.string().uuid(),
    qty: z.number().positive().max(10000),
    pkg: z.enum(PACKAGE_VALUES).optional(),
    name: z.string().max(160).optional(),
    unit: z.string().max(40).optional(),
  })).max(100).default([]),
});

const ACCOUNT_PAUSE_MS = 10 * 60 * 1000;
const ACCOUNT_ERRORS = new Set([
  'AuthenticationError', 'PermissionDeniedError', 'PaymentRequiredError', 'OrganizationOnHoldError',
  'LinkedOrganizationBillingUnavailableError', 'LinkedOrganizationSpendLimitReachedError',
  'EnforcedSpendLimitReachedError', 'ContractSpendLimitReachedError',
]);

/** Errors that will not go away on retry: the key or the account behind it is not usable. */
export function isAccountProblem(error: unknown) {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 401 || status === 402 || status === 403
    || (status === 400 && error instanceof Error && /API_KEY_INVALID|API key not valid/i.test(error.message))
    || (error instanceof Error && ACCOUNT_ERRORS.has(error.name));
}

type Tier = 'standard' | 'pro';
/** engine: which model wrote the stored history (older sessions were all Claude). */
type StoredState = { turn?: number; lastQuote?: ToolState['lastQuote']; engine?: Tier };

/** Recorded speech the transcriber accepts (the web sends 16 kHz WAV; phones may send M4A/AAC). */
const AUDIO_TYPES = new Set(['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/mpeg', 'audio/mp3', 'audio/aac', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/ogg', 'audio/flac', 'audio/webm']);
/** About 30 seconds of 16 kHz WAV. */
const MAX_AUDIO_BYTES = 1_200_000;

export const TRANSCRIBE_PROMPT = [
  'Transcribe this short voice message to a shopping assistant called Saplaya.',
  'Write exactly what was said, word for word, in the language and script it was spoken in. Never translate. Keep mixed languages as spoken (for example Swahili with English words).',
  'Accuracy matters more than smooth text: do not guess or replace words, and never add products, numbers or quantities that were not clearly said. If a word is unclear, write it as it sounds.',
  'Leave out the wake word at the start if present ("Saplaya", "hey Saplaya", "supplier").',
  'If there is no clear speech (silence, noise or music), return an empty text.',
  'language: the BCP 47 code of the main language spoken (for example sw, en, fr, ar, zh, hi, pt).',
].join('\n');

const TRANSCRIPT_SCHEMA = {
  type: 'object',
  properties: { text: { type: 'string' }, language: { type: 'string' } },
  required: ['text', 'language'],
};

export const TIER_NAMES: Record<Tier, string> = { standard: 'Saplaya', pro: 'Saplaya Pro' };

const LANG_TAG = /<lang>\s*([A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*)\s*<\/lang>\s*/;
/** Text that could still grow into a full language tag, so it is held back until it does or does not. */
const PARTIAL_TAG = /<(?:l(?:a(?:n(?:g(?:>[A-Za-z0-9\s-]{0,20}(?:<(?:\/(?:l(?:a(?:n(?:g)?)?)?)?)?)?)?)?)?)?)?$/;

/**
 * Removes the <lang>xx</lang> tag the model starts each reply with, reporting the language once
 * per tag. Everything else passes through as it streams.
 */
export function languageTagFilter(onText: (delta: string) => void, onLanguage: (language: string) => void) {
  let pending = '';
  const emit = (text: string) => { if (text) onText(text); };
  return {
    push(delta: string) {
      pending += delta;
      for (let match = LANG_TAG.exec(pending); match; match = LANG_TAG.exec(pending)) {
        emit(pending.slice(0, match.index));
        onLanguage(match[1]);
        pending = pending.slice(match.index + match[0].length);
      }
      const partial = PARTIAL_TAG.exec(pending);
      if (partial && pending.length - partial.index < 40) {
        emit(pending.slice(0, partial.index));
        pending = pending.slice(partial.index);
      } else {
        emit(pending);
        pending = '';
      }
    },
    flush() {
      emit(pending);
      pending = '';
    },
  };
}

export function createAssistantRouter({ db, requireUser, client, model, proEnabled = true, standard = null, shopApi, limiter, access, now = Date.now }: Deps) {
  const router = Router();
  const limit = limiter ?? createRateLimiter({ windowMs: 60_000, perKey: 20, global: 600 });
  /** Pro has no daily limit; this only stops runaway clients. */
  const proLimit = createRateLimiter({ windowMs: 60_000, perKey: 60, global: 600 });
  let lastCleanup = 0;
  /** While a provider rejects its key (on hold, unpaid, revoked), hide that model instead of failing each shopper. */
  const pausedUntil: Record<Tier, number> = { standard: 0, pro: 0 };
  const tierAvailable = (tier: Tier) => now() >= pausedUntil[tier] && (tier === 'standard' ? standard !== null : client !== null && proEnabled);
  const isAvailable = () => tierAvailable('standard') || tierAvailable('pro');

  router.get('/assistant/status', (_req, res) => {
    res.json({
      available: isAvailable(),
      default_tier: standard ? 'standard' : 'pro',
      tiers: [
        { id: 'standard', name: TIER_NAMES.standard, available: tierAvailable('standard') },
        { id: 'pro', name: TIER_NAMES.pro, available: tierAvailable('pro') },
      ],
    });
  });

  /**
   * Speech in any language to text. Browsers recognise only one chosen language at a time, so the
   * app records the sentence and Gemini writes it down in whatever language was spoken.
   */
  router.post('/assistant/transcribe', express.raw({ type: () => true, limit: MAX_AUDIO_BYTES }), requireUser, async (req: AssistantRequest, res) => {
    const mime = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    const audio = req.body;
    if (!AUDIO_TYPES.has(mime) || !Buffer.isBuffer(audio) || audio.length < 1000) return res.status(400).json({ error: 'No speech was recorded.' });
    if (!standard || !tierAvailable('standard')) return res.status(503).json({ error: 'Voice is not available right now. Please type instead.' });
    const rate = limit(`transcribe:${req.userId}`);
    if (!rate.allowed) return res.status(429).json({ error: 'Too many messages. Please wait a moment.' });
    try {
      const raw = await geminiJson({
        apiKey: standard.apiKey,
        models: [standard.model, ...(standard.fallbackModels ?? [])],
        parts: [{ inlineData: { mimeType: mime === 'audio/x-wav' || mime === 'audio/wave' ? 'audio/wav' : mime, data: audio.toString('base64') } }],
        prompt: TRANSCRIBE_PROMPT,
        schema: TRANSCRIPT_SCHEMA,
        maxOutputTokens: 4096,
        timeoutMs: 20_000,
        // Tested on accented Swahili: the model's own thinking got every word right; less thinking guessed products.
        thinking: 'model',
        ...(standard.jsonFetch ? { fetchImpl: standard.jsonFetch } : {}),
      }) as { text?: unknown; language?: unknown };
      const text = typeof raw?.text === 'string' ? raw.text.trim().slice(0, 1000) : '';
      const language = typeof raw?.language === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(raw.language.trim()) ? raw.language.trim() : null;
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ text, language });
    } catch (error) {
      console.error('Transcription failed:', error instanceof Error ? error.message : error);
      return res.status(502).json({ error: 'Saplaya could not hear that clearly. Please try again.' });
    }
  });

  router.post('/assistant/turn', requireUser, async (req: AssistantRequest, res) => {
    const userId = req.userId!;
    const parsed = turnInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid message.' });
    const input = parsed.data;
    if (!input.text && !input.images.length) return res.status(400).json({ error: 'Invalid message.' });
    // Start loading the conversation and memory now, while the pass and limits are checked.
    const memoryWanted = input.memory && req.isAnonymous !== true;
    const sessionLoad = input.session_id
      ? Promise.resolve(db.from('assistant_sessions').select('id, messages, state').eq('id', input.session_id).eq('user_id', userId).maybeSingle())
      : null;
    const memoryLoad = memoryWanted
      ? Promise.resolve(db.from('assistant_memory').select('key, value').eq('user_id', userId).limit(30))
      : null;
    // Never leave a rejected early load unhandled when the turn stops before using it.
    sessionLoad?.catch(() => {});
    memoryLoad?.catch(() => {});
    let isPro = !access;
    if (access) {
      try {
        isPro = (await access.proUntil(userId)) !== null;
      } catch (error) {
        console.error('Could not check the Pro pass:', error instanceof Error ? error.message : error);
        return res.status(503).json({ error: 'The assistant is not available right now.' });
      }
    }
    const rate = (isPro && access ? proLimit : limit)(userId);
    if (!rate.allowed) return res.status(429).json({ error: 'Too many messages. Please wait a moment.' });
    const tier: Tier = input.tier ?? (standard ? 'standard' : 'pro');
    if (tier === 'pro' && !isPro) return res.status(402).json({ error: `${TIER_NAMES.pro} is for Pro members.`, code: 'pro_required' });
    if (!tierAvailable(tier)) return res.status(503).json({ error: 'The assistant is not available right now.' });
    if (access?.claimImages && input.images.length) {
      try {
        const photos = await access.claimImages(userId, input.images.length, isPro);
        if (!photos.allowed) {
          return res.status(429).json({
            error: `You have sent today’s ${photos.limit ?? ''} free photos. Get Pro to send more, or describe it in words.`.replace('  ', ' '),
            code: 'photo_limit',
          });
        }
      } catch (error) {
        console.error('Could not count assistant photos:', error instanceof Error ? error.message : error);
        return res.status(503).json({ error: 'The assistant is not available right now.' });
      }
    }
    if (access) {
      let usage;
      try {
        usage = await access.claim(userId, input.voice, isPro);
      } catch (error) {
        console.error('Could not count the assistant message:', error instanceof Error ? error.message : error);
        return res.status(503).json({ error: 'The assistant is not available right now.' });
      }
      if (!usage.allowed) {
        return res.status(429).json({
          error: input.voice ? 'You have used today’s free voice messages. Type instead, or get Pro for unlimited voice.' : 'You have used today’s free messages. Get Pro for unlimited chats, or come back tomorrow.',
          code: 'daily_limit',
        });
      }
    }
    const token = req.headers.authorization!.replace(/^Bearer\s+/i, '');
    const signedIn = req.isAnonymous !== true;
    const memoryEnabled = input.memory && signedIn;
    const started = now();

    if (started - lastCleanup > 60 * 60 * 1000) {
      lastCleanup = started;
      void db.from('assistant_sessions').delete().lt('updated_at', new Date(started - RETENTION_MS).toISOString())
        .then(({ error }) => { if (error) console.error('Assistant session cleanup failed:', error.message); });
    }

    let sessionId: string | null = null;
    let history: unknown[] = [];
    let stored: StoredState = {};
    if (input.session_id) {
      const { data, error } = await sessionLoad!;
      if (error) {
        console.error('Could not load assistant session:', error.message);
        return res.status(503).json({ error: 'The assistant is not available right now.' });
      }
      const previous = (data?.state ?? {}) as StoredState;
      // A conversation continues only with the model that wrote it; switching models starts fresh.
      if (data && Array.isArray(data.messages) && data.messages.length < MAX_STORED_MESSAGES && (previous.engine ?? 'pro') === tier) {
        sessionId = data.id;
        history = data.messages;
        stored = previous;
      }
    }

    const memory: Record<string, string> = {};
    if (memoryEnabled) {
      const { data } = await memoryLoad!;
      for (const row of data ?? []) memory[row.key] = row.value;
    }
    const memoryStore: MemoryStore = {
      enabled: memoryEnabled,
      remember: async (key, value) => {
        const { error } = await db.from('assistant_memory').upsert({ user_id: userId, key, value, updated_at: new Date(now()).toISOString() });
        if (error) throw new Error(error.message);
      },
      forget: async (key) => {
        let query = db.from('assistant_memory').delete().eq('user_id', userId);
        if (key) query = query.eq('key', key);
        const { error } = await query;
        if (error) throw new Error(error.message);
      },
    };

    const heard = redactSensitive(input.text);
    /** What the model reads when only photos were sent. */
    const asked = heard || 'Here is a photo. Tell me briefly what you see and how you can help with it.';
    const basket: BasketLine[] = input.basket.map((line) => ({ ...line }));
    const state: ToolState = { turn: (stored.turn ?? 0) + 1, basket, lastQuote: stored.lastQuote ?? null, latestUserText: heard };
    const note = contextNote({
      basket, signedIn, memoryEnabled, memory, language: input.language, place: input.place ? redactSensitive(input.place) : undefined, timeZone: input.time_zone, now: new Date(started),
      nickname: input.nickname ? redactSensitive(input.nickname) : undefined,
      about: input.about ? redactSensitive(input.about) : undefined,
      style: input.style,
      replyLanguage: input.reply_language,
      photos: input.images.length,
    });
    const userMessage = tier === 'pro'
      ? { role: 'user', content: [{ type: 'text', text: note }, ...input.images.map((image) => ({ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.data } })), { type: 'text', text: asked }] } as BetaMessageParam
      : { role: 'user', parts: [{ text: note }, ...input.images.map((image) => ({ inlineData: { mimeType: image.mime, data: image.data } })), { text: asked }] } as GeminiContent;
    const messages: unknown[] = [...history, userMessage];

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const send = (event: string, data: unknown) => {
      if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const abort = new AbortController();
    res.on('close', () => { if (!res.writableEnded) abort.abort(); });

    send('heard', { text: heard || (input.images.length === 1 ? 'Photo' : `${input.images.length} photos`) });
    const stream = languageTagFilter(
      (delta) => {
        if (firstTextMs === null) firstTextMs = now() - started;
        send('text', { delta });
      },
      (language) => send('lang', { language }),
    );
    let firstTextMs: number | null = null;
    const tools: string[] = [];
    let stopReason = 'error';
    let failure: string | null = null;
    try {
      const toolContext = {
        api: shopApi(token),
        state,
        memory: memoryStore,
        emit: (event: Parameters<Parameters<typeof runTurn>[0]['tools']['emit']>[0]) => {
          if (event.type === 'action') tools.push(event.action.type);
          send(event.type, event.type === 'action' ? event.action : event.card);
        },
      };
      const result = tier === 'pro'
        ? await runTurn({ client: client!, model, messages: messages as BetaMessageParam[], signal: abort.signal, onText: (delta) => stream.push(delta), tools: toolContext })
        : await runGeminiTurn({ apiKey: standard!.apiKey, model: standard!.model, fallbackModels: standard!.fallbackModels, fetchImpl: standard!.fetchImpl, system: STANDARD_PROMPT, contents: messages as GeminiContent[], signal: abort.signal, onText: (delta) => stream.push(delta), tools: toolContext });
      stream.flush();
      stopReason = result.stopReason;
      if (result.stopReason === 'refusal') send('text', { delta: 'Sorry, I can not help with that.' });
    } catch (error) {
      failure = abort.signal.aborted ? 'aborted' : (error instanceof Error ? error.name : 'error');
      if (!abort.signal.aborted) {
        if (isAccountProblem(error)) {
          pausedUntil[tier] = now() + ACCOUNT_PAUSE_MS;
          console.error(`${TIER_NAMES[tier]} paused for ${ACCOUNT_PAUSE_MS / 60_000} minutes: the provider rejected the API key (${failure}). Check the key, billing and status with the provider.`);
        }
        console.error('Assistant turn failed:', error instanceof Error ? error.message : error);
        const status = (error as { status?: unknown } | null)?.status;
        const busy = status === 429 || status === 503 || status === 504 || status === 529;
        send('error', { error: busy
          ? 'Saplaya is busy right now. Please try again in a minute.'
          : 'Sorry, the assistant is not available right now. You can keep shopping as usual.' });
      }
    }

    // Photos are not kept: the stored conversation only notes that they were sent.
    const photoNote = { text: `[The shopper sent ${input.images.length === 1 ? 'a photo' : `${input.images.length} photos`} here; it is no longer available.]` };
    if (input.images.length) {
      if ('content' in userMessage && Array.isArray(userMessage.content)) {
        userMessage.content = (userMessage.content as { type: string }[]).map((block) => (block.type === 'image' ? { type: 'text', text: photoNote.text } : block)) as BetaMessageParam['content'];
      } else if ('parts' in userMessage) {
        userMessage.parts = userMessage.parts.map((part) => (part.inlineData ? photoNote : part));
      }
    }
    const savedState: StoredState = { turn: state.turn, lastQuote: state.lastQuote, engine: tier };
    const record = { user_id: userId, messages, state: savedState, updated_at: new Date(now()).toISOString() };
    const saved = sessionId
      ? await db.from('assistant_sessions').update(record).eq('id', sessionId).eq('user_id', userId).select('id').maybeSingle()
      : await db.from('assistant_sessions').insert(record).select('id').maybeSingle();
    if (saved.error) console.error('Could not save assistant session:', saved.error.message);
    const finalId = saved.data?.id ?? sessionId;

    void db.from('assistant_events').insert({
      session_id: finalId, user_id: userId, first_text_ms: firstTextMs, total_ms: now() - started,
      tools, stop_reason: stopReason, error: failure,
    }).then(({ error }) => { if (error) console.error('Could not record assistant metrics:', error.message); });

    send('done', { session_id: finalId });
    res.end();
  });

  router.get('/me/assistant/memory', requireUser, async (req: AssistantRequest, res) => {
    const { data, error } = await db.from('assistant_memory').select('key, value, updated_at').eq('user_id', req.userId!).order('key');
    if (error) return res.status(500).json({ error: 'Could not load saved preferences.' });
    res.json({ items: data ?? [] });
  });

  /** Deletes one saved preference. */
  router.delete('/me/assistant/memory/:key', requireUser, async (req: AssistantRequest, res) => {
    const key = String(req.params.key ?? '').slice(0, 40);
    const { error } = await db.from('assistant_memory').delete().eq('user_id', req.userId!).eq('key', key);
    if (error) return res.status(500).json({ error: 'Could not delete it. Please try again.' });
    res.json({ deleted: key });
  });

  /** Deletes stored conversations only; saved preferences stay. */
  router.delete('/me/assistant/sessions', requireUser, async (req: AssistantRequest, res) => {
    const { error } = await db.from('assistant_sessions').delete().eq('user_id', req.userId!);
    if (error) return res.status(500).json({ error: 'Could not delete your chats. Please try again.' });
    res.json({ deleted: true });
  });

  /** Deletes saved preferences and every stored conversation for this shopper. */
  router.delete('/me/assistant/memory', requireUser, async (req: AssistantRequest, res) => {
    const [memory, sessions] = await Promise.all([
      db.from('assistant_memory').delete().eq('user_id', req.userId!),
      db.from('assistant_sessions').delete().eq('user_id', req.userId!),
    ]);
    if (memory.error || sessions.error) return res.status(500).json({ error: 'Could not delete everything. Please try again.' });
    res.json({ deleted: true });
  });

  return router;
}

/** Shop API client that calls this same server over loopback with the shopper's token. */
export function loopbackShopApi(baseUrl: string) {
  return (token: string): ShopApi => async (path, init) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: init?.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  };
}
