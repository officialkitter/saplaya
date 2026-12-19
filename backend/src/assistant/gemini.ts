import { runTools, toolDefinitions, type ToolContext } from './tools.js';

/** The standard (free) Saplaya Intelligence model: fast and generally available. Override with GEMINI_MODEL. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';
/** Tried in order when the main model is overloaded, rate limited or slow. Override with GEMINI_FALLBACK_MODELS. */
export const DEFAULT_GEMINI_FALLBACKS = ['gemini-3.6-flash', 'gemini-3.8-flash'];
/** Statuses worth trying another model for: rate limits, overload and server errors. */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
/** How long to wait for a model to start answering before trying the next one. */
const FIRST_BYTE_MS = 20_000;

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export type GeminiPart = {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
  /** A photo sent with the shopper's message. */
  inlineData?: { mimeType: string; data: string };
};
export type GeminiContent = { role: 'user' | 'model'; parts: GeminiPart[] };

/** An HTTP error from Gemini, with the status the router uses to tell account problems from blips. */
export class GeminiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'GeminiError';
  }
}

/** Fetch-like function, so tests can script the model. */
export type GeminiFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  body: ReadableStream<Uint8Array> | null;
  text: () => Promise<string>;
}>;

type Schema = { type?: string; properties?: Record<string, Schema>; required?: string[]; enum?: unknown[]; items?: Schema; description?: string };

/** Gemini accepts an OpenAPI subset: keep the supported keys and drop empty objects. */
function toGeminiSchema(schema: Schema): Schema | undefined {
  if (schema.type === 'object' && (!schema.properties || Object.keys(schema.properties).length === 0)) return undefined;
  const out: Schema = {};
  if (schema.type) out.type = schema.type;
  if (schema.description) out.description = schema.description;
  if (schema.enum) out.enum = schema.enum;
  if (schema.items) out.items = toGeminiSchema(schema.items);
  if (schema.properties) {
    out.properties = Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, toGeminiSchema(value) ?? { type: 'object' }]));
  }
  if (schema.required?.length) out.required = schema.required;
  return out;
}

export function geminiTools() {
  return [{
    functionDeclarations: toolDefinitions().map((tool) => {
      const parameters = toGeminiSchema(tool.input_schema as Schema);
      return { name: tool.name, description: tool.description, ...(parameters ? { parameters } : {}) };
    }),
  }];
}

/** Reads a server-sent-events body and yields each JSON payload. */
async function* readEvents(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    const blocks = pending.split(/\r?\n\r?\n/);
    pending = blocks.pop() ?? '';
    for (const block of blocks) {
      const data = block.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('');
      if (data) yield JSON.parse(data);
    }
  }
  const tail = pending.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('');
  if (tail) yield JSON.parse(tail);
}

export type GeminiTurnInput = {
  apiKey: string;
  model: string;
  /** Other models to try, in order, when one is overloaded or slow. */
  fallbackModels?: string[];
  system: string;
  /** Full history including the new user message. Appended to in place. */
  contents: GeminiContent[];
  tools: ToolContext;
  onText: (delta: string) => void;
  signal?: AbortSignal;
  fetchImpl?: GeminiFetch;
  maxIterations?: number;
};

/**
 * One turn with Gemini: stream the reply, run any function calls, loop until the model answers.
 * The model's parts are stored unchanged (thought signatures included), as Gemini requires.
 */
/** Thinking level for every turn; drops to "low" for good if a model rejects "minimal". */
let thinkingLevel = 'minimal';

export async function runGeminiTurn({ apiKey, model, fallbackModels = [], system, contents, tools, onText, signal, fetchImpl, maxIterations = 8 }: GeminiTurnInput) {
  const doFetch: GeminiFetch = fetchImpl ?? ((url, init) => fetch(url, init) as any);
  const models = [model, ...fallbackModels.filter((name) => name && name !== model)];
  /** Index of the model in use; once one answers, the rest of the turn stays with it. */
  let active = 0;

  /** Starts a streamed request, moving to the next model on overload, rate limits or a slow start. */
  const open = async (body: string) => {
    let lastError: GeminiError | null = null;
    for (; active < models.length; active += 1) {
      const attempt = new AbortController();
      const relay = () => attempt.abort();
      signal?.addEventListener('abort', relay, { once: true });
      const slow = setTimeout(() => attempt.abort(), FIRST_BYTE_MS);
      try {
        const response = await doFetch(`${API_BASE}/models/${encodeURIComponent(models[active])}:streamGenerateContent?alt=sse`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body,
          signal: attempt.signal,
        });
        if (response.ok && response.body) return response.body;
        const detail = await response.text().catch(() => '');
        lastError = new GeminiError(`Gemini ${models[active]} failed (${response.status}): ${detail.slice(0, 300)}`, response.status);
        if (!RETRYABLE.has(response.status)) throw lastError;
      } catch (error) {
        if (signal?.aborted) throw error;
        if (error instanceof GeminiError && !RETRYABLE.has(error.status)) throw error;
        lastError = error instanceof GeminiError ? error : new GeminiError(`Gemini ${models[active]} did not answer in time.`, 504);
      } finally {
        clearTimeout(slow);
        signal?.removeEventListener('abort', relay);
      }
      console.error('Saplaya assistant is trying another model:', lastError?.message);
    }
    throw lastError ?? new GeminiError('No Gemini model is available.', 503);
  };

  let text = '';
  // The least thinking answers fastest (shoppers expect a reply within a second or two).
  // A model that does not accept "minimal" is asked again with "low", and remembered.
  const request = (level: string) => JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents,
    tools: geminiTools(),
    generationConfig: { maxOutputTokens: 2048, temperature: 0.6, thinkingConfig: { thinkingLevel: level } },
  });
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    let responseBody;
    try {
      responseBody = await open(request(thinkingLevel));
    } catch (error) {
      if (thinkingLevel === 'low' || !(error instanceof GeminiError) || error.status !== 400 || !/thinking/i.test(error.message)) throw error;
      thinkingLevel = 'low';
      responseBody = await open(request(thinkingLevel));
    }

    const parts: GeminiPart[] = [];
    let finishReason = '';
    for await (const chunk of readEvents(responseBody)) {
      const candidate = chunk?.candidates?.[0];
      if (candidate?.finishReason) finishReason = candidate.finishReason;
      for (const part of (candidate?.content?.parts ?? []) as GeminiPart[]) {
        const last = parts.at(-1);
        // Merge streamed text pieces; keep anything carrying a signature or a call as its own part.
        if (part.text !== undefined && !part.thought && !part.functionCall && last && last.text !== undefined && !last.thought && !last.functionCall && !part.thoughtSignature && !last.thoughtSignature) {
          last.text += part.text;
        } else {
          parts.push({ ...part });
        }
        if (part.text && !part.thought) {
          text += part.text;
          onText(part.text);
        }
      }
    }
    if (finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT' || finishReason === 'BLOCKLIST') {
      return { stopReason: 'refusal', text };
    }
    if (!parts.length) return { stopReason: finishReason || 'empty', text };
    contents.push({ role: 'model', parts });

    const calls = parts.filter((part) => part.functionCall);
    if (!calls.length) return { stopReason: finishReason === 'MAX_TOKENS' ? 'max_tokens' : 'end_turn', text };

    const outcomes = await runTools(
      calls.map(({ functionCall }) => ({ name: functionCall!.name, input: functionCall!.args ?? {} })),
      tools,
      (name, error) => {
        console.error('Assistant tool failed:', name, error instanceof Error ? error.message : error);
        return { content: 'The tool failed. Apologise briefly and offer handoff_to_human.', isError: true };
      },
      (outcome) => outcome,
    );
    const responses: GeminiPart[] = calls.map(({ functionCall }, index) => {
      const call = functionCall!;
      const outcome = outcomes[index];
      return { functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: outcome.isError ? { error: outcome.content } : { result: outcome.content } } };
    });
    contents.push({ role: 'user', parts: responses });
  }
  return { stopReason: 'max_iterations', text };
}
