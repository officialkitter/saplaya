/** One-shot Gemini calls that must answer in JSON (meal plans, voice transcripts). */

/** Statuses worth trying the next model for. */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

/** 'model' leaves thinking to the model: slower, but best for hard audio such as accented speech. */
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'model';

/** Asks Gemini for a JSON answer, trying the fallback models when one is busy. */
export async function geminiJson({ apiKey, models, prompt, parts, schema, fetchImpl = fetch, timeoutMs = 30_000, maxOutputTokens = 4096, thinking = 'low' }: {
  apiKey: string;
  models: string[];
  prompt: string;
  /** Extra parts sent before the prompt, such as recorded audio. */
  parts?: Record<string, unknown>[];
  maxOutputTokens?: number;
  schema: Record<string, unknown>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Less thinking answers sooner. A model that does not accept the level is asked again with "low". */
  thinking?: ThinkingLevel;
}): Promise<unknown> {
  let lastError: Error = new Error('No model is available.');
  for (const model of models) {
    for (const level of thinking === 'low' || thinking === 'model' ? [thinking] : [thinking, 'low']) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [...(parts ?? []), { text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: parts?.length ? 0 : 0.7, maxOutputTokens, ...(level === 'model' ? {} : { thinkingConfig: { thinkingLevel: level } }) },
          }),
        });
        if (response.status === 400 && level !== 'low') {
          const detail = await response.text().catch(() => '');
          if (/thinking/i.test(detail)) continue;
          throw new Error(`Gemini ${model} answered 400.`);
        }
        if (!response.ok) {
          lastError = new Error(`Gemini ${model} answered ${response.status}.`);
          if (RETRYABLE.has(response.status)) break;
          throw lastError;
        }
        const body: any = await response.json();
        const text = (body?.candidates?.[0]?.content?.parts ?? []).filter((part: any) => !part.thought).map((part: any) => part.text ?? '').join('');
        return JSON.parse(text);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        if (controller.signal.aborted || lastError instanceof SyntaxError) break;
        if (!/answered (429|5\d\d)/.test(lastError.message)) throw lastError;
        break;
      } finally {
        clearTimeout(timer);
      }
    }
  }
  throw lastError;
}
