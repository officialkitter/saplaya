'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Bell, BookOpen, Building2, CalendarRange, Globe2, ChevronsUpDown, ClipboardList, Eye, EyeOff, Inbox, LayoutDashboard, LogOut, MoreHorizontal, NotebookPen, PackageCheck, Settings as SettingsIcon, ShoppingBasket, Store } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { LogoMark } from '@/components/ui/Logo';
import { cn } from '@/lib/format';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { api, ApiError, cachedGet, devicePosition, nearestMall, useOnline, useOutbox, type Me, type Perm } from './api';
import { Dispatch } from './Dispatch';
import s from './eoffice.module.css';
import { Intake } from './Intake';
import { Ledger } from './Ledger';
import { analyzeJob, orderTabs } from './job';
import { Market } from './Market';
import { MyWork, RoleCard } from './MyWork';
import { useJobReminders } from './reminders';
import { Overview } from './Overview';
import { Pos } from './Pos';
import { alertText, useOrderAlerts } from './alerts';
import { Week } from './Week';
import { Settings } from './Settings';
import { Quotes } from './Quotes';
import { Btn, Field, inputClass, Notice, Sheet, ease } from './ui';

type Tab = 'overview' | 'week' | 'store' | 'intake' | 'quotes' | 'market' | 'dispatch' | 'ledger' | 'work' | 'settings';
const TABS: { id: Tab; label: string; icon: typeof Inbox; perms: Perm[] }[] = [
  { id: 'overview', label: 'Today', icon: LayoutDashboard, perms: [] },
  { id: 'week', label: 'Week', icon: CalendarRange, perms: [] },
  { id: 'store', label: 'Store', icon: Store, perms: ['eoffice.intake'] },
  { id: 'intake', label: 'Intake', icon: Inbox, perms: ['eoffice.intake'] },
  { id: 'quotes', label: 'Quotes', icon: ClipboardList, perms: ['eoffice.intake', 'eoffice.dispatch', 'eoffice.procure', 'eoffice.ledger'] },
  { id: 'market', label: 'Market', icon: ShoppingBasket, perms: ['eoffice.procure'] },
  { id: 'dispatch', label: 'Dispatch', icon: PackageCheck, perms: ['eoffice.dispatch', 'eoffice.procure'] },
  { id: 'ledger', label: 'Ledger', icon: BookOpen, perms: ['eoffice.ledger'] },
  { id: 'work', label: 'My work', icon: NotebookPen, perms: [] },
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
            <p className={cn(s.serif, 'text-[30px] font-bold leading-none')}>eOffice</p>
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
  // The office is arranged around the person's job: their own sections come first.
  const profile = useMemo(() => analyzeJob({ title: me.job_title, description: me.job_description, department: me.department, role: me.role, perms: me.perms }), [me.job_title, me.job_description, me.department, me.role, me.perms]);
  const tabs = useMemo(() => orderTabs(TABS.filter((tab) => !tab.perms.length || tab.perms.some((perm) => me.perms.includes(perm))), profile), [me.perms, profile]);
  const [tab, setTab] = useState<Tab>('overview');
  const [direction, setDirection] = useState(1);
  const [dispatchBatch, setDispatchBatch] = useState<string | null>(null);
  const [mallId, setMallId] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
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
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [order, tab]);

  const alerts = useOrderAlerts(mall?.id ?? null);
  const reminder = useJobReminders(profile);
  const [bell, setBell] = useState(false);

  return (
    <motion.div key="office" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="relative">
      {/* Soft light behind the glass */}
      <div className={cn(s.noPrint, 'pointer-events-none fixed inset-0 -z-0 overflow-hidden')} aria-hidden>
        <div className="absolute -left-32 -top-40 h-[420px] w-[420px] rounded-full bg-[#2E7D32]/12 blur-[90px]" />
        <div className="absolute -right-24 top-24 h-[360px] w-[360px] rounded-full bg-[#FFD54F]/25 blur-[90px]" />
      </div>

      <header className={cn(s.noPrint, s.glassBar, 'sticky top-0 z-40')}>
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 pt-2.5 lg:px-8">
          <LogoMark size={38} />
          <span className={cn(s.serif, 'hidden text-[24px] font-bold leading-none sm:block')}>eOffice</span>
          <button type="button" onClick={() => setPicker(true)} className={cn(s.glassPill, 'ml-1 flex min-h-[42px] min-w-0 items-center gap-2 px-3 text-left')}>
            <Building2 size={17} className="shrink-0 text-[#1B5E20]" />
            <span className="min-w-0 truncate text-[14px] font-extrabold">{mall?.name ?? 'Choose a mall'}</span>
            {malls.length > 1 && <ChevronsUpDown size={14} className="shrink-0 text-[#3D4A42]" />}
          </button>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden sm:inline-flex"><OnlineBadge online={online} pending={outbox.pending} /></span>
            <button type="button" aria-label={`New orders${alerts.unread ? `, ${alerts.unread} unread` : ''}`} onClick={() => { setBell(true); alerts.markRead(); }} className={cn(s.glassPill, 'relative grid h-11 w-11 place-items-center')}>
              <motion.span animate={alerts.unread ? { rotate: [0, -16, 14, -10, 6, 0] } : { rotate: 0 }} transition={{ duration: 0.8, repeat: alerts.unread ? Infinity : 0, repeatDelay: 3 }}><Bell size={19} /></motion.span>
              {alerts.unread > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[#C62828] px-1 text-[11px] font-extrabold text-white">{alerts.unread}</span>}
            </button>
            <button type="button" aria-label="Settings" onClick={() => go('settings')} className={cn('grid h-11 w-11 place-items-center rounded-full font-bold transition', tab === 'settings' ? 'bg-[#13201A] text-[#FFD54F]' : 'bg-[#2E7D32] text-white')}>
              {me.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}
            </button>
          </div>
        </div>
        {/* Hanging tabs: tags on a gold rail. The open one drops lower. */}
        <nav aria-label="Sections" className="relative mx-auto max-w-6xl px-2 lg:px-6">
          <div className="absolute inset-x-4 top-[9px] h-[2px] rounded-full bg-gradient-to-r from-[#FFB300]/30 via-[#FFB300] to-[#FFB300]/30 lg:inset-x-8" aria-hidden />
          <ul className="no-scrollbar flex gap-1.5 overflow-x-auto px-2 pb-3 pt-[9px] sm:gap-2" style={{ scrollbarWidth: 'none' }}>
            {tabs.filter((item) => item.id !== 'settings').map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <li key={item.id} className="relative shrink-0">
                  <span className="absolute left-1/2 top-0 h-[7px] w-[2px] -translate-x-1/2 bg-[#B8860B]/70" aria-hidden />
                  <motion.button
                    type="button"
                    onClick={() => go(item.id)}
                    aria-current={active ? 'page' : undefined}
                    animate={{ y: active ? 4 : 0 }}
                    whileHover={{ y: active ? 4 : 2 }}
                    whileTap={{ scale: 0.96 }}
                    transition={{ type: 'spring', damping: 16, stiffness: 300 }}
                    className={cn('relative mt-[6px] flex min-h-[44px] items-center gap-2 rounded-b-[16px] rounded-t-[6px] px-3.5 text-[14px] font-extrabold transition-colors',
                      active ? 'bg-[#1B5E20] text-[#FFD54F] shadow-[0_12px_22px_-12px_rgba(27,94,32,0.8)]' : s.glassTag)}
                  >
                    <span className={cn('absolute left-1/2 top-[5px] h-[6px] w-[6px] -translate-x-1/2 rounded-full', active ? 'bg-[#FFD54F]' : 'bg-[#13201A]/25')} aria-hidden />
                    <Icon size={17} className="mt-1" /> <span className="mt-1">{item.label}</span>
                  </motion.button>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>

      <main className="relative mx-auto max-w-3xl px-4 pb-16 pt-5 lg:max-w-6xl lg:px-10 lg:pt-7">
        <div className="mb-3 sm:hidden"><OnlineBadge online={online} pending={outbox.pending} /></div>
        {stale && <div className="mb-3"><Notice tone="sun">Offline: using the office details saved on this device. <button type="button" className="underline" onClick={onReload}>Retry</button></Notice></div>}
        {reminder.current && (
          <div className="mb-3"><Notice tone="green">
            <span className="font-extrabold">{reminder.current.title}. </span>{reminder.current.body}{' '}
            <button type="button" className="font-extrabold underline" onClick={() => { reminder.dismiss(); go('work'); }}>Open My work</button>{' '}
            <button type="button" className="underline" onClick={reminder.dismiss}>Later</button>
          </Notice></div>
        )}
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
          <motion.div
            key={`${tab}-${mall.id}`}
            initial={{ opacity: 0, x: 28 * direction, filter: 'blur(4px)' }}
            animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
            transition={{ duration: 0.35, ease }}
          >
            {tab === 'overview' && (
              <div className="space-y-5">
                <button type="button" onClick={() => go('work')} className="block w-full text-left" aria-label="Open My work"><RoleCard me={me} profile={profile} compact /></button>
                <Overview me={me} hub={mall} go={go} />
              </div>
            )}
            {tab === 'work' && <MyWork me={me} hub={mall} profile={profile} />}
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

      <Sheet open={bell} onClose={() => setBell(false)} title="New orders">
        {alerts.canAsk && (
          <div className="mb-3"><Notice tone="sun">
            Get a phone alert when an order arrives.{' '}
            <button type="button" className="font-extrabold underline" onClick={() => void alerts.askPermission()}>Turn on alerts</button>
          </Notice></div>
        )}
        {alerts.alerts.length ? (
          <ul className="space-y-2">
            {alerts.alerts.map((order) => (
              <li key={order.id}>
                <button type="button" onClick={() => { setBell(false); go('quotes'); }} className={cn(s.card, 'flex w-full items-center gap-3 p-3 text-left')}>
                  <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full text-white', order.online ? 'bg-[#1E88E5]' : 'bg-[#2E7D32]')}>{order.online ? <Globe2 size={18} /> : <Inbox size={18} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-extrabold">{order.code} · {order.customer_name}</span>
                    <span className="text-[13px] text-[#3D4A42]">{new Date(order.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' })} · TZS {Math.round(order.total).toLocaleString('en-US')}</span>
                  </span>
                  {order.first_time && <span className="shrink-0 rounded-full bg-[#FFD54F] px-2 py-0.5 text-[11px] font-extrabold">New customer</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="py-6 text-center text-[15px] text-[#3D4A42]">New orders appear here the moment they arrive.</p>}
      </Sheet>

      <AnimatePresence>
        {alerts.fresh && (
          <motion.button
            key={alerts.fresh.id}
            type="button"
            onClick={() => { alerts.dismiss(); alerts.markRead(); go('quotes'); }}
            initial={{ opacity: 0, y: -30, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -20 }}
            transition={{ type: 'spring', damping: 18, stiffness: 260 }}
            className={cn(s.glassToast, 'fixed right-4 top-[124px] z-50 flex w-[min(92vw,380px)] items-center gap-3 p-3.5 text-left')}
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#1B5E20] text-[#FFD54F]"><Bell size={20} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-extrabold uppercase tracking-wider text-[#1B5E20]">{alertText(alerts.fresh).title}</span>
              <span className="block truncate text-[15px] font-bold">{alertText(alerts.fresh).body}</span>
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      {toast && (
        <motion.div role="status" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="fixed inset-x-4 bottom-6 z-50 mx-auto max-w-md rounded-[14px] bg-[#13201A] px-4 py-3 text-center text-[15px] font-bold text-[#FFD54F] shadow-xl">
          {toast}
        </motion.div>
      )}
    </motion.div>
  );
}
