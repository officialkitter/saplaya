'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Check, Mail, Mic, Phone, SendHorizontal, ShoppingBasket, Square, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useStorefrontCart } from '@/lib/cart';
import { useCustomerSession } from '@/lib/customer-session';
import { cn, formatTZS } from '@/lib/format';
import { usePackagePercentages } from '@/lib/packages';
import { isPackageId } from '@/lib/product-variants';
import { isStorefrontProduct } from '@/lib/storefront';
import { getCheckoutToken } from '@/lib/storefront-auth';

type Language = 'en' | 'sw';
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

type NewEntry = Entry extends infer E ? (E extends unknown ? Omit<E, 'id'> : never) : never;

const HIDDEN_PREFIXES = ['/admin', '/staff', '/login', '/auth', '/checkout', '/farmers', '/for-farmers', '/401', '/403', '/server-error'];
const SESSION_KEY = 'saplaya.assistant.session';
const PREFS_KEY = 'saplaya.assistant.prefs';

const copy = {
  en: {
    title: 'Saplaya assistant',
    hint: 'Tap the mic and say what you need, for example "2 kg tomatoes and a bunch of spinach".',
    placeholder: 'Type or tap the mic',
    listening: 'Listening...',
    basket: 'Basket',
    empty: 'Your basket is empty.',
    approx: 'approx.',
    subtotal: 'Items',
    delivery: 'Delivery',
    total: 'Total',
    yes: 'Yes, continue',
    change: 'Change something',
    memory: 'Remember my preferences',
    memoryNote: 'Signed-in accounts only. Off by default.',
    forget: 'Delete my assistant data',
    privacy: 'Voice is turned into text by your browser. Conversations are deleted after 30 days. Saplaya never asks for your PIN, password or card number.',
    team: 'Talk to the Saplaya team',
  },
  sw: {
    title: 'Msaidizi wa Saplaya',
    hint: 'Gusa maikrofoni na useme unachohitaji, kwa mfano "nyanya kilo mbili na mchicha fungu moja".',
    placeholder: 'Andika au gusa maikrofoni',
    listening: 'Ninasikiliza...',
    basket: 'Kikapu',
    empty: 'Kikapu chako kiko tupu.',
    approx: 'takriban',
    subtotal: 'Bidhaa',
    delivery: 'Usafirishaji',
    total: 'Jumla',
    yes: 'Ndiyo, endelea',
    change: 'Badilisha kitu',
    memory: 'Kumbuka mapendeleo yangu',
    memoryNote: 'Kwa akaunti zilizoingia tu. Imezimwa mwanzoni.',
    forget: 'Futa data yangu ya msaidizi',
    privacy: 'Sauti inabadilishwa kuwa maandishi na kivinjari chako. Mazungumzo yanafutwa baada ya siku 30. Saplaya haitakuuliza PIN, nenosiri wala namba ya kadi.',
    team: 'Ongea na timu ya Saplaya',
  },
} as const;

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

/** Splits streamed text into finished sentences so speech can start before the reply ends. */
function takeSentences(buffer: string): [string[], string] {
  const sentences: string[] = [];
  let rest = buffer;
  let match = /^([\s\S]*?[.!?])\s+/.exec(rest);
  while (match) {
    sentences.push(match[1].trim());
    rest = rest.slice(match[0].length);
    match = /^([\s\S]*?[.!?])\s+/.exec(rest);
  }
  return [sentences, rest];
}

export function AssistantWidget() {
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const cart = useStorefrontCart();
  const session = useCustomerSession();
  const percentages = usePackagePercentages();
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<Language>('en');
  const [memory, setMemory] = useState(false);
  const [speak, setSpeak] = useState(true);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');
  const [interim, setInterim] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const recognitionRef = useRef<Recognition | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const t = copy[language];
  const hidden = HIDDEN_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  const canListen = recognitionConstructor() !== null;

  useEffect(() => {
    const base = apiUrl();
    if (!base) return;
    let live = true;
    fetch(`${base}/assistant/status`).then((response) => response.json()).then((body) => {
      if (live) setAvailable(body?.available === true);
    }).catch(() => {});
    try {
      const prefs = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? '{}');
      if (prefs.language === 'sw') setLanguage('sw');
      if (prefs.memory === true) setMemory(true);
      if (prefs.speak === false) setSpeak(false);
    } catch { /* first visit */ }
    return () => { live = false; };
  }, []);

  useEffect(() => {
    try { window.localStorage.setItem(PREFS_KEY, JSON.stringify({ language, memory, speak })); } catch { /* storage full or blocked */ }
  }, [language, memory, speak]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [entries, interim]);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  const say = useCallback((sentence: string) => {
    if (!speak || typeof window === 'undefined' || !('speechSynthesis' in window) || !sentence) return;
    const utterance = new SpeechSynthesisUtterance(sentence);
    utterance.lang = language === 'sw' ? 'sw-TZ' : 'en-US';
    window.speechSynthesis.speak(utterance);
  }, [language, speak]);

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

  const send = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    stopSpeaking();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setDraft('');
    setInterim('');
    setBusy(true);
    const userEntry = push({ kind: 'user', text });
    let replyId: number | null = null;
    let speechBuffer = '';
    const appendReply = (delta: string) => {
      if (replyId === null) {
        replyId = push({ kind: 'assistant', text: delta });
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
          language,
          memory,
          session_id: window.sessionStorage.getItem(SESSION_KEY) ?? undefined,
          basket: cart.lines.map((line) => ({ product_id: line.product.id, qty: line.qty, ...(line.pkg ? { pkg: line.pkg } : {}), name: line.product.name, unit: line.product.unit })),
        }),
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? 'The assistant is not available right now.');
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
    } catch (error) {
      if (!controller.signal.aborted) push({ kind: 'error', text: error instanceof Error ? error.message : 'Something went wrong.' });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }, [applyAction, cart.lines, language, memory, push, say, stopSpeaking]);

  const toggleListening = useCallback(() => {
    // Barge-in: the mic always silences the assistant and cancels a reply in progress.
    stopSpeaking();
    abortRef.current?.abort();
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const Constructor = recognitionConstructor();
    if (!Constructor) return;
    const recognition = new Constructor();
    recognition.lang = language === 'sw' ? 'sw-TZ' : 'en-US';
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
    recognition.onerror = () => setListening(false);
    recognition.onend = () => {
      setListening(false);
      setInterim('');
      if (finalText.trim()) void send(finalText);
    };
    recognitionRef.current = recognition;
    setListening(true);
    setOpen(true);
    recognition.start();
  }, [language, listening, send, stopSpeaking]);

  useEffect(() => () => {
    recognitionRef.current?.abort();
    abortRef.current?.abort();
    stopSpeaking();
  }, [stopSpeaking]);

  const forgetEverything = useCallback(async () => {
    try {
      const token = await getCheckoutToken();
      await fetch(`${apiUrl()}/me/assistant/memory`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    } catch { /* shown below either way */ }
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

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.section
            key="assistant-panel"
            role="dialog"
            aria-label={t.title}
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            className="fixed bottom-[calc(9rem+env(safe-area-inset-bottom))] left-4 z-50 flex max-h-[min(36rem,calc(100dvh-11rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-line bg-white shadow-[0_24px_60px_-20px_rgba(20,40,20,0.45)] sm:left-6 lg:bottom-28"
          >
            <header className="flex items-center gap-2 border-b border-line px-4 py-3">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-leaf text-white"><Mic size={16} aria-hidden /></span>
              <h2 className="flex-1 font-display text-base font-extrabold">{t.title}</h2>
              <div className="flex rounded-full bg-leaf-soft p-0.5 text-xs font-bold" role="group" aria-label="Language">
                {(['en', 'sw'] as const).map((value) => (
                  <button key={value} type="button" aria-pressed={language === value} onClick={() => setLanguage(value)} className={cn('rounded-full px-2.5 py-1', language === value ? 'bg-leaf text-white' : 'text-leaf-deep')}>
                    {value === 'en' ? 'EN' : 'SW'}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => { setSpeak((value) => !value); stopSpeaking(); }} aria-label={speak ? 'Mute spoken replies' : 'Speak replies'} title={speak ? 'Mute spoken replies' : 'Speak replies'} className="grid h-8 w-8 place-items-center rounded-full text-ink-soft hover:bg-leaf-soft">
                {speak ? <Volume2 size={18} aria-hidden /> : <VolumeX size={18} aria-hidden />}
              </button>
              <button type="button" onClick={() => { setOpen(false); stopSpeaking(); }} aria-label="Close assistant" className="grid h-8 w-8 place-items-center rounded-full text-ink-soft hover:bg-leaf-soft">
                <X size={18} aria-hidden />
              </button>
            </header>

            <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm" aria-live="polite">
              {entries.length === 0 && <p className="text-ink-soft">{t.hint}</p>}
              {entries.map((entry) => {
                if (entry.kind === 'user') return <p key={entry.id} className="ml-8 rounded-2xl rounded-br-md bg-leaf px-3 py-2 text-white">{entry.text}</p>;
                if (entry.kind === 'assistant') return <p key={entry.id} className="mr-8 rounded-2xl rounded-bl-md bg-leaf-soft px-3 py-2 text-ink">{entry.text}</p>;
                if (entry.kind === 'error') return <p key={entry.id} role="alert" className="rounded-2xl bg-red-50 px-3 py-2 text-red-700">{entry.text}</p>;
                if (entry.kind === 'handoff') {
                  return (
                    <div key={entry.id} className="rounded-2xl border border-line p-3">
                      <p className="font-bold">{t.team}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <a href={`tel:${entry.handoff.phone.replace(/\s+/g, '')}`} className="inline-flex items-center gap-1.5 rounded-full bg-leaf px-3 py-1.5 font-bold text-white"><Phone size={14} aria-hidden />{entry.handoff.phone}</a>
                        <a href={`mailto:${entry.handoff.email}?subject=${encodeURIComponent('Help with my Saplaya order')}&body=${encodeURIComponent(entry.handoff.summary)}`} className="inline-flex items-center gap-1.5 rounded-full border border-leaf px-3 py-1.5 font-bold text-leaf-deep"><Mail size={14} aria-hidden />{entry.handoff.email}</a>
                      </div>
                    </div>
                  );
                }
                const { card } = entry;
                return (
                  <div key={entry.id} className="rounded-2xl border-2 border-leaf p-3">
                    <ul className="space-y-1">
                      {card.lines.map((line, index) => (
                        <li key={index} className="flex justify-between gap-3">
                          <span>{line.qty} {line.unit} {line.name}{line.package && line.package !== 'essential' ? ` (${line.package})` : ''}</span>
                          <span className="shrink-0 font-semibold">{formatTZS(line.line_total)}</span>
                        </li>
                      ))}
                    </ul>
                    <dl className="mt-2 space-y-0.5 border-t border-line pt-2">
                      <div className="flex justify-between"><dt>{t.subtotal}</dt><dd>{formatTZS(card.subtotal)}</dd></div>
                      <div className="flex justify-between"><dt>{t.delivery}</dt><dd>{formatTZS(card.delivery_fee)}</dd></div>
                      <div className="flex justify-between text-base font-extrabold"><dt>{t.total}</dt><dd>{formatTZS(card.amount)}</dd></div>
                    </dl>
                    <div className="mt-3 flex gap-2">
                      <button type="button" disabled={busy} onClick={() => void send(language === 'sw' ? 'Ndiyo' : 'Yes')} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-leaf px-3 py-2 font-bold text-white disabled:opacity-50"><Check size={16} aria-hidden />{t.yes}</button>
                      <button type="button" disabled={busy} onClick={() => setDraft(language === 'sw' ? 'Nataka kubadilisha ' : 'I want to change ')} className="flex-1 rounded-full border border-line px-3 py-2 font-bold">{t.change}</button>
                    </div>
                  </div>
                );
              })}
              {(listening || interim) && <p className="ml-8 rounded-2xl rounded-br-md border border-dashed border-leaf px-3 py-2 italic text-ink-soft">{interim || t.listening}</p>}
              {busy && <p className="text-xs text-ink-soft" aria-hidden>...</p>}
            </div>

            <div className="border-t border-line bg-leaf-soft/40 px-4 py-2 text-xs">
              <p className="flex items-center gap-1.5 font-bold"><ShoppingBasket size={14} aria-hidden />{t.basket}</p>
              {cart.lines.length === 0 ? <p className="text-ink-soft">{t.empty}</p> : (
                <p className="mt-0.5 text-ink-soft">
                  {cart.lines.slice(0, 4).map((line) => `${line.qty} ${line.product.unit} ${line.product.name}`).join(', ')}{cart.lines.length > 4 ? ` +${cart.lines.length - 4}` : ''}
                  <span className="ml-1 font-bold text-ink">· {t.approx} {formatTZS(estimate)}</span>
                </p>
              )}
            </div>

            <form onSubmit={onSubmit} className="flex items-center gap-2 border-t border-line px-3 py-2.5">
              {canListen && (
                <button type="button" onClick={toggleListening} aria-pressed={listening} aria-label={listening ? 'Stop listening' : 'Talk to the assistant'} className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full text-white', listening ? 'animate-pulse bg-red-600' : 'bg-leaf hover:bg-leaf-deep')}>
                  {listening ? <Square size={16} aria-hidden /> : <Mic size={18} aria-hidden />}
                </button>
              )}
              <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1000} placeholder={t.placeholder} aria-label={t.placeholder} className="min-w-0 flex-1 rounded-full border border-line px-3 py-2 text-sm outline-none focus:border-leaf" />
              <button type="submit" disabled={!draft.trim()} aria-label="Send" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink text-white disabled:opacity-40"><SendHorizontal size={16} aria-hidden /></button>
            </form>

            <details className="border-t border-line px-4 py-2 text-xs text-ink-soft">
              <summary className="cursor-pointer font-bold">Privacy</summary>
              <p className="mt-1">{t.privacy}</p>
              {session.status === 'signed_in' && (
                <label className="mt-2 flex items-start gap-2">
                  <input type="checkbox" checked={memory} onChange={(event) => setMemory(event.target.checked)} className="mt-0.5" />
                  <span><span className="font-bold text-ink">{t.memory}</span><br />{t.memoryNote}</span>
                </label>
              )}
              <button type="button" onClick={() => void forgetEverything()} className="mt-2 inline-flex items-center gap-1 font-bold text-red-700 hover:underline"><Trash2 size={12} aria-hidden />{t.forget}</button>
            </details>
          </motion.section>
        )}
      </AnimatePresence>

      <motion.button
        type="button"
        onClick={() => (canListen && !open ? toggleListening() : setOpen((value) => !value))}
        whileTap={{ scale: 0.92 }}
        aria-label={open ? 'Close the Saplaya assistant' : 'Ask the Saplaya assistant'}
        title="Ask Saplaya"
        className={cn('fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-4 z-50 flex h-14 items-center gap-2 rounded-full pl-4 pr-5 font-bold text-white shadow-[0_10px_24px_-8px_rgba(46,125,50,0.8)] sm:left-6 lg:bottom-8', listening ? 'bg-red-600' : 'bg-leaf hover:bg-leaf-deep')}
      >
        <Mic size={22} aria-hidden className={listening ? 'animate-pulse' : undefined} />
        <span className="hidden sm:inline">{language === 'sw' ? 'Uliza Saplaya' : 'Ask Saplaya'}</span>
      </motion.button>
    </>
  );
}
