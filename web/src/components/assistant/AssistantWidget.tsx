'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, AudioLines, Check, Crown, Ear, EarOff, ImagePlus, Mail, Maximize2, Mic, Minimize2, Minus, Phone, Settings2, ShoppingBasket, SquarePen, Square, Volume2, VolumeX, X } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useStorefrontCart } from '@/lib/cart';
import { useCustomerSession } from '@/lib/customer-session';
import { useGlobalMarket } from '@/lib/global-market';
import { cn, formatTZS } from '@/lib/format';
import { isPackageId, labeledName, lineCounts, packagedPrice } from '@/lib/product-variants';
import { isStorefrontProduct } from '@/lib/storefront';
import { getCheckoutToken } from '@/lib/storefront-auth';
import { marketHref, siteHref } from '@/lib/market-brand';
import { IntelligenceMark } from './IntelligenceMark';
import { VoiceStage, type VoiceState } from './VoiceStage';
import { canCapture, captureUtterance } from './voice-capture';
import { PHOTOS_PER_MESSAGE, shrinkPhoto, type ChatPhoto } from './photos';
import { DEFAULT_SETTINGS, OPEN_SETTINGS_EVENT, buzz, parseSettings, pickVoice, type AssistantSettings } from './settings';
import { SettingsPanel, type SettingsSection } from './SettingsPanel';

type ConfirmCard = {
  lines: { name: string; qty: number; unit: string; unit_price: number; line_total: number; package?: string }[];
  subtotal: number;
  delivery_fee: number;
  amount: number;
};
type Handoff = { email: string; phone: string; summary: string };
type Entry =
  | { id: number; kind: 'user'; text: string; photos?: string[] }
  | { id: number; kind: 'assistant'; text: string }
  | { id: number; kind: 'confirm'; card: ConfirmCard }
  | { id: number; kind: 'handoff'; handoff: Handoff }
  | { id: number; kind: 'error'; text: string }
  | { id: number; kind: 'upgrade'; text: string };

type Tier = { id: 'standard' | 'pro'; name: string; available: boolean };
/** The shopper's assistant plan from GET /me/pro. */
type Plan = {
  plan: 'standard' | 'pro';
  pro_until: string | null;
  price_tzs: number;
  days: number;
  can_buy: boolean;
  limits: { messages: number; voice: number; images?: number } | null;
  used: { messages: number; voice: number; images?: number };
};
type NewEntry = Entry extends infer E ? (E extends unknown ? Omit<E, 'id'> : never) : never;

/** The assistant's everyday name. The product is Saplaya Intelligence; people simply call it Saplaya. */
const NAME = 'Saplaya';
const HIDDEN_PREFIXES = ['/admin', '/staff', '/login', '/auth', '/checkout', '/farmers', '/for-farmers', '/401', '/403', '/server-error', '/e-office'];
const SESSION_KEY = 'saplaya.assistant.session';
const PREFS_KEY = 'saplaya.assistant.prefs';
/** The conversation on screen, kept while the person moves between pages. */
const ENTRIES_KEY = 'saplaya.assistant.entries';

/** Where open_page takes the person. Market pages work on both the app host and /m. */
function pageHref(page: string, query?: string) {
  switch (page) {
    case 'home': return siteHref('/');
    case 'market': return marketHref('/market', { q: query });
    case 'highlights': return marketHref('/highlights');
    case 'basket': return '/checkout';
    case 'orders': return marketHref('/orders');
    case 'lists': return marketHref('/list');
    case 'help': return siteHref('/faq');
    case 'contact': return marketHref('/contact');
    case 'account': return marketHref('/account');
    case 'how_it_works': return siteHref('/how-it-works');
    default: return null;
  }
}

/** Same-site addresses go through the router; another host (app.saplaya.org) needs a full load. */
function go(router: ReturnType<typeof useRouter>, href: string) {
  if (/^https?:\/\//.test(href) && !href.startsWith(window.location.origin)) window.location.assign(href);
  else router.push(href.replace(window.location.origin, ''));
}
const SUGGESTIONS = ['What is good on offer today?', 'Plan meals for 4 people for 3 days under TZS 40,000', 'Reorder my last order', 'Which fruits are rich in vitamin C?'];
const PRO_FEATURES = ['Unlimited chats, voice and photos', 'The smartest Saplaya model', 'Priority speed when Saplaya is busy', 'Pro look and gold voice screen'];

/** "Saplaya", "hey Saplaya" or "supplier", allowing for the usual mis-hearings. */
const WAKE_WORD = /(?:^|[\s,.!?])(?:(?:hey|hi|ok|okay|hello|habari|hujambo)\s+)?(?:[sz]a[pb]{1,2}a?\s?l(?:ay(?:a|ah|er)?|ai(?:a|ya)?|ey(?:a|ah)|ya|ia)|s[au]p{1,2}\s?l(?:aya|ayer|ya|ier|yer|eya)s?|sa\s?playa|supply\s?a)(?=$|[\s,.!?])[\s,.!?]*/i;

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
  // A long first sentence: start speaking at a comma rather than wait for the full stop.
  const comma = rest.length > 60 ? rest.indexOf(', ', 25) : -1;
  if (comma > 0) {
    sentences.push(rest.slice(0, comma + 1).trim());
    rest = rest.slice(comma + 2);
  }
  return [sentences, rest];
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
  const [available, setAvailable] = useState(false);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [tier, setTier] = useState<Tier['id']>('standard');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [payPhone, setPayPhone] = useState('');
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');
  const [proNotice, setProNotice] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [memory, setMemory] = useState(false);
  const [speak, setSpeak] = useState(true);
  /** Voice, personal and conversation settings (speak, hands-free and memory have their own state). */
  const [prefs, setPrefs] = useState<AssistantSettings>(DEFAULT_SETTINGS);
  const prefsRef = useRef(prefs);
  useEffect(() => { prefsRef.current = prefs; }, [prefs]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('plan');
  /** Photos waiting to be sent with the next message. */
  const [photos, setPhotos] = useState<ChatPhoto[]>([]);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const lastDing = useRef(0);
  /** The listening tone and a short buzz, once, however many paths ask for it at the same moment. */
  const ding = useCallback(() => {
    const now = Date.now();
    if (now - lastDing.current < 1500) return;
    lastDing.current = now;
    if (prefsRef.current.chime) chime();
    buzz(prefsRef.current.haptics, 15);
  }, []);
  /** Listen for "Saplaya" while a page is open. On for everyone unless switched off. */
  const [handsFree, setHandsFree] = useState(true);
  /** Voice mode: off, the full dark stage, or a small bar while the person keeps browsing. */
  const [voiceMode, setVoiceMode] = useState<'off' | 'full' | 'mini'>('off');
  /** The chat panel can grow to fill the screen on larger devices. */
  const [maximized, setMaximized] = useState(false);
  /** The microphone is already allowed, so hands-free can start without a browser prompt. */
  const [micGranted, setMicGranted] = useState(false);
  const handsFreeChosen = useRef(false);
  /** The person asked for "Hey Saplaya" here, so the browser may ask for the microphone. */
  const [wakeConsent, setWakeConsent] = useState(false);
  const voiceModeRef = useRef<'off' | 'full' | 'mini'>('off');
  useEffect(() => { voiceModeRef.current = voiceMode; }, [voiceMode]);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');
  const [interim, setInterim] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [visible, setVisible] = useState(true);
  const [micBlocked, setMicBlocked] = useState(false);
  /** Writing down what was said (any language) before Saplaya answers. */
  const [transcribing, setTranscribing] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [online, setOnline] = useState(true);
  const captureRef = useRef<{ cancel: AbortController; end: AbortController } | null>(null);
  const [limitReached, setLimitReached] = useState(false);
  const commandRef = useRef<Recognition | null>(null);
  const wakeRef = useRef<Recognition | null>(null);
  const wakeWantedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const languageRef = useRef<string | null>(null);
  const queuedSpeech = useRef(0);
  /** Utterances being spoken. Chrome drops their end events if nothing holds on to them, and Saplaya would never listen again. */
  const utterances = useRef(new Set<SpeechSynthesisUtterance>());
  const planRef = useRef<Plan | null>(null);
  const followUpRef = useRef(false);
  /** The launcher steps aside while the person scrolls down to read, so it never sits on top of the page for long. */
  const [tucked, setTucked] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    let idle = 0;
    const onScroll = () => {
      const y = window.scrollY;
      if (y > last + 6 && y > 160) setTucked(true);
      else if (y < last - 6) setTucked(false);
      last = y;
      window.clearTimeout(idle);
      idle = window.setTimeout(() => setTucked(false), 1200);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); window.clearTimeout(idle); };
  }, []);
  useEffect(() => { planRef.current = plan; }, [plan]);
  const nextId = useRef(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const hidden = HIDDEN_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  /** Can hear the wake word: needs the browser's own recogniser. */
  const canWake = recognitionConstructor() !== null;
  /** Can talk at all: recording (any language), or the recogniser as a fallback. */
  const canListen = canWake || canCapture();

  useEffect(() => {
    const url = apiUrl();
    if (!url) return;
    let live = true;
    fetch(`${url}/assistant/status`).then((response) => response.json()).then((body) => {
      if (!live) return;
      setAvailable(body?.available === true);
      if (Array.isArray(body?.tiers)) setTiers(body.tiers);
    }).catch(() => {});
    // Back from paying for Pro: say how it went and open Saplaya.
    const params = new URLSearchParams(window.location.search);
    const pro = params.get('pro');
    if (pro) {
      setProNotice(pro === 'active' ? 'Pro is on. Unlimited chats and voice, and you can now say “Saplaya” any time this site is open.' : pro === 'failed' ? 'The payment did not go through. You have not been charged for Pro.' : 'We are confirming your payment. Pro switches on as soon as it is confirmed.');
      setOpen(true);
      params.delete('pro');
      const query = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    }
    try {
      const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? '{}');
      const loaded = parseSettings(saved);
      setMemory(loaded.memory);
      setSpeak(loaded.speak);
      if (loaded.handsFreeChosen) {
        handsFreeChosen.current = true;
        setHandsFree(loaded.handsFree);
      }
      setPrefs(loaded);
      if (typeof saved.lang === 'string') languageRef.current = saved.lang;
    } catch { /* first visit */ }
    // The conversation carries over when the person (or Saplaya) moves to another page.
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(ENTRIES_KEY) ?? '[]');
      if (Array.isArray(saved) && saved.length) {
        setEntries(saved.slice(-60));
        nextId.current = Math.max(...saved.map((entry: Entry) => Number(entry.id) || 0)) + 1;
      }
    } catch { /* nothing saved */ }
    // Hands-free starts by itself only when the microphone is already allowed, so no prompt appears unasked.
    navigator.permissions?.query({ name: 'microphone' as PermissionName }).then((status) => {
      if (!live) return;
      setMicGranted(status.state === 'granted');
      status.onchange = () => setMicGranted(status.state === 'granted');
    }).catch(() => {});
    setOnline(navigator.onLine !== false);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const onVisibility = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVisibility);
    // Voices load asynchronously in some browsers; asking once starts the load.
    if ('speechSynthesis' in window) window.speechSynthesis.getVoices();
    return () => { live = false; document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); };
  }, []);

  const loadPlan = useCallback(async () => {
    const url = apiUrl();
    if (!url) return;
    try {
      const token = await getCheckoutToken();
      const response = await fetch(`${url}/me/pro`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      if (!response.ok) return;
      const body = (await response.json()) as Plan;
      setPlan(body);
      // Pro members start on Pro; everyone else stays on the everyday model.
      setTier(body.plan === 'pro' ? 'pro' : 'standard');
      // Pro members only ever see Pro.
    } catch { /* the plan card is optional */ }
  }, []);
  // Loaded on every page, so a Pro member's wake word works without opening the chat first.
  useEffect(() => { if (available) void loadPlan(); }, [available, loadPlan, session.status]);
  useEffect(() => { if (open) void loadPlan(); }, [loadPlan, open]);
  useEffect(() => {
    try { window.sessionStorage.setItem(ENTRIES_KEY, JSON.stringify(entries.slice(-60).map((entry) => (entry.kind === 'user' && entry.photos ? { ...entry, photos: undefined } : entry)))); } catch { /* storage full */ }
  }, [entries]);
  // Ready to type as soon as the chat opens on a computer (phones wait for a tap, so the keyboard stays down).
  useEffect(() => {
    if (!open || listening || !window.matchMedia('(pointer: fine)').matches) return undefined;
    const timer = window.setTimeout(() => composerRef.current?.focus({ preventScroll: true }), 250);
    return () => window.clearTimeout(timer);
  }, [listening, open]);
  useEffect(() => { if (session.profile?.phone && !payPhone) setPayPhone(session.profile.phone); }, [payPhone, session.profile?.phone]);

  const savePrefs = useCallback(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, memory, speak, handsFree: handsFreeChosen.current ? handsFree : undefined, lang: languageRef.current ?? undefined }));
    } catch { /* storage full or blocked */ }
  }, [handsFree, memory, prefs, speak]);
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
    utterances.current.clear();
    setSpeaking(false);
  }, []);

  // Watchdog: some browsers never report the end of speech. Once the voice has gone quiet, move on and listen.
  useEffect(() => {
    if (!speaking || typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
    let quiet = 0;
    const timer = window.setInterval(() => {
      const synth = window.speechSynthesis;
      if (synth.paused) synth.resume();
      quiet = synth.speaking || synth.pending ? 0 : quiet + 1;
      if (quiet >= 3) {
        queuedSpeech.current = 0;
        utterances.current.clear();
        setSpeaking(false);
      }
    }, 300);
    return () => window.clearInterval(timer);
  }, [speaking]);

  const say = useCallback((sentence: string) => {
    if (!speak || typeof window === 'undefined' || !('speechSynthesis' in window) || !sentence) return;
    const language = languageRef.current ?? (navigator.language || 'en-US');
    const utterance = new SpeechSynthesisUtterance(sentence);
    const voice = pickVoice(language, prefsRef.current.voiceURI);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? language;
    utterance.rate = prefsRef.current.rate;
    utterance.pitch = prefsRef.current.pitch;
    let done = false;
    const finished = () => {
      if (done) return;
      done = true;
      utterances.current.delete(utterance);
      queuedSpeech.current = Math.max(0, queuedSpeech.current - 1);
      if (queuedSpeech.current === 0) setSpeaking(false);
    };
    utterance.onend = finished;
    utterance.onerror = finished;
    utterances.current.add(utterance);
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
    } else if (action?.type === 'clear_basket') {
      cart.clear();
    } else if (action?.type === 'checkout') {
      router.push('/checkout');
    } else if (action?.type === 'handoff') {
      push({ kind: 'handoff', handoff: { email: action.email, phone: action.phone, summary: String(action.summary ?? '') } });
    } else if (action?.type === 'navigate' && typeof action.page === 'string') {
      const href = pageHref(action.page, typeof action.query === 'string' ? action.query : undefined);
      if (!href) return;
      // Step aside so the page Saplaya opened is visible; voice keeps going in the small bar.
      if (voiceModeRef.current === 'full') setVoiceMode('mini');
      else if (window.matchMedia('(max-width: 639px)').matches) setOpen(false);
      go(router, href);
    } else if (action?.type === 'open_product' && typeof action.product_id === 'string') {
      if (voiceModeRef.current === 'full') setVoiceMode('mini');
      else if (window.matchMedia('(max-width: 639px)').matches) setOpen(false);
      router.push(`/products/${encodeURIComponent(action.product_id)}`);
    }
  }, [cart, push, router]);

  const send = useCallback(async (raw: string, viaVoice = false, spokenLanguage?: string, attached: ChatPhoto[] = []) => {
    const text = raw.trim();
    if (!text && !attached.length) return;
    // Speak the answer in the language the person used.
    if (spokenLanguage) languageRef.current = spokenLanguage;
    stopSpeaking();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    followUpRef.current = false;
    if (voiceModeRef.current === 'off') setOpen(true);
    setLimitReached(false);
    setDraft('');
    setInterim('');
    setBusy(true);
    const userEntry = push({ kind: 'user', text, ...(attached.length ? { photos: attached.map((photo) => photo.preview) } : {}) });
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
          language: spokenLanguage || navigator.language || undefined,
          place: market.placeName ? [market.placeName, market.countryName].filter(Boolean).join(', ').slice(0, 160) : undefined,
          time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || undefined,
          memory,
          ...(tiers.length ? { tier: plan?.plan === 'pro' ? tier : 'standard' } : {}),
          voice: viaVoice,
          ...(attached.length ? { images: attached.map((photo) => ({ mime: photo.mime, data: photo.data })) } : {}),
          ...(prefsRef.current.nickname.trim() ? { nickname: prefsRef.current.nickname.trim() } : {}),
          ...(prefsRef.current.about.trim() ? { about: prefsRef.current.about.trim() } : {}),
          style: prefsRef.current.style,
          ...(prefsRef.current.replyLanguage ? { reply_language: prefsRef.current.replyLanguage } : {}),
          session_id: window.sessionStorage.getItem(SESSION_KEY) ?? undefined,
          basket: cart.lines.map((line) => ({ product_id: line.product.id, qty: line.qty, ...(line.pkg ? { pkg: line.pkg } : {}), name: labeledName(line.product), unit: line.product.unit })),
        }),
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null);
        if (body?.code === 'daily_limit' || body?.code === 'pro_required' || body?.code === 'photo_limit') {
          push({ kind: 'upgrade', text: String(body.error) });
          setLimitReached(true);
          // A spoken question always gets a spoken answer, even when it is a limit.
          if (viaVoice) say(String(body.error));
          return;
        }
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
            if (viaVoice) say(String(data.error));
          } else if (event === 'done' && data.session_id) {
            window.sessionStorage.setItem(SESSION_KEY, data.session_id);
          }
        }
      }
      if (speechBuffer.trim()) say(speechBuffer.trim());
      setPlan((current) => (current && current.plan === 'standard' ? { ...current, used: { messages: current.used.messages + 1, voice: current.used.voice + (viaVoice ? 1 : 0), images: (current.used.images ?? 0) + attached.length } } : current));
      // Like a conversation: when Saplaya asks a question by voice, listen for the answer.
      // In voice mode the conversation simply continues, like a call.
      followUpRef.current = viaVoice && ((voiceModeRef.current !== 'off' && prefsRef.current.conversation) || /[?？]\s*$/.test(replyText.trim()));
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = error instanceof Error ? error.message : 'Something went wrong.';
        push({ kind: 'error', text: message });
        if (viaVoice) say(message);
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }, [applyAction, cart.lines, market.countryName, market.placeName, memory, plan?.plan, push, savePrefs, say, stopSpeaking, tier, tiers.length]);

  const stopWake = useCallback(() => {
    wakeWantedRef.current = false;
    wakeRef.current?.abort();
    wakeRef.current = null;
  }, []);

  /** The browser's own recogniser: one language at a time. Used where recording is not possible. */
  const listenWithBrowser = useCallback(() => {
    const Constructor = recognitionConstructor();
    if (!Constructor) return;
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
    if (voiceModeRef.current === 'off') setOpen(true);
    ding();
    // Give the wake listener a moment to release the microphone.
    window.setTimeout(() => {
      try { recognition.start(); } catch { setListening(false); }
    }, 120);
  }, [listenLanguage, send, stopSpeaking, stopWake]);


  /** Records the sentence and has it written down in whatever language was spoken. */
  const listenAnyLanguage = useCallback(async () => {
    const cancel = new AbortController();
    const end = new AbortController();
    captureRef.current = { cancel, end };
    setListening(true);
    setInterim('');
    if (voiceModeRef.current === 'off') setOpen(true);
    ding();
    const tokenReady = getCheckoutToken();
    // Live words on computers, where the browser's recogniser can share the microphone. A guess only:
    // the recording decides what was said.
    let liveText = '';
    /** Words the recogniser is sure of: lets Saplaya answer without waiting for the transcript. */
    let sureText = '';
    let sureCount = 0;
    let finalCount = 0;
    const Constructor = recognitionConstructor();
    let live: Recognition | null = null;
    if (Constructor && window.matchMedia('(pointer: fine)').matches) {
      live = new Constructor();
      live.lang = listenLanguage();
      live.interimResults = true;
      live.continuous = true;
      live.onresult = (event) => {
        let heard = '';
        let sure = '';
        let sureParts = 0;
        let finals = 0;
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          heard += result[0].transcript;
          if (result.isFinal) {
            finals += 1;
            // Chrome and Edge report confidence; speech in another language scores low.
            if (typeof result[0].confidence === 'number' && result[0].confidence >= 0.7) { sure += result[0].transcript; sureParts += 1; }
          }
        }
        liveText = heard.trim();
        sureText = sure.trim();
        sureCount = sureParts;
        finalCount = finals;
        setInterim(liveText);
      };
      live.onerror = () => {};
      try { live.start(); } catch { live = null; }
    }
    try {
      const result = await captureUtterance({ onLevel: setMicLevel, signal: cancel.signal, endSignal: end.signal });
      // The recogniser usually settles its last words a moment after the speech ends.
      for (let wait = 0; live && wait < 5 && liveText && finalCount === 0; wait += 1) await new Promise((resolve) => window.setTimeout(resolve, 100));
      live?.abort();
      setListening(false);
      if (!result || cancel.signal.aborted) { setInterim(''); return; }
      // Fast path: the recogniser understood every part with confidence, in the language it listened in.
      if (live && sureText && sureCount === finalCount && sureText.length >= liveText.length * 0.9) {
        setInterim('');
        void send(sureText, true, live.lang);
        return;
      }
      setTranscribing(true);
      const token = await tokenReady;
      const response = await fetch(`${apiUrl()}/assistant/transcribe`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'audio/wav' },
        body: result.audio,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error ?? 'Saplaya could not hear that clearly. Please try again.');
      const text = typeof body?.text === 'string' ? body.text.trim() : '';
      setInterim('');
      if (!text) {
        const message = 'Sorry, I did not catch that. Please say it again.';
        push({ kind: 'error', text: message });
        say(message);
        // In voice mode, listen again once the apology is spoken.
        followUpRef.current = voiceModeRef.current !== 'off';
        return;
      }
      void send(text, true, typeof body?.language === 'string' ? body.language : undefined);
    } catch (error) {
      live?.abort();
      setInterim('');
      if ((error as { name?: string })?.name === 'NotAllowedError') {
        setMicBlocked(true);
      } else if (liveText) {
        // The browser heard something: better than nothing.
        void send(liveText, true);
      } else if (!cancel.signal.aborted) {
        const message = error instanceof Error ? error.message : 'Saplaya could not hear that clearly. Please try again.';
        push({ kind: 'error', text: message });
        say(message);
      }
    } finally {
      if (captureRef.current?.cancel === cancel) captureRef.current = null;
      setListening(false);
      setTranscribing(false);
      setMicLevel(0);
    }
  }, [listenLanguage, push, say, send]);

  const startListening = useCallback(() => {
    // Barge-in: the mic always silences Saplaya and cancels a reply in progress.
    stopSpeaking();
    abortRef.current?.abort();
    stopWake();
    captureRef.current?.cancel.abort();
    // Out of free voice messages: say so at once rather than record a question that cannot be answered.
    const current = planRef.current;
    if (current?.plan === 'standard' && current.limits && current.used.voice >= current.limits.voice) {
      const message = 'You have used today’s free voice messages. Type instead, or get Pro for unlimited voice.';
      push({ kind: 'upgrade', text: message });
      setLimitReached(true);
      if (voiceModeRef.current === 'off') setOpen(true);
      say(message);
      return;
    }
    if (canCapture()) {
      // Give the wake listener a moment to release the microphone.
      window.setTimeout(() => { void listenAnyLanguage(); }, 120);
      return;
    }
    listenWithBrowser();
  }, [listenAnyLanguage, listenWithBrowser, push, say, stopSpeaking, stopWake]);

  const toggleListening = useCallback(() => {
    if (listening) {
      // Done talking: send what was said so far.
      captureRef.current?.end.abort();
      commandRef.current?.stop();
      return;
    }
    startListening();
  }, [listening, startListening]);

  // Ask a follow-up by voice once Saplaya has finished speaking.
  useEffect(() => {
    if (busy || speaking || listening || transcribing || !followUpRef.current) return;
    followUpRef.current = false;
    startListening();
  }, [busy, listening, speaking, startListening, transcribing]);

  // Latest handlers for the long-lived wake listener, so a basket change does not restart it.
  const sendRef = useRef(send);
  const startListeningRef = useRef(startListening);
  useEffect(() => {
    sendRef.current = send;
    startListeningRef.current = startListening;
  }, [send, startListening]);

  // Hands-free: listen for "Saplaya" (or "supplier") while the page is open and Saplaya is idle.
  const isPro = plan?.plan === 'pro';
  // Like Siri: whenever a Saplaya page is open and online. It starts by itself only once the microphone is allowed.
  const wakeActive = handsFree && (micGranted || wakeConsent || handsFreeChosen.current) && online && canWake && available && !hidden && visible && !listening && !transcribing && !busy && !speaking && !micBlocked;
  useEffect(() => {
    if (!wakeActive) {
      stopWake();
      return;
    }
    const Constructor = recognitionConstructor();
    if (!Constructor) return;
    wakeWantedRef.current = true;
    let restartTimer = 0;
    let pendingTimer = 0;
    /** Failures in a row (no network, microphone busy): wait longer before trying again. */
    let failures = 0;
    /** Waking up opens the voice stage at once, wherever the person is on the site. */
    const showStage = () => {
      // Answer the name at once, like Siri: tone, buzz and the voice screen, before anything else.
      ding();
      if (voiceModeRef.current === 'off') voiceModeRef.current = 'full';
      setVoiceMode(voiceModeRef.current);
    };
    const listenNow = () => {
      window.clearTimeout(pendingTimer);
      stopWake();
      showStage();
      startListeningRef.current();
    };
    const begin = () => {
      if (!wakeWantedRef.current) return;
      const recognition = new Constructor();
      recognition.lang = listenLanguage();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        failures = 0;
        for (let i = event.resultIndex ?? 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const transcript: string = result[0].transcript;
          const match = WAKE_WORD.exec(transcript);
          if (!match) continue;
          const request = transcript.slice(match.index + match[0].length).trim();
          if (!result.isFinal) {
            // Heard the name: show it straight away. People often carry on in the same breath
            // ("Saplaya, how much are tomatoes?"), so wait a moment for the rest before recording,
            // or the first words would be lost.
            showStage();
            window.clearTimeout(pendingTimer);
            pendingTimer = window.setTimeout(listenNow, request ? 2500 : 700);
            return;
          }
          window.clearTimeout(pendingTimer);
          const confidence = result[0].confidence;
          // The whole request in one breath, understood with confidence: answer it at once.
          if (request.length > 1 && (typeof confidence !== 'number' || confidence === 0 || confidence >= 0.6)) {
            stopWake();
            showStage();
            ding();
            void sendRef.current(request, true, recognition.lang);
          } else {
            // Just the name, or words it could not make out (perhaps another language): record and transcribe.
            listenNow();
          }
          return;
        }
      };
      recognition.onerror = (event) => {
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setMicBlocked(true);
          wakeWantedRef.current = false;
        } else if (event?.error && event.error !== 'no-speech' && event.error !== 'aborted') {
          failures += 1;
        }
      };
      // Browsers end continuous listening after a while; start again while hands-free is on.
      recognition.onend = () => {
        if (wakeRef.current === recognition) wakeRef.current = null;
        if (wakeWantedRef.current) restartTimer = window.setTimeout(begin, failures ? Math.min(30_000, 1000 * 2 ** failures) : 300);
      };
      wakeRef.current = recognition;
      try { recognition.start(); } catch { /* already running */ }
    };
    begin();
    return () => {
      window.clearTimeout(restartTimer);
      window.clearTimeout(pendingTimer);
      stopWake();
    };
  }, [listenLanguage, stopWake, wakeActive]);

  useEffect(() => () => {
    commandRef.current?.abort();
    wakeRef.current?.abort();
    abortRef.current?.abort();
    stopSpeaking();
  }, [stopSpeaking]);

  // Other pages (for example the account page) can open Saplaya's settings.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const section = (event as CustomEvent<{ section?: SettingsSection }>).detail?.section;
      setOpen(true);
      setSettingsSection(section ?? 'plan');
      setSettingsOpen(true);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
  }, []);

  const authed = useCallback(async (path: string, init?: RequestInit) => {
    const token = await getCheckoutToken();
    return fetch(`${apiUrl()}${path}`, { ...init, headers: { ...(init?.headers ?? {}), Authorization: `Bearer ${token}` }, cache: 'no-store' });
  }, []);

  const changeSettings = useCallback((patch: Partial<AssistantSettings>) => {
    if (patch.speak !== undefined) { setSpeak(patch.speak); if (!patch.speak) stopSpeaking(); }
    if (patch.handsFree !== undefined) { handsFreeChosen.current = true; setMicBlocked(false); setHandsFree(patch.handsFree); if (patch.handsFree) setWakeConsent(true); }
    if (patch.memory !== undefined) setMemory(patch.memory);
    setPrefs((current) => ({ ...current, ...patch }));
  }, [stopSpeaking]);

  /** Adds chosen or pasted photos, within the per-message and daily limits. */
  const addPhotos = useCallback(async (files: File[]) => {
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (!images.length) return;
    const current = planRef.current;
    const leftToday = current?.plan === 'standard' && current.limits?.images !== undefined ? Math.max(0, current.limits.images - (current.used.images ?? 0)) : Infinity;
    const room = Math.min(PHOTOS_PER_MESSAGE - photos.length, leftToday - photos.length);
    if (room <= 0) {
      if (leftToday <= photos.length) {
        push({ kind: 'upgrade', text: 'You have used today’s free photos. Get Pro to send as many as you like.' });
        setLimitReached(true);
      } else {
        push({ kind: 'error', text: `Up to ${PHOTOS_PER_MESSAGE} photos per message.` });
      }
      return;
    }
    try {
      const ready = await Promise.all(images.slice(0, room).map((file) => shrinkPhoto(file)));
      setPhotos((existing) => [...existing, ...ready].slice(0, PHOTOS_PER_MESSAGE));
    } catch (error) {
      push({ kind: 'error', text: error instanceof Error ? error.message : 'This photo could not be read.' });
    }
  }, [photos.length, push]);

  const newChat = useCallback(() => {
    abortRef.current?.abort();
    stopSpeaking();
    window.sessionStorage.removeItem(SESSION_KEY);
    setEntries([]);
    setUpgradeOpen(false);
  }, [stopSpeaking]);

  const buyPro = useCallback(async () => {
    setPayError('');
    const digits = payPhone.replace(/[^\d+]/g, '');
    const phone = digits.startsWith('+') ? digits : digits.startsWith('0') ? `+255${digits.slice(1)}` : `+255${digits}`;
    if (!/^\+[1-9]\d{8,14}$/.test(phone)) {
      setPayError('Enter your mobile money number, for example 0712 345 678.');
      return;
    }
    setPaying(true);
    try {
      const token = await getCheckoutToken();
      const response = await fetch(`${apiUrl()}/me/pro/checkout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, name: session.profile?.full_name || undefined }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || typeof body?.redirect_url !== 'string') throw new Error(body?.error ?? 'Could not open the payment page. Please try again.');
      window.location.assign(body.redirect_url);
    } catch (error) {
      setPayError(error instanceof Error ? error.message : 'Could not open the payment page. Please try again.');
      setPaying(false);
    }
  }, [payPhone, session.profile?.full_name]);

  if (!available || hidden) return null;

  const estimate = cart.lines.reduce((sum, line) => {
    const total = Math.round(packagedPrice(line.product, line.product.retail_price, line.pkg ?? 'essential') * line.qty);
    return lineCounts(total) ? sum + total : sum;
  }, 0);
  const submit = () => {
    if (!draft.trim() && !photos.length) return;
    const attached = photos;
    setPhotos([]);
    void send(draft, false, undefined, attached);
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit();
  };
  const close = () => { setOpen(false); setMenuOpen(false); stopSpeaking(); commandRef.current?.abort(); };
  /** Hides the panel but keeps the reply streaming and speaking, so the person can carry on browsing. */
  const minimize = () => { setOpen(false); setMenuOpen(false); };
  const startVoice = () => {
    setMenuOpen(false);
    setOpen(false);
    voiceModeRef.current = 'full';
    setVoiceMode('full');
    if (!listening && !busy) startListening();
  };
  const endVoice = () => {
    followUpRef.current = false;
    commandRef.current?.abort();
    stopSpeaking();
    voiceModeRef.current = 'off';
    setVoiceMode('off');
  };
  const voiceToChat = () => { endVoice(); setOpen(true); };
  const voiceState: VoiceState = listening ? 'listening' : busy || transcribing ? 'thinking' : speaking ? 'speaking' : 'idle';
  const lastUser = [...entries].reverse().find((entry) => entry.kind === 'user');
  const lastReply = [...entries].reverse().find((entry) => entry.kind === 'assistant' || entry.kind === 'upgrade' || entry.kind === 'error');
  const replyCaption = lastReply && (!lastUser || lastReply.id > lastUser.id) && 'text' in lastReply ? lastReply.text : '';
  const voiceLeft = plan?.limits ? Math.max(0, plan.limits.voice - plan.used.voice) : null;
  const working = busy || speaking || listening;
  const iconButton = 'grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-soft transition hover:bg-milk hover:text-ink';
  const headerButton = cn(iconButton, isPro && 'text-white/80 hover:bg-white/10 hover:text-white');
  const proReady = tiers.some((option) => option.id === 'pro' && option.available);
  const messagesLeft = plan?.limits ? Math.max(0, plan.limits.messages - plan.used.messages) : null;
  const signedIn = session.status === 'signed_in';

  const upgradePanel = (
    <div className="rounded-3xl border border-sun bg-gradient-to-b from-sun-soft to-white p-4">
      <p className="flex items-center gap-2 font-display text-base font-extrabold text-ink"><Crown size={18} aria-hidden className="text-sun-deep" /> Saplaya Pro</p>
      <ul className="mt-2 space-y-1 text-[13px] text-ink">
        {PRO_FEATURES.map((feature) => <li key={feature} className="flex gap-2"><Check size={15} aria-hidden className="mt-0.5 shrink-0 text-leaf" />{feature}</li>)}
      </ul>
      {plan && <p className="mt-3 text-sm text-ink-soft"><strong className="text-lg text-ink">{formatTZS(plan.price_tzs)}</strong> for {plan.days} days. It does not renew by itself.</p>}
      {!signedIn ? (
        <button type="button" onClick={() => session.openAuth('Log in to get Saplaya Pro.')} className="mt-3 w-full rounded-full bg-leaf px-4 py-2.5 text-sm font-extrabold text-white hover:bg-leaf-deep">Log in to get Pro</button>
      ) : plan?.can_buy === false || !proReady ? (
        <p className="mt-3 text-sm font-semibold text-ink-soft">Pro is not available right now. Please try again later.</p>
      ) : (
        <form className="mt-3 space-y-2" onSubmit={(event) => { event.preventDefault(); void buyPro(); }}>
          <label className="block text-xs font-bold text-ink" htmlFor="pro-phone">Mobile money number</label>
          <input id="pro-phone" type="tel" inputMode="tel" autoComplete="tel" value={payPhone} onChange={(event) => setPayPhone(event.target.value)} placeholder="0712 345 678" className="h-11 w-full rounded-2xl border border-line bg-white px-3 text-[16px] outline-none focus:border-leaf" />
          {payError && <p role="alert" className="text-xs font-semibold text-red-700">{payError}</p>}
          <button type="submit" disabled={paying} className="w-full rounded-full bg-leaf px-4 py-2.5 text-sm font-extrabold text-white hover:bg-leaf-deep disabled:opacity-60">{paying ? 'Opening payment…' : 'Pay with mobile money or card'}</button>
        </form>
      )}
    </div>
  );

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.section
            key="assistant-panel"
            role="dialog"
            aria-label={NAME}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className={cn('fixed inset-0 z-50 flex flex-col bg-white sm:overflow-hidden sm:rounded-3xl sm:border sm:border-line sm:shadow-[0_30px_80px_-24px_rgba(20,40,20,0.45)]', maximized ? 'sm:inset-6 lg:inset-x-[max(1.5rem,calc(50vw-32rem))]' : 'sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(44rem,calc(100dvh-3rem))] sm:w-[27rem]')}
          >
            <header className={cn('flex items-center gap-1 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]', isPro ? 'bg-[#06180C] text-white' : 'border-b border-line')}>
              <IntelligenceMark size={30} active={listening || speaking} />
              <h2 className="ml-1.5 flex min-w-0 flex-1 items-center gap-1.5 truncate font-display text-[15px] font-extrabold tracking-tight">
                {NAME}
                {isPro && <span className="flex items-center gap-1 rounded-full bg-gradient-to-r from-[#FFE082] to-[#FFB300] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#2B1D00]"><Crown size={11} aria-hidden />Pro</span>}
              </h2>
              <button type="button" onClick={newChat} aria-label="New chat" title="New chat" className={headerButton}><SquarePen size={17} aria-hidden /></button>
              {canWake && (
                <button
                  type="button"
                  onClick={() => changeSettings({ handsFree: !handsFree })}
                  aria-pressed={handsFree}
                  aria-label={handsFree ? 'Turn off “Hey Saplaya”' : 'Turn on “Hey Saplaya”'}
                  title={handsFree ? '“Hey Saplaya” on' : '“Hey Saplaya” off'}
                  className={cn(headerButton, handsFree && (isPro ? 'bg-[#FFD54F] text-[#2B1D00] hover:bg-[#FFD54F]' : 'bg-sun text-ink hover:bg-sun'))}
                >
                  {handsFree ? <Ear size={17} aria-hidden /> : <EarOff size={17} aria-hidden />}
                </button>
              )}
              <button type="button" onClick={() => changeSettings({ speak: !speak })} aria-label={speak ? 'Mute voice' : 'Turn voice on'} title={speak ? 'Mute voice' : 'Voice off'} className={headerButton}>
                {speak ? <Volume2 size={17} aria-hidden /> : <VolumeX size={17} aria-hidden />}
              </button>
              <button type="button" onClick={() => { setSettingsSection('plan'); setSettingsOpen(true); }} aria-label="Settings" title="Settings" className={headerButton}><Settings2 size={17} aria-hidden /></button>
              <button type="button" onClick={() => setMaximized((value) => !value)} aria-label={maximized ? 'Make smaller' : 'Make larger'} title={maximized ? 'Make smaller' : 'Make larger'} className={cn(headerButton, 'hidden sm:grid')}>
                {maximized ? <Minimize2 size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}
              </button>
              <button type="button" onClick={minimize} aria-label="Minimize (keeps working)" title="Minimize" className={headerButton}><Minus size={18} aria-hidden /></button>
              <button type="button" onClick={close} aria-label={`Close ${NAME}`} className={headerButton}><X size={18} aria-hidden /></button>
            </header>
            {isPro && handsFree && micBlocked && <p className="bg-sun-soft px-4 py-1.5 text-[11px] font-semibold text-ink">Allow the microphone to use hands-free.</p>}

            <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 text-[15px]" aria-live="polite">
              <div className="mx-auto flex max-w-2xl flex-col gap-4">
                {proNotice && (
                  <p role="status" className="flex items-start gap-2 rounded-2xl bg-leaf-soft px-3.5 py-2.5 text-sm font-semibold text-leaf-deep">
                    <Crown size={16} aria-hidden className="mt-0.5 shrink-0" /><span className="flex-1">{proNotice}</span>
                    <button type="button" onClick={() => setProNotice(null)} aria-label="Dismiss" className="shrink-0"><X size={14} aria-hidden /></button>
                  </p>
                )}
                {upgradeOpen && upgradePanel}
                {entries.length === 0 && !listening && !upgradeOpen && (
                  <div className="flex flex-col items-center pt-[12vh] text-center sm:pt-10">
                    <IntelligenceMark size={56} />
                    <p className="mt-4 font-display text-2xl font-extrabold text-ink">What can I help with?</p>
                    <div className="mt-6 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                      {SUGGESTIONS.map((suggestion) => (
                        <button key={suggestion} type="button" onClick={() => void send(suggestion)} className="rounded-2xl border border-line px-3.5 py-3 text-left text-[13px] font-semibold text-ink-soft transition hover:border-leaf/40 hover:bg-milk hover:text-ink">
                          {suggestion}
                        </button>
                      ))}
                    </div>
                    <p className="mt-4 flex items-center gap-1.5 text-xs text-ink-soft"><ImagePlus size={14} aria-hidden className="text-leaf" />Send a photo of a shopping list, your fridge or a dish.</p>
                    {canWake && !micGranted && !wakeConsent && (
                      <button
                        type="button"
                        onClick={() => { handsFreeChosen.current = true; setHandsFree(true); setMicBlocked(false); setWakeConsent(true); }}
                        className="mt-4 inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-[13px] font-extrabold text-sun transition hover:bg-leaf-deep"
                      >
                        <Ear size={16} aria-hidden />Turn on “Hey Saplaya”
                      </button>
                    )}
                    {canWake && (micGranted || wakeConsent) && handsFree && (
                      <p className="mt-4 text-xs text-ink-soft">Say “Saplaya” any time this site is open. Speak in any language.</p>
                    )}
                  </div>
                )}
                {entries.map((entry) => {
                  if (entry.kind === 'user') {
                    return (
                      <div key={entry.id} className="ml-auto flex max-w-[85%] flex-col items-end gap-1.5">
                        {entry.photos?.length ? (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {entry.photos.map((src, index) => <img key={index} src={src} alt="Your photo" className="h-24 w-24 rounded-2xl object-cover ring-1 ring-line" />)}
                          </div>
                        ) : null}
                        {entry.text && <p className="whitespace-pre-line rounded-3xl bg-milk px-4 py-2.5 text-ink ring-1 ring-line">{entry.text}</p>}
                      </div>
                    );
                  }
                  if (entry.kind === 'assistant') {
                    return (
                      <div key={entry.id} className="flex gap-3">
                        <IntelligenceMark size={26} className="mt-0.5 shrink-0" />
                        <p className="min-w-0 flex-1 whitespace-pre-line leading-relaxed text-ink">{entry.text}</p>
                      </div>
                    );
                  }
                  if (entry.kind === 'error') return <p key={entry.id} role="alert" className="rounded-2xl bg-red-50 px-3.5 py-2 text-sm text-red-700">{entry.text}</p>;
                  if (entry.kind === 'upgrade') {
                    return (
                      <div key={entry.id} className="rounded-2xl border border-sun bg-sun-soft px-3.5 py-3 text-sm text-ink">
                        <p>{entry.text}</p>
                        <button type="button" onClick={() => setUpgradeOpen(true)} className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-leaf px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-leaf-deep"><Crown size={14} aria-hidden />Get Pro</button>
                      </div>
                    );
                  }
                  if (entry.kind === 'handoff') {
                    return (
                      <div key={entry.id} className="flex flex-wrap gap-2 pl-9">
                        <a href={`tel:${entry.handoff.phone.replace(/\s+/g, '')}`} className="inline-flex items-center gap-1.5 rounded-full bg-leaf px-3 py-1.5 text-sm font-bold text-white"><Phone size={14} aria-hidden />{entry.handoff.phone}</a>
                        <a href={`mailto:${entry.handoff.email}?subject=${encodeURIComponent('Help with my Saplaya order')}&body=${encodeURIComponent(entry.handoff.summary)}`} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm font-bold text-ink"><Mail size={14} aria-hidden />{entry.handoff.email}</a>
                      </div>
                    );
                  }
                  const { card } = entry;
                  return (
                    <div key={entry.id} className="ml-9 rounded-2xl border border-line bg-white p-3 text-sm shadow-sm">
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
                  <p className="ml-auto flex max-w-[85%] items-center gap-2 rounded-3xl border border-dashed border-sun-deep px-4 py-2.5 italic text-ink-soft">
                    <span aria-hidden className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-sun-deep" />{interim || 'Listening…'}
                  </p>
                )}
                {busy && (
                  <span aria-label="Thinking" className="flex gap-1 pl-9">
                    {[0, 1, 2].map((dot) => <span key={dot} className="h-2 w-2 animate-bounce rounded-full bg-leaf/60" style={{ animationDelay: `${dot * 120}ms` }} />)}
                  </span>
                )}
              </div>
            </div>

            <div className="px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1">
              {cart.lines.length > 0 && (
                <p className="mx-1 mb-1.5 flex items-center gap-1.5 truncate text-xs text-ink-soft">
                  <ShoppingBasket size={14} aria-hidden className="shrink-0 text-ink" />
                  <span className="truncate">{cart.lines.slice(0, 3).map((line) => `${line.qty} ${line.product.unit} ${labeledName(line.product)}`).join(', ')}{cart.lines.length > 3 ? ` +${cart.lines.length - 3}` : ''}</span>
                  <span className="ml-auto shrink-0 font-bold text-ink">≈ {formatTZS(estimate)}</span>
                </p>
              )}
              <form onSubmit={onSubmit} className={cn('relative rounded-[26px] border bg-white p-2 shadow-[0_6px_24px_-12px_rgba(20,40,20,0.35)]', isPro ? 'border-[#FFB300]/50 focus-within:border-[#FFB300]' : 'border-line focus-within:border-leaf/50')}>
                {photos.length > 0 && (
                  <div className="flex gap-2 px-1.5 pt-1">
                    {photos.map((photo, index) => (
                      <span key={index} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={photo.preview} alt={`Photo ${index + 1}`} className="h-16 w-16 rounded-2xl object-cover ring-1 ring-line" />
                        <button type="button" aria-label={`Remove photo ${index + 1}`} onClick={() => setPhotos((list) => list.filter((_, at) => at !== index))} className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-ink text-white"><X size={12} aria-hidden /></button>
                      </span>
                    ))}
                  </div>
                )}
                <textarea
                  ref={composerRef}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } }}
                  onPaste={(event) => {
                    const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'));
                    if (files.length) { event.preventDefault(); void addPhotos(files); }
                  }}
                  rows={1}
                  maxLength={1000}
                  placeholder={photos.length ? 'Ask about your photo' : `Message ${NAME}`}
                  aria-label={`Message ${NAME}`}
                  className="max-h-32 min-h-[2.5rem] w-full resize-none bg-transparent px-2.5 py-2 text-[15px] outline-none focus:outline-none focus-visible:outline-none focus-visible:ring-0 [field-sizing:content]"
                />
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => photoInputRef.current?.click()} aria-label="Add photos" title="Add photos" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-soft transition hover:bg-milk hover:text-ink"><ImagePlus size={18} aria-hidden /></button>
                  <input ref={photoInputRef} type="file" accept="image/*" multiple hidden onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void addPhotos(files); }} />
                  {isPro ? (
                    <span className="inline-flex h-8 items-center gap-1 rounded-full bg-gradient-to-r from-[#FFE082] to-[#FFB300] px-2.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#2B1D00]"><Crown size={13} aria-hidden />Pro</span>
                  ) : (
                    <button type="button" onClick={() => setUpgradeOpen(true)} className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-extrabold text-ink-soft transition hover:bg-milk hover:text-ink">
                      <Crown size={14} aria-hidden className="text-sun-deep" />{messagesLeft !== null && messagesLeft <= 5 ? `${messagesLeft} left today` : 'Get Pro'}
                    </button>
                  )}
                  <span className="flex-1" />
                  {canListen && (
                    <button type="button" onClick={toggleListening} aria-pressed={listening} aria-label={listening ? 'Stop listening' : 'Speak'} className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-full transition', listening ? 'animate-pulse bg-red-600 text-white' : 'text-ink-soft hover:bg-milk hover:text-ink')}>
                      {listening ? <Square size={14} aria-hidden /> : <Mic size={18} aria-hidden />}
                    </button>
                  )}
                  {canListen && (
                    <button type="button" onClick={startVoice} aria-label="Voice mode" title="Voice mode" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-sun transition hover:bg-leaf-deep"><AudioLines size={17} aria-hidden /></button>
                  )}
                  <button type="submit" disabled={(!draft.trim() && !photos.length) || busy} aria-label="Send" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-leaf text-white transition hover:bg-leaf-deep disabled:bg-line disabled:text-ink-mute"><ArrowUp size={18} aria-hidden /></button>
                </div>
              </form>
              <p className="mt-1.5 text-center text-[10px] text-ink-mute">{NAME} can make mistakes. Check prices and amounts before you pay.</p>
            </div>
            <AnimatePresence>
              {settingsOpen && (
                <SettingsPanel
                  settings={{ ...prefs, speak, handsFree, memory }}
                  onChange={changeSettings}
                  section={settingsSection}
                  onSection={setSettingsSection}
                  onClose={() => setSettingsOpen(false)}
                  plan={plan}
                  isPro={isPro}
                  signedIn={signedIn}
                  canWake={canWake}
                  language={languageRef.current ?? (typeof navigator !== 'undefined' ? navigator.language : 'en')}
                  onGetPro={() => { setSettingsOpen(false); setUpgradeOpen(true); }}
                  onLogin={() => session.openAuth('Log in to get Saplaya Pro.')}
                  onClearChat={newChat}
                  authed={authed}
                />
              )}
            </AnimatePresence>
          </motion.section>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {voiceMode !== 'off' && (
          <VoiceStage
            key={voiceMode}
            state={voiceState}
            heard={interim || (lastUser && 'text' in lastUser ? lastUser.text : '')}
            reply={replyCaption}
            minimized={voiceMode === 'mini'}
            isPro={isPro}
            voiceLeft={isPro ? null : voiceLeft}
            limitReached={limitReached}
            canListen={canListen}
            handsFree={handsFree && canWake}
            onMic={toggleListening}
            level={micLevel}
            onEnd={endVoice}
            onChat={voiceToChat}
            onMinimize={() => setVoiceMode('mini')}
            onExpand={() => setVoiceMode('full')}
            onUpgrade={() => { endVoice(); setOpen(true); setUpgradeOpen(true); }}
            keepAwake={prefs.keepAwake}
            haptics={prefs.haptics}
            nickname={prefs.nickname.trim() || undefined}
            onSettings={() => { endVoice(); setOpen(true); setSettingsSection('voice'); setSettingsOpen(true); }}
          />
        )}
      </AnimatePresence>

      {!open && voiceMode === 'off' && (
        <motion.button
          type="button"
          // Opens the chat, like other assistants. Voice starts only from the microphone (or "Saplaya" with Pro hands-free).
          onClick={() => setOpen(true)}
          whileTap={{ scale: 0.92 }}
          animate={tucked && !working ? { x: -120, opacity: 0 } : { x: 0, opacity: 1 }}
          transition={{ type: 'spring', damping: 26, stiffness: 300 }}
          tabIndex={tucked && !working ? -1 : undefined}
          aria-label={`Chat with ${NAME}`}
          title={NAME}
          className={cn(
            'fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-4 z-50 flex items-center gap-2.5 rounded-full font-display font-extrabold tracking-tight text-ink shadow-[0_12px_28px_-10px_rgba(18,63,22,0.75)] sm:left-6 sm:border sm:border-sun sm:bg-white sm:py-1.5 sm:pl-1.5 sm:pr-5 xl:bottom-8',
            listening && 'sm:border-red-300',
            isPro && 'sm:border-[#FFB300] sm:bg-[#06180C] sm:text-[#FFE082]',
          )}
        >
          <span className="relative">
            <IntelligenceMark size={52} active={listening || (handsFree && wakeActive)} className="sm:hidden" />
            <IntelligenceMark size={42} active={listening || (handsFree && wakeActive)} className="hidden sm:inline-block" />
            {!listening && working && <span aria-hidden className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 animate-pulse rounded-full bg-sun ring-2 ring-white" />}
            {listening && <span aria-hidden className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-red-600 text-white ring-2 ring-white"><Mic size={11} /></span>}
          </span>
          <span className="hidden sm:inline">{NAME}{isPro ? ' Pro' : ''}</span>
        </motion.button>
      )}
    </>
  );
}
