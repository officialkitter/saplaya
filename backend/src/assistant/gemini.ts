import { runTool, toolDefinitions, type ToolContext } from './tools.js';

/** The standard (free) Saplaya Intelligence model. Override with GEMINI_MODEL. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export type GeminiPart = {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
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
export async function runGeminiTurn({ apiKey, model, system, contents, tools, onText, signal, fetchImpl, maxIterations = 8 }: GeminiTurnInput) {
  const doFetch: GeminiFetch = fetchImpl ?? ((url, init) => fetch(url, init) as any);
  let text = '';
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    const response = await doFetch(`${API_BASE}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        tools: geminiTools(),
        generationConfig: { maxOutputTokens: 2048, temperature: 0.6 },
      }),
      signal,
    });
    if (!response.ok || !response.body) {
      const detail = await response.text().catch(() => '');
      throw new GeminiError(`Gemini request failed (${response.status}): ${detail.slice(0, 300)}`, response.status);
    }

    const parts: GeminiPart[] = [];
    let finishReason = '';
    for await (const chunk of readEvents(response.body)) {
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

    const responses: GeminiPart[] = [];
    for (const { functionCall } of calls) {
      const call = functionCall!;
      let outcome;
      try {
        outcome = await runTool(call.name, call.args ?? {}, tools);
      } catch (error) {
        console.error('Assistant tool failed:', call.name, error instanceof Error ? error.message : error);
        outcome = { content: 'The tool failed. Apologise briefly and offer handoff_to_human.', isError: true };
      }
      responses.push({ functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: outcome.isError ? { error: outcome.content } : { result: outcome.content } } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  return { stopReason: 'max_iterations', text };
}
