/** One-shot Gemini calls that must answer in JSON (meal plans, voice transcripts). */

/** Statuses worth trying the next model for. */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

/** Asks Gemini for a JSON answer, trying the fallback models when one is busy. */
export async function geminiJson({ apiKey, models, prompt, parts, schema, fetchImpl = fetch, timeoutMs = 30_000, maxOutputTokens = 4096 }: {
  apiKey: string;
  models: string[];
  prompt: string;
  /** Extra parts sent before the prompt, such as recorded audio. */
  parts?: Record<string, unknown>[];
  maxOutputTokens?: number;
  schema: Record<string, unknown>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<unknown> {
  let lastError: Error = new Error('No model is available.');
  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [...(parts ?? []), { text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: parts?.length ? 0 : 0.7, maxOutputTokens, thinkingConfig: { thinkingLevel: 'low' } },
        }),
      });
      if (!response.ok) {
        lastError = new Error(`Gemini ${model} answered ${response.status}.`);
        if (RETRYABLE.has(response.status)) continue;
        throw lastError;
      }
      const body: any = await response.json();
      const text = (body?.candidates?.[0]?.content?.parts ?? []).filter((part: any) => !part.thought).map((part: any) => part.text ?? '').join('');
      return JSON.parse(text);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (controller.signal.aborted || lastError instanceof SyntaxError) continue;
      if (!/answered (429|5\d\d)/.test(lastError.message)) throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}
