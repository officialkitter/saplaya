import type { Product } from '../types';

/** "Saplaya", "hey Saplaya" or "supplier", allowing for the usual mis-hearings (same as the website). */
export const WAKE_WORD = /(?:^|[\s,.!?])(?:(?:hey|hi|ok|okay|hello|habari|hujambo)\s+)?(?:[sz]a[pb]{1,2}a?\s?l(?:ay(?:a|ah|er)?|ai(?:a|ya)?|ey(?:a|ah)|ya|ia)|s[au]p{1,2}\s?l(?:aya|ayer|ya|ier|yer|eya)s?|sa\s?playa|supply\s?a)(?=$|[\s,.!?])[\s,.!?]*/i;

/** Speech recognition and voices need a region; a reply language alone (e.g. "sw") is not always enough. */
const REGION: Record<string, string> = {
  sw: 'sw-TZ', en: 'en-GB', fr: 'fr-FR', ar: 'ar-SA', pt: 'pt-PT', es: 'es-ES', zh: 'zh-CN', hi: 'hi-IN', de: 'de-DE',
  it: 'it-IT', ja: 'ja-JP', ko: 'ko-KR', ru: 'ru-RU', tr: 'tr-TR', am: 'am-ET', rw: 'rw-RW', so: 'so-SO',
};

export function speechRegion(language: string): string {
  if (language.includes('-')) return language;
  return REGION[language.toLowerCase()] ?? language;
}

/** The phone's language as a BCP 47 tag, e.g. "sw-TZ"; English when unknown. */
export function assistantLanguage(): string {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale;
    return locale && locale !== 'und' ? locale : 'en-GB';
  } catch {
    return 'en-GB';
  }
}

/** Splits streamed text into finished sentences so speech can start before the reply ends. */
export function takeSentences(buffer: string): [string[], string] {
  const sentences: string[] = [];
  let rest = buffer;
  let match = /^([\s\S]*?[.!?。！？])\s+/.exec(rest);
  while (match) {
    sentences.push(match[1].trim());
    rest = rest.slice(match[0].length);
    match = /^([\s\S]*?[.!?。！？])\s+/.exec(rest);
  }
  return [sentences, rest];
}

/** A product sent by the assistant has the fields the basket needs. */
export function isAssistantProduct(value: unknown): value is Product {
  if (typeof value !== 'object' || value === null) return false;
  const product = value as Record<string, unknown>;
  return typeof product.id === 'string' && typeof product.name === 'string' && typeof product.unit === 'string'
    && typeof product.retail_price === 'number' && typeof product.stock === 'number';
}

/** UTF-8 decoding that survives characters split across network chunks, with or without TextDecoder. */
export function createUtf8Decoder(): (chunk: Uint8Array) => string {
  if (typeof TextDecoder !== 'undefined') {
    const decoder = new TextDecoder();
    return (chunk) => decoder.decode(chunk, { stream: true });
  }
  let pending: number[] = [];
  return (chunk) => {
    const bytes = pending.concat(Array.from(chunk));
    // Keep an incomplete trailing sequence for the next chunk.
    let end = bytes.length;
    for (let back = 1; back <= Math.min(3, bytes.length); back += 1) {
      const byte = bytes[bytes.length - back];
      if ((byte & 0xc0) === 0x80) continue;
      const needed = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
      if (needed > back) end = bytes.length - back;
      break;
    }
    pending = bytes.slice(end);
    let text = '';
    for (let i = 0; i < end;) {
      const byte = bytes[i];
      let code = byte;
      let size = 1;
      if (byte >= 0xf0) { code = ((byte & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f); size = 4; }
      else if (byte >= 0xe0) { code = ((byte & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f); size = 3; }
      else if (byte >= 0xc0) { code = ((byte & 0x1f) << 6) | (bytes[i + 1] & 0x3f); size = 2; }
      text += String.fromCodePoint(code);
      i += size;
    }
    return text;
  };
}

/** Parses "event: x / data: {...}" server-sent events from a streamed response body. */
export function createEventParser(onEvent: (event: string, data: Record<string, any>) => void) {
  let pending = '';
  return (text: string) => {
    pending += text;
    const chunks = pending.split('\n\n');
    pending = chunks.pop() ?? '';
    for (const chunk of chunks) {
      const event = chunk.match(/^event: (.+)$/m)?.[1];
      const dataLine = chunk.match(/^data: (.+)$/m)?.[1];
      if (!event || !dataLine) continue;
      try {
        onEvent(event, JSON.parse(dataLine));
      } catch { /* a malformed event is skipped */ }
    }
  };
}

export async function readServerEvents(body: ReadableStream<Uint8Array>, onEvent: (event: string, data: Record<string, any>) => void) {
  const reader = body.getReader();
  const decode = createUtf8Decoder();
  const parse = createEventParser(onEvent);
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) parse(decode(value));
  }
}
