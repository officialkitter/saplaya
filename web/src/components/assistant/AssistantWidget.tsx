'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Check, Ear, EarOff, Mail, Mic, Phone, SendHorizontal, ShoppingBasket, Square, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useStorefrontCart } from '@/lib/cart';
import { useCustomerSession } from '@/lib/customer-session';
import { useGlobalMarket } from '@/lib/global-market';
import { cn, formatTZS } from '@/lib/format';
import { usePackagePercentages } from '@/lib/packages';
import { isPackageId, labeledName } from '@/lib/product-variants';
import { isStorefrontProduct } from '@/lib/storefront';
import { getCheckoutToken } from '@/lib/storefront-auth';
import { IntelligenceMark } from './IntelligenceMark';

type ConfirmCard = {
  lines: { name: string; qty: number; unit: string; unit_price: number; line_total: number; package?: string }[];
  subtotal: number;
  delivery_fee: number;
  amount: number;
};
type Handoff = { email: string; phone: string; summary: string };
type Entry =
  | { id: number; kind: 'user'; text: string }
  | { id: number; kind: 'assistant'; text: string }
  | { id: number; kind: 'confirm'; card: ConfirmCard }
  | { id: number; kind: 'handoff'; handoff: Handoff }
  | { id: number; kind: 'error'; text: string };

type Tier = { id: 'standard' | 'pro'; name: string; available: boolean; coming_soon?: boolean };
type NewEntry = Entry extends infer E ? (E extends unknown ? Omit<E, 'id'> : never) : never;

/** The assistant's everyday name. The product is Saplaya Intelligence; people simply call it Saplaya. */
const NAME = 'Saplaya';
const HIDDEN_PREFIXES = ['/admin', '/staff', '/login', '/auth', '/checkout', '/farmers', '/for-farmers', '/401', '/403', '/server-error'];
const SESSION_KEY = 'saplaya.assistant.session';
const PREFS_KEY = 'saplaya.assistant.prefs';
const SUGGESTIONS = ['Plan a week of meals under TZS 50,000', 'Which fruits are rich in vitamin C?', 'What can I cook with beans?'];

/** "Saplaya", "hey Saplaya" or "supplier", allowing for the usual mis-hearings. */
const WAKE_WORD = /(?:^|[\s,.!?])(?:(?:hey|hi|ok|okay|hello|habari|hujambo)\s+)?(?:sap+\s?l[a-z]*|sup+l(?:ier|yer|ya|aya)s?)(?=$|[\s,.!?])[\s,.!?]*/i;

/** Speech recognition needs a region; the reply language alone (e.g. "sw") is not always enough. */
const REGION: Record<string, string> = { sw: 'sw-TZ', en: 'en-US', fr: 'fr-FR', ar: 'ar-SA', pt: 'pt-PT', es: 'es-ES', zh: 'zh-CN', hi: 'hi-IN', de: 'de-DE', it: 'it-IT', ja: 'ja-JP', ko: 'ko-KR', ru: 'ru-RU', tr: 'tr-TR', am: 'am-ET', rw: 'rw-RW', so: 'so-SO' };

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: any) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: any) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function recognitionConstructor(): (new () => Recognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const apiUrl = () => process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') ?? '';
const base = (tag: string) => tag.split('-')[0].toLowerCase();

/** Splits streamed text into finished sentences so speech can start before the reply ends. */
function takeSentences(buffer: string): [string[], string] {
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

/** A composed, low voice for English (British male where the device has one); the best match otherwise. */
function pickVoice(language: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const wanted = base(language);
  const matching = voices.filter((voice) => base(voice.lang) === wanted);
  if (!matching.length) return null;
  if (wanted === 'en') {
    return matching.find((voice) => /UK English Male|Daniel|Ryan|George|Arthur|Oliver|Thomas/i.test(voice.name))
      ?? matching.find((voice) => voice.lang.toLowerCase() === 'en-gb')
      ?? matching[0];
  }
  return matching.find((voice) => voice.lang.toLowerCase() === language.toLowerCase()) ?? matching.find((voice) => /Google|Natural|Online/i.test(voice.name)) ?? matching[0];
}

/** A short rising tone so people know Saplaya is listening. */
function chime() {
  try {
    const AudioContextClass = (window as any).AudioContext ?? (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(660, context.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(990, context.currentTime + 0.12);
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.2);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.22);
    oscillator.onended = () => void context.close();
  } catch { /* sound is optional */ }
}

export function AssistantWidget() {
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const cart = useStorefrontCart();
  const session = useCustomerSession();
  const market = useGlobalMarket();
  const percentages = usePackagePercentages();
  const [available, setAvailable] = useState(false);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [tier, setTier] = useState<Tier['id']>('standard');
  const [tierNote, setTierNote] = useState(false);
  const [open, setOpen] = useState(false);
  const [memory, setMemory] = useState(false);
  const [speak, setSpeak] = useState(true);
  const [handsFree, setHandsFree] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');
  const [interim, setInterim] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [visible, setVisible] = useState(true);
  const [micBlocked, setMicBlocked] = useState(false);
  const commandRef = useRef<Recognition | null>(null);
  const wakeRef = useRef<Recognition | null>(null);
  const wakeWantedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const languageRef = useRef<string | null>(null);
  const queuedSpeech = useRef(0);
  const followUpRef = useRef(false);
  const nextId = useRef(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const hidden = HIDDEN_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  const canListen = recognitionConstructor() !== null;

  useEffect(() => {
    const url = apiUrl();
    if (!url) return;
    let live = true;
    fetch(`${url}/assistant/status`).then((response) => response.json()).then((body) => {
      if (!live) return;
      setAvailable(body?.available === true);
      if (Array.isArray(body?.tiers)) setTiers(body.tiers);
      if (body?.default_tier === 'pro' || body?.default_tier === 'standard') setTier(body.default_tier);
    }).catch(() => {});
    try {
      const prefs = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? '{}');
      if (prefs.memory === true) setMemory(true);
      if (prefs.speak === false) setSpeak(false);
      if (prefs.handsFree === true) setHandsFree(true);
      if (typeof prefs.lang === 'string') languageRef.current = prefs.lang;
    } catch { /* first visit */ }
    const onVisibility = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVisibility);
    // Voices load asynchronously in some browsers; asking once starts the load.
    if ('speechSynthesis' in window) window.speechSynthesis.getVoices();
    return () => { live = false; document.removeEventListener('visibilitychange', onVisibility); };
  }, []);

  const savePrefs = useCallback(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ memory, speak, handsFree, lang: languageRef.current ?? undefined }));
    } catch { /* storage full or blocked */ }
  }, [handsFree, memory, speak]);
  useEffect(savePrefs, [savePrefs]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [entries, interim]);

  /** The language to listen in: the last reply language, else the device language. */
  const listenLanguage = useCallback(() => {
    const device = typeof navigator !== 'undefined' ? navigator.language || 'en-US' : 'en-US';
    const replied = languageRef.current;
    if (!replied) return device;
    if (base(replied) === base(device)) return device;
    return replied.includes('-') ? replied : REGION[base(replied)] ?? replied;
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    queuedSpeech.current = 0;
    setSpeaking(false);
  }, []);

  const say = useCallback((sentence: string) => {
    if (!speak || typeof window === 'undefined' || !('speechSynthesis' in window) || !sentence) return;
    const language = languageRef.current ?? (navigator.language || 'en-US');
    const utterance = new SpeechSynthesisUtterance(sentence);
    const voice = pickVoice(language);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? language;
    utterance.rate = 1.02;
    utterance.pitch = base(language) === 'en' ? 0.92 : 1;
    const finished = () => {
      queuedSpeech.current = Math.max(0, queuedSpeech.current - 1);
      if (queuedSpeech.current === 0) setSpeaking(false);
    };
    utterance.onend = finished;
    utterance.onerror = finished;
    queuedSpeech.current += 1;
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }, [speak]);

  const push = useCallback((entry: NewEntry) => {
    const id = nextId.current++;
    setEntries((current) => [...current, { ...entry, id } as Entry]);
    return id;
  }, []);

  const applyAction = useCallback((action: any) => {
    if (action?.type === 'add' && isStorefrontProduct(action.product)) {
      cart.add(action.product, { qty: Number(action.qty), ...(isPackageId(action.pkg) ? { pkg: action.pkg } : {}) });
    } else if (action?.type === 'set_quantity' && typeof action.product_id === 'string') {
      cart.setQuantity(action.product_id, Number(action.qty));
    } else if (action?.type === 'checkout') {
      router.push('/checkout');
    } else if (action?.type === 'handoff') {
      push({ kind: 'handoff', handoff: { email: action.email, phone: action.phone, summary: String(action.summary ?? '') } });
    }
  }, [cart, push, router]);

  const send = useCallback(async (raw: string, viaVoice = false) => {
    const text = raw.trim();
    if (!text) return;
    stopSpeaking();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    followUpRef.current = false;
    setOpen(true);
    setDraft('');
    setInterim('');
    setBusy(true);
    const userEntry = push({ kind: 'user', text });
    let replyId: number | null = null;
    let replyText = '';
    let speechBuffer = '';
    const appendReply = (delta: string) => {
      replyText += delta;
      if (replyId === null) {
        replyId = push({ kind: 'assistant', text: delta.trimStart() });
      } else {
        const id = replyId;
        setEntries((current) => current.map((entry) => (entry.id === id && entry.kind === 'assistant' ? { ...entry, text: entry.text + delta } : entry)));
      }
      speechBuffer += delta;
      const [sentences, rest] = takeSentences(speechBuffer);
      speechBuffer = rest;
      sentences.forEach(say);
    };

    try {
      const token = await getCheckoutToken();
      const response = await fetch(`${apiUrl()}/assistant/turn`, {
        method: 'POST',
        signal: controller.signal,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          language: navigator.language || undefined,
          place: market.placeName ? [market.placeName, market.countryName].filter(Boolean).join(', ').slice(0, 160) : undefined,
          time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || undefined,
          memory,
          ...(tiers.length ? { tier } : {}),
          session_id: window.sessionStorage.getItem(SESSION_KEY) ?? undefined,
          basket: cart.lines.map((line) => ({ product_id: line.product.id, qty: line.qty, ...(line.pkg ? { pkg: line.pkg } : {}), name: labeledName(line.product), unit: line.product.unit })),
        }),
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? `${NAME} is not available right now.`);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        const chunks = pending.split('\n\n');
        pending = chunks.pop() ?? '';
        for (const chunk of chunks) {
          const event = chunk.match(/^event: (.+)$/m)?.[1];
          const dataLine = chunk.match(/^data: (.+)$/m)?.[1];
          if (!event || !dataLine) continue;
          const data = JSON.parse(dataLine);
          if (event === 'heard') {
            setEntries((current) => current.map((entry) => (entry.id === userEntry && entry.kind === 'user' ? { ...entry, text: data.text } : entry)));
          } else if (event === 'lang' && typeof data.language === 'string') {
            languageRef.current = data.language;
            savePrefs();
          } else if (event === 'text') {
            appendReply(String(data.delta ?? ''));
          } else if (event === 'action') {
            applyAction(data);
          } else if (event === 'confirm') {
            push({ kind: 'confirm', card: data });
          } else if (event === 'error') {
            push({ kind: 'error', text: String(data.error) });
          } else if (event === 'done' && data.session_id) {
            window.sessionStorage.setItem(SESSION_KEY, data.session_id);
          }
        }
      }
      if (speechBuffer.trim()) say(speechBuffer.trim());
      // Like a conversation: when Saplaya asks a question by voice, listen for the answer.
      followUpRef.current = viaVoice && /[?？]\s*$/.test(replyText.trim());
    } catch (error) {
      if (!controller.signal.aborted) push({ kind: 'error', text: error instanceof Error ? error.message : 'Something went wrong.' });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }, [applyAction, cart.lines, market.countryName, market.placeName, memory, push, savePrefs, say, stopSpeaking, tier, tiers.length]);

  const stopWake = useCallback(() => {
    wakeWantedRef.current = false;
    wakeRef.current?.abort();
    wakeRef.current = null;
  }, []);

  const startListening = useCallback(() => {
    const Constructor = recognitionConstructor();
    if (!Constructor) return;
    // Barge-in: the mic always silences Saplaya and cancels a reply in progress.
    stopSpeaking();
    abortRef.current?.abort();
    stopWake();
    const recognition = new Constructor();
    recognition.lang = listenLanguage();
    recognition.interimResults = true;
    recognition.continuous = false;
    let finalText = '';
    recognition.onresult = (event) => {
      let heard = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finalText = result[0].transcript;
        else heard += result[0].transcript;
      }
      setInterim(finalText || heard);
    };
    recognition.onerror = (event) => {
      if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') setMicBlocked(true);
      setListening(false);
    };
    recognition.onend = () => {
      commandRef.current = null;
      setListening(false);
      setInterim('');
      if (finalText.trim()) void send(finalText, true);
    };
    commandRef.current = recognition;
    setListening(true);
    setOpen(true);
    chime();
    // Give the wake listener a moment to release the microphone.
    window.setTimeout(() => {
      try { recognition.start(); } catch { setListening(false); }
    }, 120);
  }, [listenLanguage, send, stopSpeaking, stopWake]);

  const toggleListening = useCallback(() => {
    if (listening) {
      commandRef.current?.stop();
      return;
    }
    startListening();
  }, [listening, startListening]);

  // Ask a follow-up by voice once Saplaya has finished speaking.
  useEffect(() => {
    if (busy || speaking || listening || !followUpRef.current) return;
    followUpRef.current = false;
    startListening();
  }, [busy, listening, speaking, startListening]);

  // Latest handlers for the long-lived wake listener, so a basket change does not restart it.
  const sendRef = useRef(send);
  const startListeningRef = useRef(startListening);
  useEffect(() => {
    sendRef.current = send;
    startListeningRef.current = startListening;
  }, [send, startListening]);

  // Hands-free: listen for "Saplaya" (or "supplier") while the page is open and Saplaya is idle.
  const wakeActive = handsFree && canListen && available && !hidden && visible && !listening && !busy && !speaking && !micBlocked;
  useEffect(() => {
    if (!wakeActive) {
      stopWake();
      return;
    }
    const Constructor = recognitionConstructor();
    if (!Constructor) return;
    wakeWantedRef.current = true;
    let restartTimer = 0;
    const begin = () => {
      if (!wakeWantedRef.current) return;
      const recognition = new Constructor();
      recognition.lang = listenLanguage();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        for (let i = event.resultIndex ?? 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const transcript: string = result[0].transcript;
          const match = WAKE_WORD.exec(transcript);
          if (!match) continue;
          const request = transcript.slice(match.index + match[0].length).trim();
          // Wait for the end of the sentence when there is a request after the wake word.
          if (request && !result.isFinal) return;
          stopWake();
          if (request.length > 1) {
            chime();
            void sendRef.current(request, true);
          } else {
            startListeningRef.current();
          }
          return;
        }
      };
      recognition.onerror = (event) => {
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setMicBlocked(true);
          wakeWantedRef.current = false;
        }
      };
      // Browsers end continuous listening after a while; start again while hands-free is on.
      recognition.onend = () => {
        if (wakeRef.current === recognition) wakeRef.current = null;
        if (wakeWantedRef.current) restartTimer = window.setTimeout(begin, 400);
      };
      wakeRef.current = recognition;
      try { recognition.start(); } catch { /* already running */ }
    };
    begin();
    return () => {
      window.clearTimeout(restartTimer);
      stopWake();
    };
  }, [listenLanguage, stopWake, wakeActive]);

  useEffect(() => () => {
    commandRef.current?.abort();
    wakeRef.current?.abort();
    abortRef.current?.abort();
    stopSpeaking();
  }, [stopSpeaking]);

  const forgetEverything = useCallback(async () => {
    try {
      const token = await getCheckoutToken();
      await fetch(`${apiUrl()}/me/assistant/memory`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    } catch { /* cleared locally either way */ }
    window.sessionStorage.removeItem(SESSION_KEY);
    setEntries([]);
    setMemory(false);
  }, []);

  if (!available || hidden) return null;

  const estimate = cart.lines.reduce((sum, line) => {
    const pct = line.pkg && line.pkg !== 'essential' ? (percentages as Record<string, number>)[line.pkg] ?? 0 : 0;
    return sum + Math.round((line.product.retail_price * (100 + pct)) / 100) * line.qty;
  }, 0);
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void send(draft);
  };
  const iconButton = 'grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-soft transition hover:bg-sun-soft hover:text-ink';

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.section
            key="assistant-panel"
            role="dialog"
            aria-label={NAME}
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            className="fixed bottom-[calc(9rem+env(safe-area-inset-bottom))] left-3 right-3 z-50 flex max-h-[min(38rem,calc(100dvh-11rem))] flex-col overflow-hidden rounded-3xl border border-sun/60 bg-white shadow-[0_24px_60px_-20px_rgba(20,40,20,0.45)] sm:left-6 sm:right-auto sm:w-[24rem] lg:bottom-28"
          >
            <header className="flex items-center gap-1 px-3 pb-2 pt-3 sm:px-4">
              <IntelligenceMark size={34} active={listening || speaking} />
              <h2 className="ml-1.5 min-w-0 flex-1 truncate font-display text-sm font-extrabold tracking-tight sm:text-[15px]">{NAME}</h2>
              {canListen && (
                <button
                  type="button"
                  onClick={() => { setMicBlocked(false); setHandsFree((value) => !value); }}
                  aria-pressed={handsFree}
                  aria-label={handsFree ? 'Turn off hands-free' : 'Turn on hands-free: say "Saplaya" to talk'}
                  title={handsFree ? 'Hands-free on' : 'Hands-free'}
                  className={cn(iconButton, handsFree && 'bg-sun text-ink hover:bg-sun')}
                >
                  {handsFree ? <Ear size={17} aria-hidden /> : <EarOff size={17} aria-hidden />}
                </button>
              )}
              <button type="button" onClick={() => { setSpeak((value) => !value); stopSpeaking(); }} aria-label={speak ? 'Mute voice' : 'Turn voice on'} title={speak ? 'Mute voice' : 'Voice off'} className={iconButton}>
                {speak ? <Volume2 size={17} aria-hidden /> : <VolumeX size={17} aria-hidden />}
              </button>
              <button type="button" onClick={() => { setOpen(false); stopSpeaking(); commandRef.current?.abort(); }} aria-label={`Close ${NAME}`} className={iconButton}>
                <X size={17} aria-hidden />
              </button>
            </header>
            {tiers.length > 1 && (
              <div className="flex gap-1.5 px-4 pb-1.5" role="radiogroup" aria-label="Model">
                {tiers.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={tier === option.id}
                    aria-disabled={!option.available}
                    onClick={() => { if (option.available) { setTier(option.id); setTierNote(false); } else setTierNote(true); }}
                    className={cn(
                      'inline-flex min-h-8 items-center rounded-full px-3.5 text-[11px] font-extrabold transition',
                      option.id === 'pro'
                        ? cn('bg-leaf-deep font-display uppercase tracking-[0.22em] text-sun ring-1 ring-sun/70 hover:ring-sun', tier === 'pro' && 'ring-2')
                        : tier === option.id ? 'border border-leaf bg-leaf text-white' : 'border border-line text-ink-soft hover:border-sun',
                    )}
                  >
                    {option.id === 'pro' ? 'Pro' : 'Standard'}
                  </button>
                ))}
              </div>
            )}
            {tierNote && <p role="status" className="px-4 pb-1 text-[11px] font-semibold tracking-wide text-ink-soft">Pro is coming soon.</p>}
            {handsFree && <p className="px-4 pb-1 text-[11px] font-semibold text-ink-mute">{micBlocked ? 'Allow the microphone to use hands-free.' : 'Say “Saplaya” to talk, while this page is open.'}</p>}

            <div ref={scrollRef} className="flex-1 space-y-2.5 overflow-y-auto px-4 py-3 text-sm" aria-live="polite">
              {entries.length === 0 && !listening && (
                <div className="flex flex-col items-center py-4 text-center">
                  <IntelligenceMark size={60} />
                  <p className="mt-3 font-display text-lg font-extrabold text-ink">How can I help?</p>
                  <div className="mt-4 flex w-full flex-col gap-2">
                    {SUGGESTIONS.map((suggestion) => (
                      <button key={suggestion} type="button" onClick={() => void send(suggestion)} className="rounded-2xl border border-line px-3 py-2.5 text-left text-[13px] font-semibold text-ink-soft transition hover:border-sun hover:bg-sun-soft hover:text-ink">
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {entries.map((entry) => {
                if (entry.kind === 'user') return <p key={entry.id} className="ml-10 rounded-2xl rounded-br-md bg-leaf px-3.5 py-2 text-white">{entry.text}</p>;
                if (entry.kind === 'assistant') return <p key={entry.id} className="mr-6 whitespace-pre-line rounded-2xl rounded-bl-md bg-sun-soft px-3.5 py-2 leading-relaxed text-ink">{entry.text}</p>;
                if (entry.kind === 'error') return <p key={entry.id} role="alert" className="rounded-2xl bg-red-50 px-3.5 py-2 text-red-700">{entry.text}</p>;
                if (entry.kind === 'handoff') {
                  return (
                    <div key={entry.id} className="flex flex-wrap gap-2">
                      <a href={`tel:${entry.handoff.phone.replace(/\s+/g, '')}`} className="inline-flex items-center gap-1.5 rounded-full bg-leaf px-3 py-1.5 font-bold text-white"><Phone size={14} aria-hidden />{entry.handoff.phone}</a>
                      <a href={`mailto:${entry.handoff.email}?subject=${encodeURIComponent('Help with my Saplaya order')}&body=${encodeURIComponent(entry.handoff.summary)}`} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 font-bold text-ink"><Mail size={14} aria-hidden />{entry.handoff.email}</a>
                    </div>
                  );
                }
                const { card } = entry;
                return (
                  <div key={entry.id} className="rounded-2xl border border-sun bg-white p-3">
                    <ul className="space-y-1">
                      {card.lines.map((line, index) => (
                        <li key={index} className="flex justify-between gap-3">
                          <span className="min-w-0 break-words">{line.qty} {line.unit} {line.name}{line.package && line.package !== 'essential' ? ` (${line.package})` : ''}</span>
                          <span className="shrink-0 font-semibold tabular-nums">{formatTZS(line.line_total)}</span>
                        </li>
                      ))}
                    </ul>
                    <dl className="mt-2 space-y-0.5 border-t border-line pt-2 tabular-nums">
                      <div className="flex justify-between text-ink-soft"><dt>Items</dt><dd>{formatTZS(card.subtotal)}</dd></div>
                      <div className="flex justify-between text-ink-soft"><dt>Delivery</dt><dd>{formatTZS(card.delivery_fee)}</dd></div>
                      <div className="flex justify-between text-base font-extrabold"><dt>Total</dt><dd>{formatTZS(card.amount)}</dd></div>
                    </dl>
                    <div className="mt-3 flex gap-2">
                      <button type="button" disabled={busy} onClick={() => void send('Yes')} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-leaf px-3 py-2 font-bold text-white hover:bg-leaf-deep disabled:opacity-50"><Check size={16} aria-hidden />Continue</button>
                      <button type="button" disabled={busy} onClick={() => setDraft('Change ')} className="flex-1 rounded-full border border-line px-3 py-2 font-bold">Change</button>
                    </div>
                  </div>
                );
              })}
              {(listening || interim) && (
                <p className="ml-10 flex items-center gap-2 rounded-2xl rounded-br-md border border-dashed border-sun-deep px-3.5 py-2 italic text-ink-soft">
                  <span aria-hidden className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-sun-deep" />{interim || 'Listening…'}
                </p>
              )}
              {busy && (
                <span aria-label="Thinking" className="flex gap-1 px-1 py-1">
                  {[0, 1, 2].map((dot) => <span key={dot} className="h-1.5 w-1.5 animate-bounce rounded-full bg-sun-deep" style={{ animationDelay: `${dot * 120}ms` }} />)}
                </span>
              )}
            </div>

            {cart.lines.length > 0 && (
              <p className="flex items-center gap-1.5 truncate border-t border-line px-4 py-2 text-xs text-ink-soft">
                <ShoppingBasket size={14} aria-hidden className="shrink-0 text-ink" />
                <span className="truncate">{cart.lines.slice(0, 3).map((line) => `${line.qty} ${line.product.unit} ${labeledName(line.product)}`).join(', ')}{cart.lines.length > 3 ? ` +${cart.lines.length - 3}` : ''}</span>
                <span className="ml-auto shrink-0 font-bold text-ink">≈ {formatTZS(estimate)}</span>
              </p>
            )}

            <form onSubmit={onSubmit} className="flex items-center gap-2 border-t border-line px-3 py-2.5">
              {canListen && (
                <button type="button" onClick={toggleListening} aria-pressed={listening} aria-label={listening ? 'Stop listening' : 'Speak'} className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full transition', listening ? 'animate-pulse bg-red-600 text-white' : 'bg-sun text-ink hover:bg-sun-deep')}>
                  {listening ? <Square size={15} aria-hidden /> : <Mic size={18} aria-hidden />}
                </button>
              )}
              <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1000} placeholder="Ask anything" aria-label={`Message ${NAME}`} className="min-w-0 flex-1 rounded-full border border-line bg-milk px-3.5 py-2 text-sm outline-none focus:border-sun-deep focus:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sun/50" />
              <button type="submit" disabled={!draft.trim()} aria-label="Send" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-leaf text-white hover:bg-leaf-deep disabled:opacity-30"><SendHorizontal size={16} aria-hidden /></button>
            </form>

            <details className="border-t border-line px-4 py-1.5 text-[11px] text-ink-mute">
              <summary className="cursor-pointer font-bold">Privacy</summary>
              <p className="mt-1">Your browser turns speech into text. Your delivery area, if set, helps answers fit where you are. Chats are deleted after 30 days. Saplaya never asks for your PIN or password.</p>
              {session.status === 'signed_in' && (
                <label className="mt-1.5 flex items-center gap-2">
                  <input type="checkbox" checked={memory} onChange={(event) => setMemory(event.target.checked)} />
                  <span className="font-bold text-ink">Remember my preferences</span>
                </label>
              )}
              <button type="button" onClick={() => void forgetEverything()} className="my-1.5 inline-flex items-center gap-1 font-bold text-red-700 hover:underline"><Trash2 size={12} aria-hidden />Delete my data</button>
            </details>
          </motion.section>
        )}
      </AnimatePresence>

      <motion.button
        type="button"
        onClick={() => {
          if (open) { setOpen(false); stopSpeaking(); commandRef.current?.abort(); return; }
          if (canListen) startListening(); else setOpen(true);
        }}
        whileTap={{ scale: 0.92 }}
        aria-label={open ? `Close ${NAME}` : `Talk to ${NAME}`}
        title={NAME}
        className={cn(
          'fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-4 z-50 flex items-center gap-2.5 rounded-full font-display font-extrabold tracking-tight text-ink shadow-[0_12px_28px_-10px_rgba(18,63,22,0.75)] sm:left-6 sm:border sm:border-sun sm:bg-white sm:py-1.5 sm:pl-1.5 sm:pr-5 lg:bottom-8',
          listening && 'sm:border-red-300',
        )}
      >
        <span className="relative">
          <IntelligenceMark size={52} active={listening || (handsFree && wakeActive)} className="sm:hidden" />
          <IntelligenceMark size={42} active={listening || (handsFree && wakeActive)} className="hidden sm:inline-block" />
          {listening && <span aria-hidden className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-red-600 text-white ring-2 ring-white"><Mic size={11} /></span>}
        </span>
        <span className="hidden sm:inline">{NAME}</span>
      </motion.button>
    </>
  );
}
