'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { BookOpen, Building2, CalendarRange, ChevronsUpDown, ClipboardList, Eye, EyeOff, Inbox, LayoutDashboard, LogOut, MoreHorizontal, PackageCheck, Settings as SettingsIcon, ShoppingBasket, Store } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { LogoMark } from '@/components/ui/Logo';
import { cn } from '@/lib/format';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { api, ApiError, cachedGet, devicePosition, nearestMall, useOnline, useOutbox, type Me, type Perm } from './api';
import { Dispatch } from './Dispatch';
import s from './eoffice.module.css';
import { Intake } from './Intake';
import { Ledger } from './Ledger';
import { Market } from './Market';
import { Overview } from './Overview';
import { Pos } from './Pos';
import { Week } from './Week';
import { Settings } from './Settings';
import { Quotes } from './Quotes';
import { Btn, Field, inputClass, Notice, Sheet, ease } from './ui';

type Tab = 'overview' | 'week' | 'store' | 'intake' | 'quotes' | 'market' | 'dispatch' | 'ledger' | 'settings';
const TABS: { id: Tab; label: string; icon: typeof Inbox; perms: Perm[] }[] = [
  { id: 'overview', label: 'Today', icon: LayoutDashboard, perms: [] },
  { id: 'week', label: 'Week', icon: CalendarRange, perms: [] },
  { id: 'store', label: 'Store', icon: Store, perms: ['eoffice.intake'] },
  { id: 'intake', label: 'Intake', icon: Inbox, perms: ['eoffice.intake'] },
  { id: 'quotes', label: 'Quotes', icon: ClipboardList, perms: ['eoffice.intake', 'eoffice.dispatch', 'eoffice.procure', 'eoffice.ledger'] },
  { id: 'market', label: 'Market', icon: ShoppingBasket, perms: ['eoffice.procure'] },
  { id: 'dispatch', label: 'Dispatch', icon: PackageCheck, perms: ['eoffice.dispatch', 'eoffice.procure'] },
  { id: 'ledger', label: 'Ledger', icon: BookOpen, perms: ['eoffice.ledger'] },
  { id: 'settings', label: 'Settings', icon: SettingsIcon, perms: [] },
];
const MALL_KEY = 'saplaya.eoffice.mall';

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

function useIdleSignOut(minutes: number) {
  const [warning, setWarning] = useState(false);
  useEffect(() => {
    let last = Date.now();
    const bump = () => { last = Date.now(); setWarning(false); };
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((event) => window.addEventListener(event, bump, { passive: true }));
    const timer = window.setInterval(() => {
      const idle = (Date.now() - last) / 60_000;
      if (idle >= minutes) void getSupabase().auth.signOut();
      else setWarning(idle >= minutes - 1);
    }, 15_000);
    return () => { events.forEach((event) => window.removeEventListener(event, bump)); window.clearInterval(timer); };
  }, [minutes]);
  return warning;
}

function OnlineBadge({ online, pending }: { online: boolean; pending: number }) {
  return (
    <span role="status" className={cn('inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[13px] font-extrabold', online ? 'bg-[#E8F5E9] text-[#1B5E20]' : 'bg-[#FFF6D6] text-[#8D6E00]')}>
      <span className={cn('h-2 w-2 rounded-full', online ? 'bg-[#2E7D32]' : 'bg-[#FFB300]')} aria-hidden />
      {online ? 'Online' : 'Offline'}{pending > 0 ? ` · ${pending} waiting` : ''}
    </span>
  );
}

function Office({ me, stale, onReload }: { me: Me; stale: boolean; onReload: () => void }) {
  const online = useOnline();
  const outbox = useOutbox();
  const malls = useMemo(() => me.malls ?? me.hubs, [me.malls, me.hubs]);
  const tabs = useMemo(() => TABS.filter((tab) => !tab.perms.length || tab.perms.some((perm) => me.perms.includes(perm))), [me.perms]);
  const [tab, setTab] = useState<Tab>('overview');
  const [direction, setDirection] = useState(1);
  const [dispatchBatch, setDispatchBatch] = useState<string | null>(null);
  const [mallId, setMallId] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [more, setMore] = useState(false);
  const [toast, setToast] = useState('');
  const idleWarning = useIdleSignOut(me.idle_minutes ?? 30);

  // Primary mall: this device's last choice, else the saved/assigned one from the office.
  useEffect(() => {
    let saved: string | null = null;
    try { saved = window.localStorage.getItem(MALL_KEY); } catch { /* private mode */ }
    setMallId(malls.find((mall) => mall.id === saved)?.id ?? malls.find((mall) => mall.id === me.primary_mall_id)?.id ?? malls[0]?.id ?? null);
  }, [malls, me.primary_mall_id]);

  const chooseMall = useCallback((id: string, save: boolean) => {
    setMallId(id);
    try { window.localStorage.setItem(MALL_KEY, id); } catch { /* private mode */ }
    if (save) api('/eoffice/settings', { method: 'PUT', body: { primary_mall_id: id } }).catch(() => {});
  }, []);

  // First visit without a chosen mall: if location is already allowed, start at the nearest mall.
  useEffect(() => {
    if (me.primary_source === 'saved' || malls.length < 2) return;
    let chosen: string | null = null;
    try { chosen = window.localStorage.getItem(MALL_KEY); } catch { /* private mode */ }
    if (chosen) return;
    let live = true;
    navigator.permissions?.query({ name: 'geolocation' as PermissionName }).then(async (status) => {
      if (status.state !== 'granted') return;
      const point = await devicePosition(8000);
      const best = point && nearestMall(malls, point);
      if (live && best) {
        chooseMall(best.mall.id, true);
        setToast(`Opened ${best.mall.name}, the mall nearest to you.`);
      }
    }).catch(() => {});
    return () => { live = false; };
  }, [malls, me.primary_source, chooseMall]);

  // App shortcuts open a tab directly: /e-office?tab=quotes
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('tab');
    if (wanted && tabs.some((item) => item.id === wanted)) setTab(wanted as Tab);
  }, [tabs]);

  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 4500); return () => clearTimeout(timer); }, [toast]);

  const mall = malls.find((candidate) => candidate.id === mallId) ?? null;
  const order = tabs.map((item) => item.id);
  const go = useCallback((next: Tab) => {
    setDirection(order.indexOf(next) >= order.indexOf(tab) ? 1 : -1);
    setTab(next);
    setMore(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [order, tab]);

  const navTabs = tabs.filter((item) => item.id !== 'settings');
  const bottom = navTabs.length > 5 ? navTabs.slice(0, 4) : navTabs;
  const overflow = navTabs.length > 5 ? navTabs.slice(4) : [];

  const navButton = (item: typeof TABS[number], variant: 'side' | 'sheet') => {
    const Icon = item.icon;
    const active = tab === item.id;
    return (
      <button key={item.id} type="button" onClick={() => go(item.id)} aria-current={active ? 'page' : undefined}
        className={cn('relative flex min-h-[48px] w-full items-center gap-3 rounded-[12px] px-3 text-left text-[15px] font-bold transition', active ? 'bg-[#13201A] text-[#FFD54F]' : 'text-[#13201A] hover:bg-[#13201A]/[0.06]', variant === 'sheet' && 'min-h-[56px]')}>
        <Icon size={20} /> {item.label}
      </button>
    );
  };

  return (
    <motion.div key="office" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="lg:flex">
      {/* Desktop sidebar */}
      <aside className={cn(s.noPrint, 'sticky top-0 hidden h-[100dvh] w-[272px] shrink-0 flex-col border-r border-[#13201A]/10 bg-[#F4F1E6] px-4 py-5 lg:flex')}>
        <div className="flex items-center gap-3 px-1">
          <LogoMark size={40} />
          <div><p className={cn(s.serif, 'text-[24px] font-bold leading-none')}>e-Office</p><p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#1B5E20]">Saplaya</p></div>
        </div>
        <button type="button" onClick={() => setPicker(true)} className="mt-5 flex items-center gap-2 rounded-[14px] border border-[#13201A]/12 bg-white px-3 py-2.5 text-left">
          <Building2 size={18} className="shrink-0 text-[#1B5E20]" />
          <span className="min-w-0 flex-1"><span className="block truncate font-extrabold">{mall?.name ?? 'Choose a mall'}</span><span className="block truncate text-[12px] text-[#3D4A42]">{mall ? [mall.district_name, mall.region_name].filter(Boolean).join(', ') : ''}</span></span>
          {malls.length > 1 && <ChevronsUpDown size={16} className="text-[#3D4A42]" />}
        </button>
        <nav aria-label="Sections" className="mt-5 space-y-1">{navTabs.map((item) => navButton(item, 'side'))}</nav>
        <div className="mt-auto space-y-3">
          <OnlineBadge online={online} pending={outbox.pending} />
          <button type="button" onClick={() => go('settings')} className={cn('flex w-full items-center gap-3 rounded-[14px] px-2 py-2 text-left transition', tab === 'settings' ? 'bg-[#13201A] text-[#FFD54F]' : 'hover:bg-[#13201A]/[0.06]')}>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#2E7D32] font-bold text-white">{me.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span>
            <span className="min-w-0 flex-1"><span className="block truncate font-bold">{me.name}</span><span className="block truncate text-[12px] opacity-75">{me.role}</span></span>
            <SettingsIcon size={18} />
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1 pb-28 lg:pb-12">
        {/* Phone and tablet header */}
        <header className={cn(s.noPrint, 'sticky top-0 z-30 border-b border-[#13201A]/10 bg-[#FAF8F1]/92 backdrop-blur lg:hidden')}>
          <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-2.5">
            <LogoMark size={36} />
            <button type="button" onClick={() => setPicker(true)} className="min-w-0 flex-1 text-left">
              <span className={cn(s.serif, 'block text-[20px] font-bold leading-none')}>e-Office</span>
              <span className="flex items-center gap-1 truncate text-[12px] font-bold text-[#1B5E20]">{mall?.name ?? 'Choose a mall'}{malls.length > 1 && <ChevronsUpDown size={12} />}</span>
            </button>
            <OnlineBadge online={online} pending={outbox.pending} />
            <button type="button" aria-label="Settings" onClick={() => go('settings')} className="grid h-11 w-11 place-items-center rounded-full border border-[#13201A]/15 bg-white"><SettingsIcon size={18} /></button>
          </div>
        </header>

        <main className="mx-auto max-w-3xl px-4 pt-5 lg:max-w-6xl lg:px-10 lg:pt-8">
          {stale && <div className="mb-3"><Notice tone="sun">Offline: using the office details saved on this device. <button type="button" className="underline" onClick={onReload}>Retry</button></Notice></div>}
          {idleWarning && <div className="mb-3"><Notice tone="sun">You will be signed out in about a minute because there has been no activity. Tap anywhere to stay signed in.</Notice></div>}
          {outbox.failed.length > 0 && (
            <div className="mb-3"><Notice tone="red">
              <p className="font-extrabold">Some offline changes were refused:</p>
              <ul className="list-disc pl-5 font-medium">{outbox.failed.map((text) => <li key={text}>{text}</li>)}</ul>
              <button type="button" className="mt-1 underline" onClick={outbox.dismiss}>Dismiss</button>
            </Notice></div>
          )}
          {tab === 'settings' ? (
            <motion.div key="settings" initial={{ opacity: 0, x: 28 * direction }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, ease }}>
              <Settings me={me} mall={mall} onMall={chooseMall} onReload={onReload} />
            </motion.div>
          ) : !mall ? (
            <Notice tone="sun">No mall covers your work area yet. An administrator can add your region under Team in the admin panel, or a manager can open a mall for it in Settings.</Notice>
          ) : (
            // Each tab slides in from the side it lives on. (No exit animation: a screen being left never blocks the next.)
            <motion.div
              key={`${tab}-${mall.id}`}
              initial={{ opacity: 0, x: 28 * direction, filter: 'blur(4px)' }}
              animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.35, ease }}
            >
              {tab === 'overview' && <Overview me={me} hub={mall} go={go} />}
              {tab === 'week' && <Week me={me} hub={mall} />}
              {tab === 'store' && <Pos me={me} hub={mall} />}
              {tab === 'intake' && <Intake me={me} hub={mall} />}
              {tab === 'quotes' && <Quotes me={me} hub={mall} />}
              {tab === 'market' && <Market me={me} hub={mall} onOpenDispatch={(id) => { setDispatchBatch(id); go('dispatch'); }} />}
              {tab === 'dispatch' && <Dispatch me={me} hub={mall} batchId={dispatchBatch} />}
              {tab === 'ledger' && <Ledger me={me} hub={mall} />}
            </motion.div>
          )}
        </main>
      </div>

      {/* Phone bottom bar */}
      <nav aria-label="e-Office" className={cn(s.navGlass, s.noPrint, 'fixed inset-x-0 bottom-0 z-40 lg:hidden')}>
        <ul className="mx-auto flex max-w-3xl">
          {[...bottom, ...(overflow.length ? [{ id: 'more' as const, label: 'More', icon: MoreHorizontal, perms: [] }] : [])].map((item) => {
            const Icon = item.icon;
            const active = item.id === 'more' ? overflow.some((entry) => entry.id === tab) : tab === item.id;
            return (
              <li key={item.id} className="flex-1">
                <button type="button" onClick={() => (item.id === 'more' ? setMore(true) : go(item.id))} aria-current={active ? 'page' : undefined} className="relative flex min-h-[72px] w-full flex-col items-center justify-center gap-1">
                  {active && <motion.span layoutId="eoffice-tab" className="absolute inset-x-3 top-0 h-[3px] rounded-b-full bg-[#FFD54F]" transition={{ type: 'spring', damping: 26, stiffness: 320 }} />}
                  <motion.span animate={{ y: active ? -2 : 0, scale: active ? 1.12 : 1 }} className={active ? 'text-[#1B5E20]' : 'text-[#3D4A42]'}><Icon size={24} strokeWidth={active ? 2.4 : 2} /></motion.span>
                  <span className={cn('text-[12px] font-extrabold', active ? 'text-[#1B5E20]' : 'text-[#3D4A42]')}>{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <Sheet open={more} onClose={() => setMore(false)} title="More">
        <div className="space-y-1">{[...overflow, ...tabs.filter((item) => item.id === 'settings')].map((item) => navButton(item, 'sheet'))}</div>
      </Sheet>

      <Sheet open={picker} onClose={() => setPicker(false)} title="Choose a mall">
        <ul className="space-y-2">
          {malls.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => { chooseMall(item.id, false); setPicker(false); }} className={cn('flex w-full items-center justify-between gap-3 rounded-[14px] border px-4 py-3 text-left', item.id === mallId ? 'border-[#2E7D32] bg-[#E8F5E9]' : 'border-[#13201A]/12 bg-white')}>
                <span><span className="block font-extrabold">{item.name}</span><span className="text-[13px] text-[#3D4A42]">{[item.district_name, item.region_name].filter(Boolean).join(', ')}</span></span>
                {item.id === me.primary_mall_id && <span className="text-[12px] font-extrabold uppercase tracking-wider text-[#1B5E20]">Primary</span>}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] text-[#3D4A42]">Change your primary mall in Settings. Malls appear here when your work area covers them.</p>
      </Sheet>

      {toast && (
        <motion.div role="status" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md rounded-[14px] bg-[#13201A] px-4 py-3 text-center text-[15px] font-bold text-[#FFD54F] shadow-xl lg:bottom-8">
          {toast}
        </motion.div>
      )}
    </motion.div>
  );
}
