'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Crown, Maximize2, MessageSquareText, Mic, Minimize2, PhoneOff, Square } from 'lucide-react';
import { cn } from '@/lib/format';

export type VoiceState = 'listening' | 'thinking' | 'speaking' | 'idle';

const STATUS: Record<VoiceState, string> = {
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  idle: 'Ready',
};

/** Colours of the orb for each state: Saplaya green, with sun yellow while listening. */
const GLOW: Record<VoiceState, [string, string]> = {
  listening: ['#FFD54F', '#4CAF50'],
  thinking: ['#4CAF50', '#1B5E20'],
  speaking: ['#7CFFB2', '#2E7D32'],
  idle: ['#2E7D32', '#0B2A12'],
};

/** The glowing core with rotating rings: it breathes while idle, pulses while speaking. */
export function VoiceOrb({ state, size = 240, level = 0 }: { state: VoiceState; size?: number; /** Microphone level 0 to 1 while listening. */ level?: number }) {
  const reduce = useReducedMotion();
  const [light, deep] = GLOW[state];
  const pulse = state === 'speaking' ? [1, 1.09, 0.97, 1.06, 1] : state === 'listening' ? [1, 1.05, 1] : [1, 1.025, 1];
  const period = state === 'speaking' ? 1.1 : state === 'listening' ? 1.6 : 3.2;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }} aria-hidden>
      {/* Outer instrument rings */}
      <motion.div
        className="absolute inset-0 rounded-full border border-white/10"
        style={{ background: `conic-gradient(from 0deg, transparent 0 70%, ${light}55 80%, transparent 90%)` }}
        animate={reduce ? undefined : { rotate: 360 }}
        transition={{ duration: state === 'thinking' ? 2.2 : 9, repeat: Infinity, ease: 'linear' }}
      />
      <motion.div
        className="absolute rounded-full border border-dashed border-white/15"
        style={{ inset: size * 0.08 }}
        animate={reduce ? undefined : { rotate: -360 }}
        transition={{ duration: 24, repeat: Infinity, ease: 'linear' }}
      />
      <div className="absolute rounded-full border border-white/10" style={{ inset: size * 0.16 }} />
      {/* Tick marks */}
      <svg className="absolute inset-0 h-full w-full opacity-40" viewBox="0 0 100 100">
        {Array.from({ length: 60 }, (_, index) => (
          <line key={index} x1="50" y1="1.5" x2="50" y2={index % 5 === 0 ? 5 : 3.2} stroke="white" strokeWidth={index % 5 === 0 ? 0.5 : 0.25} transform={`rotate(${index * 6} 50 50)`} />
        ))}
      </svg>
      {/* Core: grows with the voice while listening */}
      <div className="absolute inset-0 grid place-items-center transition-transform duration-100" style={{ transform: state === 'listening' ? `scale(${1 + Math.min(1, level) * 0.22})` : undefined }}>
      <motion.div
        className="absolute rounded-full"
        style={{
          inset: size * 0.24,
          background: `radial-gradient(circle at 38% 32%, #ffffff 0%, ${light} 22%, ${deep} 62%, #020805 100%)`,
          boxShadow: `0 0 ${size * 0.25}px ${light}88, 0 0 ${size * 0.5}px ${deep}66, inset 0 0 ${size * 0.1}px #ffffff55`,
        }}
        animate={reduce ? undefined : { scale: pulse }}
        transition={{ duration: period, repeat: Infinity, ease: 'easeInOut' }}
      />
      </div>
      {state === 'listening' && !reduce && (
        <motion.div
          className="absolute rounded-full border-2"
          style={{ inset: size * 0.24, borderColor: `${light}aa` }}
          animate={{ scale: [1, 1.6], opacity: [0.7, 0] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeOut' }}
        />
      )}
    </div>
  );
}

type Props = {
  state: VoiceState;
  /** What the person is saying (live), or last said. */
  heard: string;
  /** Saplaya's latest reply, shown as captions. */
  reply: string;
  minimized: boolean;
  isPro: boolean;
  /** Voice messages left today for Standard; null for Pro. */
  voiceLeft: number | null;
  /** Shown when the free voice limit is reached. */
  limitReached: boolean;
  canListen: boolean;
  handsFree: boolean;
  /** Microphone level 0 to 1. */
  level?: number;
  onMic: () => void;
  onEnd: () => void;
  onChat: () => void;
  onMinimize: () => void;
  onExpand: () => void;
  onUpgrade: () => void;
};

/**
 * Voice mode: a dark, full-screen stage with the orb, live transcript and spoken captions.
 * Minimized, it becomes a floating bar so the person can use the page while Saplaya keeps going.
 */
export function VoiceStage({
  state, heard, reply, minimized, isPro, voiceLeft, limitReached, canListen, handsFree, level = 0,
  onMic, onEnd, onChat, onMinimize, onExpand, onUpgrade,
}: Props) {
  const hint = state === 'idle'
    ? (handsFree ? 'Say “Saplaya”, or tap the microphone' : 'Tap the microphone to talk')
    : STATUS[state];

  if (minimized) {
    return (
      <motion.div
        role="region"
        aria-label="Saplaya voice"
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] inset-x-0 z-[60] mx-auto flex w-[min(94vw,28rem)] items-center gap-3 rounded-full border border-white/10 bg-[#04120A]/95 py-1.5 pl-1.5 pr-2 text-white shadow-[0_20px_50px_-15px_rgba(0,0,0,0.7)] backdrop-blur xl:bottom-6"
      >
        <button type="button" onClick={onExpand} aria-label="Open Saplaya voice" className="shrink-0"><VoiceOrb state={state} size={48} /></button>
        <button type="button" onClick={onExpand} className="min-w-0 flex-1 text-left">
          <span className="block text-[11px] font-bold uppercase tracking-[0.2em] text-[#7CFFB2]">{STATUS[state]}</span>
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
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      className="fixed inset-0 z-[60] flex flex-col overflow-hidden text-white"
      style={{ background: 'radial-gradient(120% 90% at 50% 35%, #0E3A1A 0%, #061A0D 45%, #020805 100%)' }}
    >
      {/* Faint grid, for the instrument-panel look */}
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'linear-gradient(#ffffff 1px, transparent 1px), linear-gradient(90deg, #ffffff 1px, transparent 1px)', backgroundSize: '44px 44px' }} />

      <header className="relative flex items-center gap-2 px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
        <span className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.32em] text-white/80">
          <span className={cn('h-2 w-2 rounded-full', state === 'idle' ? 'bg-white/40' : 'bg-[#7CFFB2] shadow-[0_0_10px_#7CFFB2]')} />
          Saplaya
          {isPro && <span className="flex items-center gap-1 rounded-full bg-sun px-2 py-0.5 text-[10px] tracking-[0.18em] text-ink"><Crown size={11} />Pro</span>}
        </span>
        <span className="flex-1" />
        <button type="button" onClick={onChat} aria-label="Switch to chat" title="Chat" className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20"><MessageSquareText size={18} /></button>
        <button type="button" onClick={onMinimize} aria-label="Minimize" title="Minimize" className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20"><Minimize2 size={18} /></button>
      </header>

      <div className="relative flex flex-1 flex-col items-center justify-center px-6">
        <VoiceOrb state={state} size={250} level={level} />
        <AnimatePresence mode="wait">
          <motion.p key={hint} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-8 text-[13px] font-bold uppercase tracking-[0.3em] text-[#7CFFB2]">
            {hint}
          </motion.p>
        </AnimatePresence>
        <div className="mt-5 w-full max-w-2xl text-center" aria-live="polite">
          {heard && <p className="text-base text-white/55">“{heard}”</p>}
          {reply && state !== 'listening' && (
            <p className="mx-auto mt-3 line-clamp-5 max-w-xl text-xl font-semibold leading-relaxed text-white sm:text-2xl">{reply}</p>
          )}
          {limitReached && (
            <button type="button" onClick={onUpgrade} className="mt-5 inline-flex items-center gap-2 rounded-full bg-sun px-5 py-2.5 text-sm font-extrabold text-ink hover:bg-sun-deep"><Crown size={16} />Get Pro for unlimited voice</button>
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
              className={cn('grid h-16 w-16 place-items-center rounded-full transition', state === 'listening' ? 'bg-sun text-ink shadow-[0_0_30px_#FFD54F88]' : 'bg-white/12 text-white ring-1 ring-white/20 hover:bg-white/20')}
            >
              {state === 'listening' ? <Square size={20} /> : <Mic size={26} />}
            </button>
          )}
          <button type="button" onClick={onEnd} aria-label="End voice" className="grid h-16 w-16 place-items-center rounded-full bg-[#C62828] text-white shadow-[0_0_30px_#C6282855] transition hover:bg-[#B71C1C]"><PhoneOff size={24} /></button>
        </div>
        <p className="text-[11px] text-white/45">
          {voiceLeft !== null ? `${voiceLeft} free voice ${voiceLeft === 1 ? 'message' : 'messages'} left today · ` : ''}Speak any language. Works while this page is open; minimize to keep browsing.
        </p>
      </footer>
    </motion.section>
  );
}
