'use client';

import { motion } from 'framer-motion';
import { ArrowLeft, AudioLines, BadgeCheck, Brain, Camera, Check, Crown, Ear, Gauge, Languages, MessageCircle, Mic, Play, Receipt, Shield, User, Vibrate, Volume2, Zap } from 'lucide-react';
import { RemoveIcon } from '@/components/ui/RemoveIcon';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { cn, formatTZS } from '@/lib/format';
import { REPLY_LANGUAGES, pickVoice, voicesFor, type AssistantSettings } from './settings';


export type SettingsSection = 'plan' | 'voice' | 'personal' | 'privacy';

export type PlanInfo = {
  plan: 'standard' | 'pro';
  pro_until: string | null;
  price_tzs: number;
  days: number;
  can_buy: boolean;
  limits: { messages: number; voice: number; images?: number } | null;
  used: { messages: number; voice: number; images?: number };
};

type MemoryItem = { key: string; value: string };
type Payment = { reference: string; amount: number; currency: string; days: number; status: string; created_at: string };

type Props = {
  settings: AssistantSettings;
  onChange: (patch: Partial<AssistantSettings>) => void;
  section: SettingsSection;
  onSection: (section: SettingsSection) => void;
  onClose: () => void;
  plan: PlanInfo | null;
  isPro: boolean;
  signedIn: boolean;
  canWake: boolean;
  /** Language Saplaya speaks in now, for the voice list. */
  language: string;
  onGetPro: () => void;
  onLogin: () => void;
  onClearChat: () => void;
  /** Calls the API as the shopper. */
  authed: (path: string, init?: RequestInit) => Promise<Response>;
};

const SECTIONS: { id: SettingsSection; label: string; icon: typeof Crown }[] = [
  { id: 'plan', label: 'Plan', icon: Crown },
  { id: 'voice', label: 'Voice', icon: AudioLines },
  { id: 'personal', label: 'Personal', icon: User },
  { id: 'privacy', label: 'Privacy', icon: Shield },
];

export const PRO_BENEFITS = [
  { icon: Zap, text: 'Unlimited chats, voice and photos' },
  { icon: Brain, text: 'The smartest Saplaya model, with live web knowledge for food and nutrition' },
  { icon: Gauge, text: 'Priority speed when Saplaya is busy' },
  { icon: Crown, text: 'Pro look, gold voice and early new features' },
];

/** The settings centre: plan and subscription, voice, personal touches and privacy. */
export function SettingsPanel(props: Props) {
  const { section, onSection, onClose, isPro } = props;
  return (
    <motion.div
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ duration: 0.18 }}
      className="absolute inset-0 z-20 flex flex-col bg-white"
      role="region"
      aria-label="Saplaya settings"
    >
      <header className={cn('flex items-center gap-2 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]', isPro ? 'bg-[#06180C] text-white' : 'border-b border-line')}>
        <button type="button" onClick={onClose} aria-label="Back to chat" className={cn('grid h-9 w-9 place-items-center rounded-full', isPro ? 'hover:bg-white/10' : 'hover:bg-milk')}><ArrowLeft size={18} aria-hidden /></button>
        <h2 className="flex-1 font-display text-[15px] font-extrabold tracking-tight">Settings</h2>
        {isPro && <span className="flex items-center gap-1 rounded-full bg-gradient-to-r from-[#FFE082] to-[#FFB300] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#2B1D00]"><Crown size={11} aria-hidden />Pro</span>}
      </header>
      <nav aria-label="Settings sections" className={cn('flex gap-1 overflow-x-auto px-3 py-2', isPro ? 'bg-[#06180C]' : 'border-b border-line')}>
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onSection(id)}
            aria-current={section === id ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-bold transition',
              section === id
                ? (isPro ? 'bg-gradient-to-r from-[#FFE082] to-[#FFB300] text-[#2B1D00]' : 'bg-leaf text-white')
                : (isPro ? 'text-white/75 hover:bg-white/10' : 'text-ink-soft hover:bg-milk'),
            )}
          >
            <Icon size={15} aria-hidden />{label}
          </button>
        ))}
      </nav>
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-xl space-y-4">
          {section === 'plan' && <PlanSection {...props} />}
          {section === 'voice' && <VoiceSection {...props} />}
          {section === 'personal' && <PersonalSection {...props} />}
          {section === 'privacy' && <PrivacySection {...props} />}
        </div>
      </div>
    </motion.div>
  );
}

function Card({ title, icon: Icon, children, className }: { title?: string; icon?: typeof Crown; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-3xl border border-line bg-white p-4', className)}>
      {title && <h3 className="mb-2 flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-[0.12em] text-ink-soft">{Icon && <Icon size={15} aria-hidden className="text-leaf" />}{title}</h3>}
      {children}
    </section>
  );
}

function Toggle({ label, hint, checked, onChange, icon: Icon, disabled }: { label: string; hint?: string; checked: boolean; onChange: (value: boolean) => void; icon?: typeof Crown; disabled?: boolean }) {
  return (
    <label className={cn('flex min-h-12 items-center gap-3 py-1.5', disabled && 'opacity-50')}>
      {Icon && <Icon size={18} aria-hidden className="shrink-0 text-ink-soft" />}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-ink">{label}</span>
        {hint && <span className="block text-xs text-ink-soft">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span aria-hidden className="relative h-7 w-12 shrink-0 rounded-full bg-line transition peer-checked:bg-leaf peer-focus-visible:ring-2 peer-focus-visible:ring-leaf peer-focus-visible:ring-offset-2 after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" />
    </label>
  );
}

function Meter({ label, used, limit, icon: Icon }: { label: string; used: number; limit: number; icon: typeof Crown }) {
  const share = limit > 0 ? Math.min(1, used / limit) : 1;
  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 font-bold text-ink"><Icon size={15} aria-hidden className="text-leaf" />{label}</span>
        <span className="tabular-nums text-ink-soft">{Math.min(used, limit)} of {limit}</span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-milk" role="meter" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} aria-label={`${label} used today`}>
        <div className={cn('h-full rounded-full transition-all', share >= 1 ? 'bg-red-500' : share > 0.7 ? 'bg-sun-deep' : 'bg-leaf')} style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}

function PlanSection({ plan, isPro, signedIn, onGetPro, onLogin, authed }: Props) {
  const [payments, setPayments] = useState<Payment[] | null>(null);
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    authed('/me/pro/payments').then((response) => (response.ok ? response.json() : null)).then((body) => {
      if (live) setPayments(Array.isArray(body?.items) ? body.items : []);
    }).catch(() => { if (live) setPayments([]); });
    return () => { live = false; };
  }, [authed, signedIn]);

  const until = plan?.pro_until ? new Date(plan.pro_until) : null;
  const daysLeft = until ? Math.max(0, Math.ceil((until.getTime() - Date.now()) / 86_400_000)) : 0;

  return (
    <>
      {isPro ? (
        <section className="relative overflow-hidden rounded-3xl bg-[#06180C] p-5 text-white shadow-[0_20px_50px_-24px_rgba(0,0,0,0.8)]">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-[#FFB300]/25 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.08]" style={{ backgroundImage: 'repeating-linear-gradient(135deg, #FFE082 0 1px, transparent 1px 14px)' }} />
          <p className="relative flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.3em] text-[#FFE082]"><BadgeCheck size={15} aria-hidden />Member</p>
          <p className="relative mt-1 font-display text-2xl font-extrabold">Saplaya Pro</p>
          {until && <p className="relative mt-1 text-sm text-white/75">Active until {until.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })} · {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left</p>}
          <div className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gradient-to-r from-[#FFE082] to-[#FFB300]" style={{ width: `${Math.min(100, (daysLeft / (plan?.days || 30)) * 100)}%` }} />
          </div>
          <ul className="relative mt-4 space-y-2 text-sm">
            {PRO_BENEFITS.map(({ icon: Icon, text }) => <li key={text} className="flex gap-2.5"><Icon size={16} aria-hidden className="mt-0.5 shrink-0 text-[#FFE082]" />{text}</li>)}
          </ul>
          {plan?.can_buy && (
            <button type="button" onClick={onGetPro} className="relative mt-4 w-full rounded-full bg-gradient-to-r from-[#FFE082] to-[#FFB300] px-4 py-2.5 text-sm font-extrabold text-[#2B1D00] transition hover:brightness-105">
              Add {plan.days} more days · {formatTZS(plan.price_tzs)}
            </button>
          )}
          <p className="relative mt-2 text-center text-[11px] text-white/55">Pro never renews by itself. Add days whenever you like.</p>
        </section>
      ) : (
        <>
          <Card title="Today" icon={Gauge}>
            {plan?.limits ? (
              <div className="space-y-3">
                <Meter label="Messages" used={plan.used.messages} limit={plan.limits.messages} icon={MessageCircle} />
                <Meter label="Voice" used={plan.used.voice} limit={plan.limits.voice} icon={Mic} />
                {typeof plan.limits.images === 'number' && <Meter label="Photos" used={plan.used.images ?? 0} limit={plan.limits.images} icon={Camera} />}
                <p className="text-xs text-ink-soft">Free limits start again at midnight.</p>
              </div>
            ) : <p className="text-sm text-ink-soft">Loading your plan…</p>}
          </Card>
          <section className="relative overflow-hidden rounded-3xl border border-[#FFB300]/50 bg-gradient-to-b from-[#FFF8E1] to-white p-5">
            <p className="flex items-center gap-2 font-display text-xl font-extrabold text-ink"><Crown size={20} aria-hidden className="text-[#E09B00]" />Saplaya Pro</p>
            <ul className="mt-3 space-y-2 text-sm text-ink">
              {PRO_BENEFITS.map(({ icon: Icon, text }) => <li key={text} className="flex gap-2.5"><Icon size={16} aria-hidden className="mt-0.5 shrink-0 text-leaf" />{text}</li>)}
            </ul>
            {plan && <p className="mt-3 text-sm text-ink-soft"><strong className="text-lg text-ink">{formatTZS(plan.price_tzs)}</strong> for {plan.days} days. Never renews by itself.</p>}
            {signedIn
              ? <button type="button" onClick={onGetPro} className="mt-3 w-full rounded-full bg-leaf px-4 py-2.5 text-sm font-extrabold text-white hover:bg-leaf-deep">Get Pro</button>
              : <button type="button" onClick={onLogin} className="mt-3 w-full rounded-full bg-leaf px-4 py-2.5 text-sm font-extrabold text-white hover:bg-leaf-deep">Log in to get Pro</button>}
          </section>
        </>
      )}
      {signedIn && (
        <Card title="Payments" icon={Receipt}>
          {payments === null ? <p className="text-sm text-ink-soft">Loading…</p> : payments.length === 0 ? <p className="text-sm text-ink-soft">No payments yet.</p> : (
            <ul className="divide-y divide-line">
              {payments.map((payment) => (
                <li key={payment.reference + payment.created_at} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold text-ink">Pro · {payment.days} days</span>
                    <span className="block text-xs text-ink-soft">{new Date(payment.created_at).toLocaleDateString()} · Ref {payment.reference}</span>
                  </span>
                  <span className="text-right">
                    <span className="block font-bold tabular-nums">{formatTZS(payment.amount)}</span>
                    <span className={cn('block text-[11px] font-bold uppercase', payment.status === 'paid' ? 'text-leaf' : payment.status === 'failed' ? 'text-red-700' : 'text-ink-mute')}>{payment.status}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}

function VoiceSection({ settings, onChange, canWake, language }: Props) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
    // Voices for the language Saplaya speaks now, else for this device's language.
    const load = () => { const list = voicesFor(language); setVoices(list.length ? list : voicesFor(navigator.language || 'en')); };
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', load);
  }, [language]);
  const current = useMemo(() => pickVoice(language, settings.voiceURI), [language, settings.voiceURI, voices]); // eslint-disable-line react-hooks/exhaustive-deps

  const preview = useCallback(() => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const sample = language.startsWith('sw') ? 'Habari! Mimi ni Saplaya. Nikusaidie nini leo?' : 'Hello, I am Saplaya. What can I get you today?';
    const utterance = new SpeechSynthesisUtterance(sample);
    if (current) { utterance.voice = current; utterance.lang = current.lang; }
    utterance.rate = settings.rate;
    utterance.pitch = settings.pitch;
    window.speechSynthesis.speak(utterance);
  }, [current, language, settings.pitch, settings.rate]);

  return (
    <>
      <Card title="Voice" icon={Volume2}>
        {voices.length ? (
          <label className="block">
            <span className="text-sm font-bold text-ink">Saplaya’s voice</span>
            <span className="mt-1 flex gap-2">
              <select
                value={settings.voiceURI && voices.some((voice) => voice.voiceURI === settings.voiceURI) ? settings.voiceURI : ''}
                onChange={(event) => onChange({ voiceURI: event.target.value })}
                className="h-11 min-w-0 flex-1 rounded-2xl border border-line bg-white px-3 text-sm"
              >
                <option value="">Best available{current ? ` (${shortName(current)})` : ''}</option>
                {voices.map((voice) => <option key={voice.voiceURI} value={voice.voiceURI}>{shortName(voice)} · {voice.lang}</option>)}
              </select>
              <button type="button" onClick={preview} aria-label="Play a sample" className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-leaf text-white hover:bg-leaf-deep"><Play size={17} aria-hidden /></button>
            </span>
            <span className="mt-1 block text-xs text-ink-soft">Voices come from this device. Natural and online voices sound most human.</span>
          </label>
        ) : <p className="text-sm text-ink-soft">This browser has no voices to choose from. Saplaya still shows every reply.</p>}
        <Slider label="Speed" value={settings.rate} min={0.8} max={1.6} step={0.05} onChange={(rate) => onChange({ rate })} format={(value) => `${value.toFixed(2)}×`} />
        <Slider label="Pitch" value={settings.pitch} min={0.7} max={1.3} step={0.05} onChange={(pitch) => onChange({ pitch })} format={(value) => (value < 0.95 ? 'Deeper' : value > 1.05 ? 'Higher' : 'Natural')} />
      </Card>
      <Card title="Conversation" icon={Ear}>
        <Toggle icon={Volume2} label="Read replies aloud" checked={settings.speak} onChange={(speak) => onChange({ speak })} />
        <Toggle icon={Ear} label="“Hey Saplaya”" hint="Say “Saplaya” any time the site is open" checked={settings.handsFree && canWake} disabled={!canWake} onChange={(handsFree) => onChange({ handsFree })} />
        <Toggle icon={AudioLines} label="Keep the conversation going" hint="In voice mode, listen again after each answer" checked={settings.conversation} onChange={(conversation) => onChange({ conversation })} />
        <Toggle icon={Mic} label="Listening sound" checked={settings.chime} onChange={(chime) => onChange({ chime })} />
        <Toggle icon={Vibrate} label="Vibration" hint="On phones that support it" checked={settings.haptics} onChange={(haptics) => onChange({ haptics })} />
        <Toggle icon={Zap} label="Keep the screen on in voice mode" checked={settings.keepAwake} onChange={(keepAwake) => onChange({ keepAwake })} />
      </Card>
    </>
  );
}

function shortName(voice: SpeechSynthesisVoice) {
  return voice.name.replace(/^Microsoft\s+|^Google\s+/i, '').replace(/\s*-\s*.*$/, '').replace(/\s*\(.*\)\s*$/, '').trim() || voice.name;
}

function Slider({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; format: (value: number) => string }) {
  return (
    <label className="mt-3 block">
      <span className="flex items-center justify-between text-sm"><span className="font-bold text-ink">{label}</span><span className="tabular-nums text-ink-soft">{format(value)}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className="mt-1 w-full accent-[#2E7D32]" />
    </label>
  );
}

function PersonalSection({ settings, onChange, signedIn }: Props) {
  return (
    <>
      <Card title="About you" icon={User}>
        <label className="block">
          <span className="text-sm font-bold text-ink">What should Saplaya call you?</span>
          <input value={settings.nickname} maxLength={40} onChange={(event) => onChange({ nickname: event.target.value })} placeholder="Your name or nickname" className="mt-1 h-11 w-full rounded-2xl border border-line px-3 text-[16px] outline-none focus:border-leaf" />
        </label>
        <label className="mt-3 block">
          <span className="text-sm font-bold text-ink">What should Saplaya know about you?</span>
          <textarea value={settings.about} maxLength={400} rows={4} onChange={(event) => onChange({ about: event.target.value })} placeholder="For example: family of 5, we don’t eat pork, I cook on gas, I shop for my restaurant on Mondays." className="mt-1 w-full rounded-2xl border border-line px-3 py-2 text-[15px] outline-none focus:border-leaf" />
          <span className="block text-right text-[11px] text-ink-mute">{settings.about.length}/400 · Never add passwords, PINs or card numbers.</span>
        </label>
      </Card>
      <Card title="Answers" icon={MessageCircle}>
        <p className="text-sm font-bold text-ink">Length</p>
        <div className="mt-1.5 grid grid-cols-3 gap-1.5 rounded-2xl bg-milk p-1">
          {(['short', 'balanced', 'detailed'] as const).map((style) => (
            <button key={style} type="button" aria-pressed={settings.style === style} onClick={() => onChange({ style })} className={cn('min-h-10 rounded-xl text-sm font-bold capitalize transition', settings.style === style ? 'bg-white text-leaf-deep shadow-sm' : 'text-ink-soft hover:text-ink')}>{style}</button>
          ))}
        </div>
        <label className="mt-3 block">
          <span className="flex items-center gap-2 text-sm font-bold text-ink"><Languages size={15} aria-hidden className="text-leaf" />Reply language</span>
          <select value={settings.replyLanguage} onChange={(event) => onChange({ replyLanguage: event.target.value })} className="mt-1 h-11 w-full rounded-2xl border border-line bg-white px-3 text-sm">
            {REPLY_LANGUAGES.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
          </select>
        </label>
      </Card>
      <Card title="Memory" icon={Brain}>
        <Toggle icon={Brain} label="Remember my preferences" hint={signedIn ? 'Saplaya saves things you ask it to remember, like your usual order' : 'Log in to use memory'} checked={settings.memory && signedIn} disabled={!signedIn} onChange={(memory) => onChange({ memory })} />
      </Card>
    </>
  );
}

/** A bin button that asks for a second tap before deleting. */
function BinButton({ label, onConfirm }: { label: string; onConfirm: () => Promise<void> | void }) {
  const [armed, setArmed] = useState(false);
  const [state, setState] = useState<'idle' | 'working' | 'done'>('idle');
  useEffect(() => {
    if (!armed) return undefined;
    const timer = window.setTimeout(() => setArmed(false), 3500);
    return () => window.clearTimeout(timer);
  }, [armed]);
  if (state === 'done') return <span className="grid h-10 w-10 place-items-center rounded-full bg-leaf-soft text-leaf" aria-label="Deleted"><Check size={17} aria-hidden /></span>;
  return (
    <button
      type="button"
      aria-label={armed ? `Tap again to delete: ${label}` : `Delete: ${label}`}
      title={armed ? 'Tap again to delete' : 'Delete'}
      disabled={state === 'working'}
      onClick={async () => {
        if (!armed) { setArmed(true); return; }
        setState('working');
        try { await onConfirm(); setState('done'); } catch { setState('idle'); setArmed(false); }
      }}
      className={cn('inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full transition', armed ? 'bg-red-600 px-3 text-xs font-extrabold text-white' : 'w-10 justify-center text-ink-soft hover:bg-red-50 hover:text-red-700')}
    >
      <RemoveIcon size={17} aria-hidden />{armed && 'Delete'}
    </button>
  );
}

function PrivacySection({ signedIn, authed, onClearChat }: Props) {
  const [items, setItems] = useState<MemoryItem[] | null>(null);
  const load = useCallback(() => {
    if (!signedIn) { setItems([]); return; }
    authed('/me/assistant/memory').then((response) => (response.ok ? response.json() : null)).then((body) => setItems(Array.isArray(body?.items) ? body.items : [])).catch(() => setItems([]));
  }, [authed, signedIn]);
  useEffect(load, [load]);
  const remove = async (path: string) => {
    const response = await authed(path, { method: 'DELETE' });
    if (!response.ok) throw new Error('failed');
  };

  return (
    <>
      <Card title="Chats" icon={MessageCircle}>
        <Row label="This conversation" hint="Clears it from this screen"><BinButton label="this conversation" onConfirm={onClearChat} /></Row>
        <Row label="Chat history" hint="Conversations kept for 30 days"><BinButton label="chat history" onConfirm={async () => { await remove('/me/assistant/sessions'); onClearChat(); }} /></Row>
      </Card>
      <Card title="Saved preferences" icon={Brain}>
        {items === null ? <p className="text-sm text-ink-soft">Loading…</p> : items.length === 0 ? <p className="text-sm text-ink-soft">Nothing saved.</p> : (
          <ul className="divide-y divide-line">
            {items.map((item) => (
              <li key={item.key}><Row label={item.key.replace(/_/g, ' ')} hint={item.value}><BinButton label={item.key} onConfirm={() => remove(`/me/assistant/memory/${encodeURIComponent(item.key)}`)} /></Row></li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Everything" icon={Shield}>
        <Row label="All Saplaya data" hint="Chats and saved preferences"><BinButton label="all Saplaya data" onConfirm={async () => { await remove('/me/assistant/memory'); onClearChat(); setItems([]); }} /></Row>
        <p className="mt-2 text-xs text-ink-soft">Photos you send are used for that answer only and are not kept. Saplaya never asks for PINs, passwords or card numbers.</p>
      </Card>
    </>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-3 py-1.5">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold capitalize text-ink">{label}</span>
        {hint && <span className="block truncate text-xs text-ink-soft">{hint}</span>}
      </span>
      {children}
    </div>
  );
}
