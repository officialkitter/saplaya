/**
 * One language on screen, every language in the search box.
 *
 * Saplaya shows product names in English only. Many catalog names were entered bilingually
 * ("Tomatoes/Nyanya- Grade B"); englishName() turns them into "Tomatoes - Grade B" for display,
 * while search still matches the full stored name, so "nyanya" keeps finding tomatoes.
 *
 * Searches that find nothing are interpreted: first through a built-in Swahili word list (free,
 * instant, works offline), then through Google Cloud Translation for any other language.
 */

/** Words after the slash that are English variety names, not translations. */
const ENGLISH_ALTERNATES = new Set(['butternut', 'sweet melon']);

export function englishName(name: string): string {
  if (typeof name !== 'string') return name;
  const slash = name.indexOf('/');
  if (slash < 0) return name.replace(/\s+/g, ' ').trim();
  const english = name.slice(0, slash).trim();
  const rest = name.slice(slash + 1);
  const boundary = /\s*(?:[-,(]|\bgrade\b)/i.exec(rest);
  const alternate = (boundary ? rest.slice(0, boundary.index) : rest).trim();
  let suffix = boundary ? rest.slice(boundary.index).trim() : '';
  if (!english) return name.trim();
  const base = ENGLISH_ALTERNATES.has(alternate.toLocaleLowerCase('en')) ? `${english} ${alternate}` : english;
  if (!suffix) return base;
  suffix = suffix.replace(/\bgrade\s*-\s*/i, 'Grade ').replace(/\s+/g, ' ');
  if (suffix.startsWith(',')) return `${base}, ${suffix.slice(1).trim()}`;
  if (suffix.startsWith('(')) return `${base} ${suffix}`;
  return `${base} - ${suffix.replace(/^-\s*/, '')}`;
}

/**
 * Swahili (and common Sheng) shopping words with their English catalog terms. Names that already
 * contain the Swahili word ("Tomatoes/Nyanya") match directly; this list covers the rest.
 */
export const SWAHILI_TERMS: Record<string, string[]> = {
  nyanya: ['tomatoes'], 'nyanya chungu': ['solanum'], kitunguu: ['onions'], vitunguu: ['onions'],
  'kitunguu saumu': ['garlic'], 'vitunguu saumu': ['garlic'], saumu: ['garlic'], swaumu: ['garlic'],
  mchicha: ['amaranth'], sukuma: ['collard'], 'sukuma wiki': ['collard'], spinachi: ['spinach'],
  kabichi: ['cabbage'], kabeji: ['cabbage'], karoti: ['carrot'], hoho: ['bell pepper'], pilipili: ['chili', 'pepper'],
  'pilipili hoho': ['bell pepper'], biringanya: ['eggplant'], bamia: ['okra'], tango: ['cucumber'], boga: ['pumpkin'],
  matembele: ['sweet-potato leaves'], majani: ['leaves'], mboga: ['vegetables'], mbogamboga: ['vegetables'],
  viazi: ['potato'], 'viazi mviringo': ['potato, irish'], 'viazi vitamu': ['potato, sweet'], mihogo: ['cassava'], muhogo: ['cassava'],
  magimbi: ['taro'], 'viazi vikuu': ['yam'], tangawizi: ['ginger'], manjano: ['turmeric'], figili: ['radish'], uyoga: ['mushroom'],
  ndizi: ['banana'], 'ndizi mbivu': ['ripe banana'], embe: ['mango'], maembe: ['mango'], chungwa: ['orange'], machungwa: ['orange'],
  nanasi: ['pineapple'], mananasi: ['pineapple'], papai: ['papaya'], tikiti: ['watermelon'], 'tikiti maji': ['watermelon'],
  parachichi: ['avocado'], maparachichi: ['avocado'], limao: ['lemon'], ndimu: ['lime', 'lemon'], chenza: ['mandarin'],
  nazi: ['coconut'], fenesi: ['jackfruit'], pasheni: ['passion'], tufaha: ['apple'], zabibu: ['grape'],
  tende: ['date'], komamanga: ['pomegranate'], miwa: ['sugarcane'], ukwaju: ['tamarind'], stafeli: ['soursop'], topetope: ['custard apple'],
  maharage: ['beans'], maharagwe: ['beans'], kunde: ['black-eyed peas'], choroko: ['mung beans'], njegere: ['pigeon peas', 'green peas'],
  mbaazi: ['pigeon peas'], dengu: ['chickpeas'], karanga: ['peanut'], korosho: ['cashew'],
  mchele: ['rice'], wali: ['rice'], mahindi: ['maize', 'corn'], mtama: ['sorghum'], ulezi: ['millet'], uwele: ['millet'],
  unga: ['flour'], 'unga wa ngano': ['wheat flour'], ngano: ['wheat'], ufuta: ['sesame'], alizeti: ['sunflower'],
  mafuta: ['cooking oil'], 'mafuta ya kupikia': ['cooking oil'], chumvi: ['salt'], sukari: ['sugar'], viberiti: ['matchstick'], kiberiti: ['matchstick'],
  iliki: ['cardamom'], viungo: ['spices', 'masala'], 'viungo vya chai': ['tea masala'], 'pilipili manga': ['black pepper'], mdalasini: ['cinnamon'],
  karafuu: ['cloves'], giligilani: ['coriander'], kotimiri: ['coriander'], nanaa: ['mint'], 'majani ya chai': ['tea'],
  matunda: ['fruit'], nafaka: ['grains'], mbegu: ['seeds'], mizizi: ['root vegetables'],
};

const STOPWORDS = new Set([
  // English
  'a', 'an', 'the', 'and', 'or', 'of', 'for', 'some', 'fresh', 'please', 'want', 'need', 'buy', 'get', 'me', 'i', 'kg', 'kilo', 'kilos', 'with', 'to',
  // Swahili
  'na', 'ya', 'wa', 'za', 'la', 'cha', 'vya', 'nataka', 'ninataka', 'nahitaji', 'naomba', 'nipe', 'kilo', 'mbili', 'moja', 'tatu', 'fungu', 'freshi', 'safi',
]);

const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Meaningful words of a query, without filler such as "nataka" or "please". */
export function queryTokens(query: string) {
  return normalize(query).split(' ').filter((word) => word.length >= 3 && !STOPWORDS.has(word));
}

/** English catalog terms for Swahili words in the query, longest phrases first. */
export function swahiliTerms(query: string): string[] {
  const text = ` ${normalize(query)} `;
  const found: string[] = [];
  const phrases = Object.keys(SWAHILI_TERMS).sort((a, b) => b.length - a.length);
  let remaining = text;
  for (const phrase of phrases) {
    if (remaining.includes(` ${phrase} `)) {
      found.push(...SWAHILI_TERMS[phrase]);
      remaining = remaining.replace(` ${phrase} `, ' ');
    }
  }
  return [...new Set(found)];
}

export type Translation = { text: string; source: string };
export type Translator = (text: string) => Promise<Translation | null>;

/**
 * Google Cloud Translation (v2, Basic). Detects the language and translates to English.
 * Results are cached; failures and slow answers (over 2.5 s) fall back to "no translation".
 */
export function createGoogleTranslator({ apiKey, fetchImpl = fetch, cacheSize = 1000, timeoutMs = 2500 }: {
  apiKey: string; fetchImpl?: typeof fetch; cacheSize?: number; timeoutMs?: number;
}): Translator {
  const cache = new Map<string, Translation | null>();
  return async (text) => {
    const key = normalize(text);
    if (!key) return null;
    if (cache.has(key)) return cache.get(key)!;
    let result: Translation | null = null;
    try {
      const response = await fetchImpl(`https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: text, target: 'en', format: 'text' }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        console.error('Google translation failed with status', response.status);
        return null;
      }
      const body = await response.json() as { data?: { translations?: { translatedText?: string; detectedSourceLanguage?: string }[] } };
      const first = body.data?.translations?.[0];
      if (first?.translatedText) result = { text: first.translatedText, source: first.detectedSourceLanguage ?? 'und' };
    } catch (error) {
      console.error('Google translation unavailable:', error instanceof Error ? error.name : 'error');
      return null;
    }
    if (cache.size >= cacheSize) cache.delete(cache.keys().next().value!);
    cache.set(key, result);
    return result;
  };
}

export type SearchInterpretation = { query: string; terms: string[]; via: 'swahili' | 'google'; language?: string };

/**
 * When a search finds nothing as typed, work out what the shopper meant in English.
 * `search` runs the normal catalog search for one English term and returns the hits.
 */
export async function interpretSearch<T>(
  query: string,
  search: (term: string) => T[],
  translate: Translator | null,
  idOf: (item: T) => string,
): Promise<{ results: T[]; interpretation: SearchInterpretation | null }> {
  const union = (terms: string[]) => {
    const seen = new Set<string>();
    const results: T[] = [];
    for (const term of terms) {
      for (const item of search(term)) {
        const id = idOf(item);
        if (!seen.has(id)) { seen.add(id); results.push(item); }
      }
    }
    return results;
  };

  const tokens = queryTokens(query);
  const local = swahiliTerms(query);
  const localTerms = local.length ? local : [];
  if (localTerms.length) {
    const results = union(localTerms);
    if (results.length) return { results, interpretation: { query, terms: localTerms, via: 'swahili', language: 'sw' } };
  }
  if (tokens.length > 1) {
    // "red onions fresh" may match word by word even when the whole phrase does not.
    const results = union(tokens);
    if (results.length) return { results, interpretation: null };
  }
  if (!translate) return { results: [], interpretation: null };
  const translated = await translate(query);
  if (!translated || normalize(translated.text) === normalize(query)) return { results: [], interpretation: null };
  const englishTerms = [normalize(translated.text), ...queryTokens(translated.text)].filter((term, index, all) => term && all.indexOf(term) === index);
  const singular = englishTerms.map((term) => term.replace(/(?<=\w{3})(es|s)$/, ''));
  const results = union([...englishTerms, ...singular]);
  return {
    results,
    interpretation: { query, terms: [translated.text], via: 'google', language: translated.source },
  };
}
