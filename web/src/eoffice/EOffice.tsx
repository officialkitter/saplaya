'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { BookOpen, ClipboardList, Eye, EyeOff, Inbox, LogOut, PackageCheck, ShoppingBasket, Wifi, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { LogoMark } from '@/components/ui/Logo';
import { cn } from '@/lib/format';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { ApiError, cachedGet, useOnline, useOutbox, type Me, type Perm } from './api';
import { Dispatch } from './Dispatch';
import s from './eoffice.module.css';
import { Intake } from './Intake';
import { Ledger } from './Ledger';
import { Market } from './Market';
import { Quotes } from './Quotes';
import { Btn, Field, inputClass, Notice, ease } from './ui';

type Tab = 'intake' | 'quotes' | 'market' | 'dispatch' | 'ledger';
const TABS: { id: Tab; label: string; icon: typeof Inbox; perms: Perm[] }[] = [
  { id: 'intake', label: 'Intake', icon: Inbox, perms: ['eoffice.intake'] },
  { id: 'quotes', label: 'Quotes', icon: ClipboardList, perms: ['eoffice.intake', 'eoffice.dispatch', 'eoffice.procure', 'eoffice.ledger'] },
  { id: 'market', label: 'Market', icon: ShoppingBasket, perms: ['eoffice.procure'] },
  { id: 'dispatch', label: 'Dispatch', icon: PackageCheck, perms: ['eoffice.dispatch', 'eoffice.procure'] },
  { id: 'ledger', label: 'Ledger', icon: BookOpen, perms: ['eoffice.ledger', 'eoffice.manage'] },
];
const HUB_KEY = 'saplaya.eoffice.hub';

export function EOffice() {
  const [session, setSession] = useState<'checking' | 'out' | 'in'>('checking');
  const [me, setMe] = useState<Me | null>(null);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/e-office-sw.js', { scope: '/e-office' }).catch(() => {});
    if (!isSupabaseConfigured) { setSession('out'); return; }
    const auth = getSupabase().auth;
    auth.getSession().then(({ data }) => setSession(data.session ? 'in' : 'out'));
    const { data } = auth.onAuthStateChange((_event, current) => setSession(current ? 'in' : 'out'));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session !== 'in') { setMe(null); return; }
    setError('');
    cachedGet<Me>('/eoffice/me')
      .then((result) => { setMe(result.data); setStale(result.stale); })
      .catch((caught) => setError(caught instanceof ApiError && caught.status === 403 ? caught.message : (caught as Error).message));
  }, [session, reload]);

  return (
    <div className={s.root}>
      <>
        {session === 'checking' && <motion.div key="wait" exit={{ opacity: 0 }} className="grid min-h-[100dvh] place-items-center"><LogoMark size={56} dressed={false} /></motion.div>}
        {session === 'out' && <SignIn key="out" />}
        {session === 'in' && !me && (
          <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mx-auto grid min-h-[100dvh] max-w-md place-items-center px-5 text-center">
            {error ? (
              <div className="space-y-4">
                <Notice tone="red">{error}</Notice>
                <Btn tone="ghost" onClick={() => getSupabase().auth.signOut()}><LogOut size={18} /> Sign out</Btn>
              </div>
            ) : <p className={cn(s.serif, 'text-[26px] font-bold')}>Opening the office…</p>}
          </motion.div>
        )}
        {session === 'in' && me && <Office key="office" me={me} stale={stale} onReload={() => setReload((value) => value + 1)} />}
      </>
    </div>
  );
}

function SignIn() {
  const reduce = useReducedMotion();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { error: signInError } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) throw signInError;
    } catch {
      setError('That email and password did not match a Saplaya employee account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div key="signin" exit={{ opacity: 0 }} className="relative grid min-h-[100dvh] place-items-center overflow-hidden px-5">
      {/* The cover opens like an account book. */}
      {!reduce && (
        <>
          <motion.div className="pointer-events-none fixed inset-y-0 left-0 z-30 w-1/2 bg-[#1B5E20]" initial={{ x: 0 }} animate={{ x: '-101%' }} transition={{ duration: 1.1, ease, delay: 0.5 }}>
            <div className="absolute inset-y-0 right-3 w-px bg-[#FFD54F]/60" />
          </motion.div>
          <motion.div className="pointer-events-none fixed inset-y-0 right-0 z-30 w-1/2 bg-[#1B5E20]" initial={{ x: 0 }} animate={{ x: '101%' }} transition={{ duration: 1.1, ease, delay: 0.5 }}>
            <div className="absolute inset-y-0 left-3 w-px bg-[#FFD54F]/60" />
          </motion.div>
          <motion.div className="pointer-events-none fixed left-1/2 top-1/2 z-40 -translate-x-1/2 -translate-y-1/2" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: [0.6, 1.08, 1], opacity: [0, 1, 0] }} transition={{ duration: 1.2, times: [0, 0.4, 1] }}>
            <LogoMark size={88} dressed={false} />
          </motion.div>
        </>
      )}
      <motion.form
        onSubmit={submit}
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease, delay: reduce ? 0 : 1.05 }}
        className={cn(s.card, 'w-full max-w-sm p-6')}
      >
        <div className="flex items-center gap-3">
          <LogoMark size={48} />
          <div>
            <p className={cn(s.serif, 'text-[30px] font-bold leading-none')}>e-Office</p>
            <p className="text-[13px] font-bold uppercase tracking-[0.2em] text-[#1B5E20]">Saplaya</p>
          </div>
        </div>
        <motion.div className={cn(s.goldRule, 'my-5')} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.8, ease, delay: reduce ? 0 : 1.4 }} />
        <p className="mb-4 text-[15px] text-[#3D4A42]">For Saplaya employees. Sign in with your work email.</p>
        <div className="space-y-3">
          <Field label="Work email"><input type="email" autoComplete="username" required className={inputClass()} value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
          <Field label="Password">
            <div className="relative">
              <input type={show ? 'text' : 'password'} autoComplete="current-password" required className={cn(inputClass(), 'pr-14')} value={password} onChange={(event) => setPassword(event.target.value)} />
              <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-1 top-1 grid h-[46px] w-12 place-items-center text-[#3D4A42]">{show ? <EyeOff size={19} /> : <Eye size={19} />}</button>
            </div>
          </Field>
          {error && <Notice tone="red">{error}</Notice>}
          <Btn type="submit" className="w-full" busy={busy}>Open the office</Btn>
        </div>
        <p className="mt-4 text-center text-[14px] text-[#3D4A42]">Forgot your password? <a className="font-bold text-[#1B5E20] underline" href="/staff/login">Reset it here</a></p>
      </motion.form>
    </motion.div>
  );
}

function Office({ me, stale, onReload }: { me: Me; stale: boolean; onReload: () => void }) {
  const online = useOnline();
  const outbox = useOutbox();
  const tabs = useMemo(() => TABS.filter((tab) => tab.perms.some((perm) => me.perms.includes(perm))), [me.perms]);
  const [tab, setTab] = useState<Tab>(tabs[0]?.id ?? 'quotes');
  const [direction, setDirection] = useState(1);
  const [dispatchBatch, setDispatchBatch] = useState<string | null>(null);
  const [hubId, setHubId] = useState<string | null>(null);
  useEffect(() => {
    let saved: string | null = null;
    try { saved = window.localStorage.getItem(HUB_KEY); } catch { /* private mode */ }
    setHubId(me.hubs.find((hub) => hub.id === saved)?.id ?? me.hubs[0]?.id ?? null);
  }, [me.hubs]);
  const hub = me.hubs.find((candidate) => candidate.id === hubId) ?? null;

  const go = useCallback((next: Tab) => {
    setDirection(tabs.findIndex((item) => item.id === next) >= tabs.findIndex((item) => item.id === tab) ? 1 : -1);
    setTab(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [tab, tabs]);

  const chooseHub = (id: string) => {
    setHubId(id);
    try { window.localStorage.setItem(HUB_KEY, id); } catch { /* private mode */ }
  };

  return (
    <motion.div key="office" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="pb-28">
      <header className={cn(s.noPrint, 'sticky top-0 z-30 border-b border-[#13201A]/10 bg-[#FAF8F1]/92 backdrop-blur')}>
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-2.5">
          <LogoMark size={38} />
          <div className="min-w-0 flex-1">
            <p className={cn(s.serif, 'text-[22px] font-bold leading-none')}>e-Office</p>
            <p className="truncate text-[12px] font-semibold text-[#3D4A42]">{me.name} · {me.role}</p>
          </div>
          {me.hubs.length > 1 ? (
            <select aria-label="Hub" value={hubId ?? ''} onChange={(event) => chooseHub(event.target.value)} className="min-h-[44px] rounded-full border-[1.5px] border-[#13201A]/15 bg-white px-3 text-[14px] font-extrabold">
              {me.hubs.map((item) => <option key={item.id} value={item.id}>{item.code}</option>)}
            </select>
          ) : hub && <span className="rounded-full bg-[#13201A] px-3 py-1.5 text-[13px] font-extrabold tracking-wider text-[#FFD54F]">{hub.code}</span>}
          <span title={online ? 'Online' : 'Offline'} className={cn('relative grid h-11 w-11 place-items-center rounded-full border', online ? 'border-[#2E7D32]/30 text-[#2E7D32]' : 'border-[#FFB300] bg-[#FFF6D6] text-[#8D6E00]')}>
            {online ? <Wifi size={18} /> : <WifiOff size={18} />}
            {outbox.pending > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[#FFB300] px-1 text-[11px] font-extrabold text-[#13201A]">{outbox.pending}</span>}
          </span>
          <button type="button" aria-label="Sign out" onClick={() => getSupabase().auth.signOut()} className="grid h-11 w-11 place-items-center rounded-full border border-[#13201A]/15 bg-white"><LogOut size={18} /></button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pt-5">
        {stale && <div className="mb-3"><Notice tone="sun">Offline: using the office details saved on this phone. <button type="button" className="underline" onClick={onReload}>Retry</button></Notice></div>}
        {outbox.failed.length > 0 && (
          <div className="mb-3"><Notice tone="red">
            <p className="font-extrabold">Some offline changes were refused:</p>
            <ul className="list-disc pl-5 font-medium">{outbox.failed.map((text) => <li key={text}>{text}</li>)}</ul>
            <button type="button" className="mt-1 underline" onClick={outbox.dismiss}>Dismiss</button>
          </Notice></div>
        )}
        {!hub ? (
          <Notice tone="sun">No hub is in your area yet. Ask a manager to add your region in Team, or to open a hub for it.</Notice>
        ) : (
          // Each tab slides in from the side it lives on. (No exit animation: a screen being left never blocks the next.)
          <motion.div
              key={`${tab}-${hub.id}`}
              initial={{ opacity: 0, x: 28 * direction, filter: 'blur(4px)' }}
              animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.35, ease }}
            >
              {tab === 'intake' && <Intake me={me} hub={hub} />}
              {tab === 'quotes' && <Quotes me={me} hub={hub} />}
              {tab === 'market' && <Market me={me} hub={hub} onOpenDispatch={(id) => { setDispatchBatch(id); go('dispatch'); }} />}
              {tab === 'dispatch' && <Dispatch me={me} hub={hub} batchId={dispatchBatch} />}
              {tab === 'ledger' && <Ledger me={me} hub={hub} onHubChanged={onReload} />}
            </motion.div>
        )}
      </main>

      <nav aria-label="e-Office" className={cn(s.navGlass, s.noPrint, 'fixed inset-x-0 bottom-0 z-40')}>
        <ul className="mx-auto flex max-w-3xl">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <li key={item.id} className="flex-1">
                <button type="button" onClick={() => go(item.id)} aria-current={active ? 'page' : undefined} className="relative flex min-h-[72px] w-full flex-col items-center justify-center gap-1">
                  {active && <motion.span layoutId="eoffice-tab" className="absolute inset-x-3 top-0 h-[3px] rounded-b-full bg-[#FFD54F]" transition={{ type: 'spring', damping: 26, stiffness: 320 }} />}
                  <motion.span animate={{ y: active ? -2 : 0, scale: active ? 1.12 : 1 }} className={active ? 'text-[#1B5E20]' : 'text-[#3D4A42]'}><Icon size={24} strokeWidth={active ? 2.4 : 2} /></motion.span>
                  <span className={cn('text-[12px] font-extrabold', active ? 'text-[#1B5E20]' : 'text-[#3D4A42]')}>{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </motion.div>
  );
}
