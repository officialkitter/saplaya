'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Crown, Maximize2, MessageSquareText, Mic, Minimize2, PhoneOff, Settings2, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/format';
import { useStorefrontProducts } from '@/lib/storefront';
import { buzz } from './settings';

export type VoiceState = 'listening' | 'thinking' | 'speaking' | 'idle';

const STATUS: Record<VoiceState, string> = {
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  idle: 'Ready',
};

/** Colours of the orb for each state. Standard is Saplaya green; Pro adds gold. */
const GLOW: Record<'standard' | 'pro', Record<VoiceState, [string, string]>> = {
  standard: {
    listening: ['#FFD54F', '#4CAF50'],
    thinking: ['#7CFFB2', '#1B5E20'],
    speaking: ['#A5FFCF', '#2E7D32'],
    idle: ['#4CAF50', '#0B2A12'],
  },
  pro: {
    listening: ['#FFE082', '#FFB300'],
    thinking: ['#FFF3C4', '#B8860B'],
    speaking: ['#FFF8E1', '#E09B00'],
    idle: ['#FFD54F', '#3A2A00'],
  },
};

/** A ring of bars around the core that moves with the voice: the microphone while listening, Saplaya while speaking. */
function VoiceRing({ state, level, size, color }: { state: VoiceState; level: number; size: number; color: string }) {
  const reduce = useReducedMotion();
  const bars = 64;
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (reduce || (state !== 'speaking' && state !== 'thinking' && state !== 'listening')) return undefined;
    let frame = 0;
    const loop = () => { setTick((value) => value + 1); frame = window.requestAnimationFrame(loop); };
    frame = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(frame);
  }, [reduce, state]);
  const time = tick / 60;
  return (
    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 200 200" aria-hidden>
      {Array.from({ length: bars }, (_, index) => {
        const angle = (index / bars) * Math.PI * 2;
        let amount = 0.08;
        if (state === 'listening') amount = 0.1 + Math.min(1, level) * (0.55 + 0.45 * Math.sin(index * 1.7 + time * 9));
        else if (state === 'speaking') amount = 0.18 + 0.3 * (0.5 + 0.5 * Math.sin(index * 0.9 + time * 7)) * (0.6 + 0.4 * Math.sin(time * 3.1 + index * 0.21));
        else if (state === 'thinking') amount = 0.12 + 0.22 * Math.max(0, Math.sin(angle * 2 - time * 5));
        const inner = 64;
        const outer = inner + 6 + amount * 26;
        return (
          <line
            key={index}
            x1={100 + Math.cos(angle) * inner}
            y1={100 + Math.sin(angle) * inner}
            x2={100 + Math.cos(angle) * outer}
            y2={100 + Math.sin(angle) * outer}
            stroke={color}
            strokeOpacity={0.35 + amount * 0.6}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        );
      })}
      <circle cx="100" cy="100" r={size > 100 ? 60 : 58} fill="none" stroke={color} strokeOpacity="0.18" />
    </svg>
  );
}

/** The glowing core with instrument rings: it breathes while idle, pulses while speaking. */
export function VoiceOrb({ state, size = 240, level = 0, pro = false }: { state: VoiceState; size?: number; level?: number; pro?: boolean }) {
  const reduce = useReducedMotion();
  const [light, deep] = GLOW[pro ? 'pro' : 'standard'][state];
  const pulse = state === 'speaking' ? [1, 1.08, 0.97, 1.05, 1] : state === 'listening' ? [1, 1.04, 1] : [1, 1.025, 1];
  const period = state === 'speaking' ? 1.1 : state === 'listening' ? 1.6 : 3.2;
  const small = size < 100;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }} aria-hidden>
      {!small && <VoiceRing state={state} level={level} size={size} color={light} />}
      <motion.div
        className="absolute rounded-full"
        style={{ inset: small ? 0 : size * 0.05, background: `conic-gradient(from 0deg, transparent 0 62%, ${light}66 78%, transparent 92%)` }}
        animate={reduce ? undefined : { rotate: 360 }}
        transition={{ duration: state === 'thinking' ? 1.6 : 8, repeat: Infinity, ease: 'linear' }}
      />
      {!small && (
        <motion.div
          className="absolute rounded-full border border-dashed"
          style={{ inset: size * 0.13, borderColor: `${light}33` }}
          animate={reduce ? undefined : { rotate: -360 }}
          transition={{ duration: 30, repeat: Infinity, ease: 'linear' }}
        />
      )}
      <div className="absolute inset-0 grid place-items-center transition-transform duration-100" style={{ transform: state === 'listening' ? `scale(${1 + Math.min(1, level) * 0.18})` : undefined }}>
        <motion.div
          className="absolute rounded-full"
          style={{
            inset: size * (small ? 0.14 : 0.28),
            background: `radial-gradient(circle at 36% 30%, #ffffff 0%, ${light} 20%, ${deep} 64%, #020805 100%)`,
            boxShadow: `0 0 ${size * 0.22}px ${light}88, 0 0 ${size * 0.45}px ${deep}66, inset 0 0 ${size * 0.08}px #ffffff66`,
          }}
          animate={reduce ? undefined : { scale: pulse }}
          transition={{ duration: period, repeat: Infinity, ease: 'easeInOut' }}
        />
        {/* The Saplaya leaf, etched into the core */}
        {!small && (
          <svg viewBox="0 0 24 24" className="relative opacity-70" style={{ width: size * 0.13, height: size * 0.13 }}>
            <path d="M12 21c0-6 0-9 0-11M12 10c0-3.5 2.6-6 7-6 0 4.4-2.5 7-7 7M12 13c0-3-2.2-5-6-5 0 3.6 2.2 5.6 6 5.6" fill="none" stroke="white" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </div>
      {state === 'listening' && !reduce && (
        <motion.div
          className="absolute rounded-full border-2"
          style={{ inset: size * (small ? 0.14 : 0.28), borderColor: `${light}aa` }}
          animate={{ scale: [1, 1.7], opacity: [0.7, 0] }}
          transition={{ duration: 1.3, repeat: Infinity, ease: 'easeOut' }}
        />
      )}
    </div>
  );
}

/** Fresh produce from the Market, slowly orbiting the orb: the call happens inside the market. */
function MarketOrbit({ state, pro }: { state: VoiceState; pro: boolean }) {
  const reduce = useReducedMotion();
  const filters = useMemo(() => ({}), []);
  const { products } = useStorefrontProducts(18, null, filters);
  const photos = useMemo(() => {
    const seen = new Set<string>();
    return products.filter((product) => product.image_url && !seen.has(product.image_url) && seen.add(product.image_url)).slice(0, 14);
  }, [products]);
  if (!photos.length) return null;
  const rings = [photos.slice(0, Math.ceil(photos.length / 2)), photos.slice(Math.ceil(photos.length / 2))];
  const speed = state === 'speaking' ? 0.6 : state === 'thinking' ? 0.75 : 1;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden">
      {rings.map((ring, ringIndex) => {
        const radius = ringIndex === 0 ? 'min(44vw, 330px)' : 'min(62vw, 470px)';
        return (
          <motion.div
            key={ringIndex}
            className="absolute"
            style={{ width: 0, height: 0 }}
            animate={reduce ? undefined : { rotate: ringIndex === 0 ? 360 : -360 }}
            transition={{ duration: (ringIndex === 0 ? 90 : 140) * speed, repeat: Infinity, ease: 'linear' }}
          >
            {ring.map((product, index) => {
              const angle = (index / ring.length) * 360 + ringIndex * 18;
              const chip = ringIndex === 0 ? 64 : 52;
              return (
                <div key={product.id} className="absolute left-0 top-0" style={{ transform: `rotate(${angle}deg) translateX(${radius}) rotate(${-angle}deg)` }}>
                  <motion.div
                    className={cn('-translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full bg-white shadow-[0_10px_30px_-10px_rgba(0,0,0,0.8)] ring-2', pro ? 'ring-[#FFD54F]/40' : 'ring-[#7CFFB2]/30')}
                    style={{ width: chip, height: chip }}
                    animate={reduce ? undefined : { rotate: ringIndex === 0 ? -360 : 360, opacity: state === 'listening' ? 0.55 : 0.4 }}
                    transition={{ rotate: { duration: (ringIndex === 0 ? 90 : 140) * speed, repeat: Infinity, ease: 'linear' }, opacity: { duration: 0.6 } }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={product.image_url!} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain p-1" />
                  </motion.div>
                </div>
              );
            })}
          </motion.div>
        );
      })}
    </div>
  );
}

/** Rows of a farm field running to the horizon, under the orb. */
function FieldHorizon({ pro }: { pro: boolean }) {
  const reduce = useReducedMotion();
  const line = pro ? 'rgba(255,213,79,0.45)' : 'rgba(124,255,178,0.4)';
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[42%] overflow-hidden [perspective:420px]">
      <motion.div
        className="absolute -inset-x-1/2 bottom-[-40%] top-0 origin-bottom [transform:rotateX(68deg)]"
        style={{
          backgroundImage: `repeating-linear-gradient(90deg, ${line} 0 2px, transparent 2px 46px), repeating-linear-gradient(0deg, ${line} 0 1px, transparent 1px 46px)`,
          maskImage: 'linear-gradient(to top, black 25%, transparent 90%)',
          WebkitMaskImage: 'linear-gradient(to top, black 25%, transparent 90%)',
        }}
        animate={reduce ? undefined : { backgroundPositionY: ['0px', '46px'] }}
        transition={{ duration: 2.6, repeat: Infinity, ease: 'linear' }}
      />
    </div>
  );
}

/** Makes the device part of the call: screen stays on, the status bar turns dark, the tab shows the state, phones buzz. */
function useDeviceEffects(state: VoiceState, active: boolean, { keepAwake, haptics }: { keepAwake: boolean; haptics: boolean }) {
  const previous = useRef<VoiceState>(state);
  useEffect(() => {
    if (!active || !keepAwake) return undefined;
    let lock: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const request = () => {
      const wake = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      wake?.request('screen').then((granted) => { if (cancelled) void granted.release(); else lock = granted; }).catch(() => {});
    };
    request();
    const onVisible = () => { if (document.visibilityState === 'visible') request(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVisible); void lock?.release().catch(() => {}); };
  }, [active, keepAwake]);

  useEffect(() => {
    if (!active) return undefined;
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = meta?.getAttribute('content');
    meta?.setAttribute('content', '#04120A');
    const title = document.title;
    return () => {
      if (meta && before) meta.setAttribute('content', before);
      document.title = title.replace(/^(Listening|Thinking|Speaking) · /, '');
    };
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const clean = document.title.replace(/^(Listening|Thinking|Speaking) · /, '');
    document.title = state === 'idle' ? clean : `${STATUS[state]} · ${clean}`;
    if (previous.current !== state) {
      if (state === 'listening') buzz(haptics, 18);
      else if (state === 'speaking' && previous.current !== 'speaking') buzz(haptics, [10, 40, 10]);
    }
    previous.current = state;
  }, [active, haptics, state]);
}

type Props = {
  state: VoiceState;
  heard: string;
  reply: string;
  minimized: boolean;
  isPro: boolean;
  voiceLeft: number | null;
  limitReached: boolean;
  canListen: boolean;
  handsFree: boolean;
  level?: number;
  keepAwake?: boolean;
  haptics?: boolean;
  /** The shopper's name, for the greeting. */
  nickname?: string;
  onMic: () => void;
  onEnd: () => void;
  onChat: () => void;
  onMinimize: () => void;
  onExpand: () => void;
  onUpgrade: () => void;
  onSettings: () => void;
};

/**
 * Voice mode: a dark, full-screen stage inside the market, with the orb, live transcript and
 * spoken captions. Minimized, it becomes a floating bar so the person can keep using the page.
 */
export function VoiceStage({
  state, heard, reply, minimized, isPro, voiceLeft, limitReached, canListen, handsFree, level = 0, keepAwake = true, haptics = true, nickname,
  onMic, onEnd, onChat, onMinimize, onExpand, onUpgrade, onSettings,
}: Props) {
  useDeviceEffects(state, true, { keepAwake, haptics });
  const accent = isPro ? '#FFD54F' : '#7CFFB2';
  const greeting = nickname ? `Hi ${nickname}. ` : '';
  const hint = state === 'idle'
    ? (handsFree ? `${greeting}Say “Saplaya”, or tap the microphone` : `${greeting}Tap the microphone to talk`)
    : STATUS[state];

  if (minimized) {
    return (
      <motion.div
        role="region"
        aria-label="Saplaya voice"
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        className={cn('fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-[60] mx-auto flex w-[min(94vw,28rem)] items-center gap-3 rounded-full border py-1.5 pl-1.5 pr-2 text-white shadow-[0_20px_50px_-15px_rgba(0,0,0,0.7)] backdrop-blur xl:bottom-6', isPro ? 'border-[#FFD54F]/40 bg-[#120D02]/95' : 'border-white/10 bg-[#04120A]/95')}
      >
        <button type="button" onClick={onExpand} aria-label="Open Saplaya voice" className="shrink-0"><VoiceOrb state={state} size={48} pro={isPro} /></button>
        <button type="button" onClick={onExpand} className="min-w-0 flex-1 text-left">
          <span className="block text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: accent }}>{STATUS[state]}</span>
          <span className="block truncate text-sm text-white/85">{state === 'listening' ? heard || 'Go ahead, I’m listening' : reply || hint}</span>
        </button>
        {canListen && (
          <button type="button" onClick={onMic} aria-label={state === 'listening' ? 'Stop listening' : 'Talk'} className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full', state === 'listening' ? 'bg-sun text-ink' : 'bg-white/10 hover:bg-white/20')}>
            {state === 'listening' ? <Square size={14} /> : <Mic size={17} />}
          </button>
        )}
        <button type="button" onClick={onExpand} aria-label="Expand" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/20"><Maximize2 size={16} /></button>
        <button type="button" onClick={onEnd} aria-label="End voice" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#C62828] hover:bg-[#B71C1C]"><PhoneOff size={16} /></button>
      </motion.div>
    );
  }

  return (
    <motion.section
      role="dialog"
      aria-label="Saplaya voice"
      initial={{ opacity: 0, scale: 1.03 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.02 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className="fixed inset-0 z-[60] flex flex-col overflow-hidden text-white"
      style={{ background: isPro
        ? 'radial-gradient(120% 90% at 50% 38%, #2A2006 0%, #0E0B03 48%, #030201 100%)'
        : 'radial-gradient(120% 90% at 50% 38%, #0E3A1A 0%, #061A0D 46%, #020805 100%)' }}
    >
      <MarketOrbit state={state} pro={isPro} />
      {/* A soft vignette keeps the captions readable over the produce */}
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(70% 50% at 50% 42%, transparent 0%, rgba(2,8,5,0.45) 72%, rgba(2,8,5,0.8) 100%)' }} />
      <FieldHorizon pro={isPro} />

      <header className="relative flex items-center gap-2 px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
        <span className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.32em] text-white/85">
          <span className={cn('h-2 w-2 rounded-full', state === 'idle' && 'bg-white/40')} style={state === 'idle' ? undefined : { background: accent, boxShadow: `0 0 10px ${accent}` }} />
          Saplaya Intelligence
          {isPro && <span className="flex items-center gap-1 rounded-full bg-gradient-to-r from-[#FFE082] to-[#FFB300] px-2 py-0.5 text-[10px] tracking-[0.18em] text-[#2B1D00]"><Crown size={11} />Pro</span>}
        </span>
        <span className="flex-1" />
        <button type="button" onClick={onSettings} aria-label="Voice settings" title="Settings" className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20"><Settings2 size={18} /></button>
        <button type="button" onClick={onChat} aria-label="Switch to chat" title="Chat" className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20"><MessageSquareText size={18} /></button>
        <button type="button" onClick={onMinimize} aria-label="Minimize" title="Minimize" className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20"><Minimize2 size={18} /></button>
      </header>

      <div className="relative flex flex-1 flex-col items-center justify-center px-6">
        <VoiceOrb state={state} size={260} level={level} pro={isPro} />
        <AnimatePresence mode="wait">
          <motion.p key={hint} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-6 text-center text-[13px] font-bold uppercase tracking-[0.3em]" style={{ color: accent }}>
            {hint}
          </motion.p>
        </AnimatePresence>
        <div className="mt-5 w-full max-w-2xl text-center" aria-live="polite">
          {heard && <p className="text-base text-white/60">“{heard}”</p>}
          {reply && state !== 'listening' && (
            <motion.p key={reply.slice(0, 24)} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mx-auto mt-3 line-clamp-5 max-w-xl text-xl font-semibold leading-relaxed text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)] sm:text-2xl">{reply}</motion.p>
          )}
          {limitReached && !isPro && (
            <button type="button" onClick={onUpgrade} className="mt-5 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#FFE082] to-[#FFB300] px-5 py-2.5 text-sm font-extrabold text-[#2B1D00] hover:brightness-105"><Crown size={16} />Get Pro for unlimited voice</button>
          )}
        </div>
      </div>

      <footer className="relative flex flex-col items-center gap-3 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-6">
          {canListen && (
            <button
              type="button"
              onClick={onMic}
              aria-label={state === 'listening' ? 'Stop listening' : 'Talk'}
              className={cn('grid h-16 w-16 place-items-center rounded-full transition', state === 'listening' ? 'text-ink' : 'bg-white/12 text-white ring-1 ring-white/20 hover:bg-white/20')}
              style={state === 'listening' ? { background: accent, boxShadow: `0 0 30px ${accent}88` } : undefined}
            >
              {state === 'listening' ? <Square size={20} /> : <Mic size={26} />}
            </button>
          )}
          <button type="button" onClick={onEnd} aria-label="End voice" className="grid h-16 w-16 place-items-center rounded-full bg-[#C62828] text-white shadow-[0_0_30px_#C6282855] transition hover:bg-[#B71C1C]"><PhoneOff size={24} /></button>
        </div>
        <p className="text-center text-[11px] text-white/50">
          {voiceLeft !== null ? `${voiceLeft} free voice ${voiceLeft === 1 ? 'message' : 'messages'} left today · ` : ''}Speak any language. Minimize to keep browsing.
        </p>
      </footer>
    </motion.section>
  );
}
