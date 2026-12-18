'use client';

/** Everything a shopper can set for Saplaya Intelligence. Kept on this device. */
export type AssistantSettings = {
  /** Read replies aloud. */
  speak: boolean;
  /** Listen for "Saplaya" while the site is open. */
  handsFree: boolean;
  /** Remember stated preferences across chats (signed-in shoppers). */
  memory: boolean;
  /** A chosen device voice (its voiceURI), or '' to pick the best one for the language. */
  voiceURI: string;
  /** Speaking speed, 0.8 to 1.6. */
  rate: number;
  /** Voice pitch, 0.7 to 1.3. */
  pitch: number;
  /** In voice mode, keep listening after each answer, like a call. */
  conversation: boolean;
  /** A short tone when Saplaya starts listening. */
  chime: boolean;
  /** Vibrate on wake and answers, on phones that can. */
  haptics: boolean;
  /** Keep the screen awake during voice mode. */
  keepAwake: boolean;
  style: 'short' | 'balanced' | 'detailed';
  /** '' follows the language the person speaks; otherwise always reply in this language. */
  replyLanguage: string;
  /** What Saplaya calls the shopper. */
  nickname: string;
  /** What the shopper wants Saplaya to know: household, diet, how they like to shop. */
  about: string;
};

export const DEFAULT_SETTINGS: AssistantSettings = {
  speak: true,
  handsFree: true,
  memory: false,
  voiceURI: '',
  rate: 1.15,
  pitch: 1,
  conversation: true,
  chime: true,
  haptics: true,
  keepAwake: true,
  style: 'balanced',
  replyLanguage: '',
  nickname: '',
  about: '',
};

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

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

/** Reads saved settings, keeping only values that make sense. */
export function parseSettings(raw: unknown): AssistantSettings & { handsFreeChosen: boolean } {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (key: keyof AssistantSettings) => (typeof saved[key] === 'boolean' ? saved[key] as boolean : DEFAULT_SETTINGS[key] as boolean);
  const text = (key: 'voiceURI' | 'nickname' | 'about' | 'replyLanguage', max: number) => (typeof saved[key] === 'string' ? (saved[key] as string).slice(0, max) : DEFAULT_SETTINGS[key]);
  return {
    speak: bool('speak'),
    handsFree: bool('handsFree'),
    handsFreeChosen: typeof saved.handsFree === 'boolean',
    memory: saved.memory === true,
    voiceURI: text('voiceURI', 300),
    rate: clamp(saved.rate, 0.8, 1.6, DEFAULT_SETTINGS.rate),
    pitch: clamp(saved.pitch, 0.7, 1.3, DEFAULT_SETTINGS.pitch),
    conversation: bool('conversation'),
    chime: bool('chime'),
    haptics: bool('haptics'),
    keepAwake: bool('keepAwake'),
    style: saved.style === 'short' || saved.style === 'detailed' ? saved.style : 'balanced',
    replyLanguage: REPLY_LANGUAGES.some((option) => option.code === saved.replyLanguage) ? String(saved.replyLanguage) : '',
    nickname: text('nickname', 40),
    about: text('about', 400),
  };
}

const base = (tag: string) => tag.split('-')[0].toLowerCase();

/** Natural-sounding voices first: neural and online voices sound far less robotic than the old ones. */
export function voiceQuality(voice: SpeechSynthesisVoice) {
  const name = voice.name;
  let score = 0;
  if (/Natural|Neural|Online/i.test(name)) score += 50;
  if (/Premium|Enhanced|Siri/i.test(name)) score += 40;
  if (/Google/i.test(name)) score += 25;
  if (voice.localService === false) score += 5;
  if (/Compact|eSpeak/i.test(name)) score -= 30;
  return score;
}

/** Device voices for a language, best first. */
export function voicesFor(language: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const wanted = base(language);
  return window.speechSynthesis.getVoices()
    .filter((voice) => base(voice.lang) === wanted)
    .sort((a, b) => voiceQuality(b) - voiceQuality(a));
}

/** The chosen voice when it speaks this language, else the best natural voice for it. */
export function pickVoice(language: string, voiceURI = '') {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const chosen = voiceURI ? voices.find((voice) => voice.voiceURI === voiceURI) : undefined;
  if (chosen && base(chosen.lang) === base(language)) return chosen;
  const ranked = voicesFor(language);
  if (!ranked.length) return null;
  const exact = ranked.filter((voice) => voice.lang.toLowerCase() === language.toLowerCase());
  return (exact.length && voiceQuality(exact[0]) >= voiceQuality(ranked[0]) ? exact[0] : ranked[0]) ?? null;
}

/** A short buzz on phones that support it, when the shopper allows it. */
export function buzz(enabled: boolean, pattern: number | number[]) {
  if (!enabled || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try { navigator.vibrate(pattern); } catch { /* not allowed here */ }
}

/** Ask Saplaya to open its settings from anywhere on the site (for example the account page). */
export const OPEN_SETTINGS_EVENT = 'saplaya:open-settings';
export function openAssistantSettings(section?: string) {
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { section } }));
}
