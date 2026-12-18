/** Everything a shopper can set for Saplaya Intelligence in the app. Kept on this phone. */
export type AssistantPrefs = {
  /** Read replies aloud. */
  speak: boolean;
  /** Listen for "Saplaya" while the assistant screen is open. */
  handsFree: boolean;
  /** Remember stated preferences across chats (signed-in shoppers). */
  memory: boolean;
  /** A chosen phone voice identifier, or '' for the best voice for the language. */
  voice: string;
  /** Speaking speed, 0.8 to 1.6. */
  rate: number;
  /** Voice pitch, 0.7 to 1.3. */
  pitch: number;
  /** After a spoken question, listen for the answer like a call. */
  conversation: boolean;
  /** Vibrate when Saplaya wakes and when it answers. */
  haptics: boolean;
  style: 'short' | 'balanced' | 'detailed';
  /** '' follows the language the person speaks. */
  replyLanguage: string;
  nickname: string;
  about: string;
  /** The last language Saplaya heard. */
  lang?: string;
};

export const DEFAULT_PREFS: AssistantPrefs = {
  speak: true,
  handsFree: false,
  memory: false,
  voice: '',
  rate: 1.15,
  pitch: 1,
  conversation: true,
  haptics: true,
  style: 'balanced',
  replyLanguage: '',
  nickname: '',
  about: '',
};

export const SPEEDS = [0.9, 1, 1.15, 1.3, 1.5];
export const PITCHES = [0.85, 1, 1.15];
export const STYLES: { value: AssistantPrefs['style']; label: string }[] = [
  { value: 'short', label: 'Short' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'detailed', label: 'Detailed' },
];
export const REPLY_LANGUAGES: { code: string; label: string }[] = [
  { code: '', label: 'Same as I speak' },
  { code: 'en', label: 'English' },
  { code: 'sw', label: 'Kiswahili' },
  { code: 'fr', label: 'Français' },
  { code: 'ar', label: 'العربية' },
  { code: 'pt', label: 'Português' },
  { code: 'es', label: 'Español' },
  { code: 'zh', label: '中文' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'am', label: 'አማርኛ' },
  { code: 'rw', label: 'Kinyarwanda' },
  { code: 'so', label: 'Soomaali' },
];

/** Photos per message and the largest photo the server accepts (base64 characters). */
export const PHOTOS_PER_MESSAGE = 3;
export const MAX_PHOTO_BASE64 = 1_400_000;

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

/** Reads saved settings, keeping only values that make sense. */
export function parsePrefs(raw: string | null): AssistantPrefs {
  let saved: Record<string, unknown> = {};
  try { saved = raw ? JSON.parse(raw) ?? {} : {}; } catch { saved = {}; }
  const bool = (key: keyof AssistantPrefs) => (typeof saved[key] === 'boolean' ? saved[key] as boolean : DEFAULT_PREFS[key] as boolean);
  const text = (key: 'voice' | 'nickname' | 'about' | 'replyLanguage', max: number) => (typeof saved[key] === 'string' ? (saved[key] as string).slice(0, max) : DEFAULT_PREFS[key]);
  return {
    speak: bool('speak'),
    handsFree: bool('handsFree'),
    memory: saved.memory === true,
    voice: text('voice', 200),
    rate: clamp(saved.rate, 0.8, 1.6, DEFAULT_PREFS.rate),
    pitch: clamp(saved.pitch, 0.7, 1.3, DEFAULT_PREFS.pitch),
    conversation: bool('conversation'),
    haptics: bool('haptics'),
    style: saved.style === 'short' || saved.style === 'detailed' ? saved.style : 'balanced',
    replyLanguage: REPLY_LANGUAGES.some((option) => option.code === saved.replyLanguage) ? String(saved.replyLanguage) : '',
    nickname: text('nickname', 40),
    about: text('about', 400),
    lang: typeof saved.lang === 'string' ? saved.lang : undefined,
  };
}

/** Natural-sounding phone voices first. */
export function voiceScore(voice: { identifier: string; name: string; quality?: string }): number {
  const label = `${voice.identifier} ${voice.name}`;
  let score = 0;
  if (voice.quality === 'Enhanced') score += 4;
  if (/premium|enhanced|neural|natural|network|wavenet/i.test(label)) score += 3;
  if (/compact|local|legacy/i.test(label)) score -= 1;
  return score;
}
