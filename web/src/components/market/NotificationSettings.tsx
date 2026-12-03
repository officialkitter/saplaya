'use client';

import Link from 'next/link';
import { ArrowLeft, BellRing, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { accountRequest } from '@/lib/account-api';
import { useCustomerSession } from '@/lib/customer-session';
import { cn } from '@/lib/format';
import { useMarketPath } from '@/lib/market-base';
import { disableWebPush, enableWebPush, webPushState, type WebPushState } from '@/lib/web-push';

type Preference = { event: string; in_app: boolean; push: boolean; email: boolean; sms: boolean };

const EVENT_COPY: Record<string, { title: string; detail: string }> = {
  order_updates: { title: 'Order updates', detail: 'Order placed, payment received, packed, on the way and delivered.' },
  planned_orders: { title: 'Planned orders', detail: 'A reminder the day before a planned or repeat order is due.' },
  list_activity: { title: 'Shared lists', detail: 'When someone edits a list you share.' },
  wishlist_alerts: { title: 'Wishlist and list items', detail: 'Back in stock and price changes for items on your lists.' },
  harvest_today: { title: 'Harvested today', detail: 'When something on your lists was harvested today.' },
  promotions: { title: 'News and offers', detail: 'Occasional updates from Saplaya.' },
};

function Toggle({ checked, label, disabled, onChange }: { checked: boolean; label: string; disabled?: boolean; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="grid min-h-11 min-w-11 place-items-center disabled:opacity-50"
    >
      <span className={cn('relative h-7 w-12 rounded-full transition-colors', checked ? 'bg-leaf' : 'bg-line')}>
        <span className={cn('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform motion-reduce:transition-none', checked ? 'translate-x-6' : 'translate-x-1')} />
      </span>
    </button>
  );
}

const PUSH_COPY: Record<WebPushState, string> = {
  unsupported: 'This browser can’t receive Saplaya notifications. You still see them in the bell and in the app.',
  default: 'Get a notification on this device even when Saplaya is closed.',
  denied: 'Notifications are blocked for Saplaya in this browser. Allow them in your browser’s site settings, then try again.',
  granted: 'Notifications are allowed. Turn them on to connect this browser to your account.',
  enabled: 'This browser receives Saplaya notifications.',
};

export function NotificationSettings() {
  const { status, openAuth, getIdToken } = useCustomerSession();
  const marketPath = useMarketPath();
  const signedIn = status === 'signed_in';
  const [prefs, setPrefs] = useState<Preference[] | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [push, setPush] = useState<WebPushState>('unsupported');
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => { setPush(webPushState()); }, []);

  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    void (async () => {
      try {
        const token = await getIdToken();
        if (!token) return;
        const result = await accountRequest<{ preferences: Preference[] }>(token, '/me/notification-preferences');
        if (active) setPrefs(result.preferences);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load your settings.');
      }
    })();
    return () => { active = false; };
  }, [signedIn, getIdToken]);

  const change = useCallback(async (event: string, channel: 'in_app' | 'push', value: boolean) => {
    if (!prefs) return;
    const previous = prefs;
    const next = prefs.map((pref) => (pref.event === event ? { ...pref, [channel]: value } : pref));
    setPrefs(next);
    setError('');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Log in again to change settings.');
      const result = await accountRequest<{ preferences: Preference[] }>(token, '/me/notification-preferences', {
        method: 'PUT',
        body: { preferences: next.filter((pref) => pref.event === event) },
      });
      setPrefs(result.preferences);
      setSaved(`${EVENT_COPY[event]?.title ?? 'Setting'} saved.`);
    } catch (cause) {
      setPrefs(previous);
      setError(cause instanceof Error ? cause.message : 'Could not save this setting.');
    }
  }, [prefs, getIdToken]);

  const togglePush = async () => {
    setPushBusy(true);
    setError('');
    try {
      setPush(push === 'enabled' ? await disableWebPush() : await enableWebPush(getIdToken));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not turn on notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  if (status === 'loading') return <div className="mx-auto max-w-3xl px-4 py-10"><div className="h-60 animate-pulse rounded-3xl bg-line" /></div>;

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6">
      <Link href={marketPath('/notifications')} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-leaf-deep hover:underline">
        <ArrowLeft size={16} aria-hidden /> Notifications
      </Link>
      <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight">Notification settings</h1>

      {!signedIn ? (
        <div className="mt-6 rounded-3xl border border-line bg-white p-6">
          <p className="text-ink-soft">Log in to choose which updates you get.</p>
          <button type="button" onClick={() => openAuth('Log in to manage notifications.')} className="mt-4 min-h-11 rounded-2xl bg-leaf px-5 font-bold text-white hover:bg-leaf-deep">Register / Log in</button>
        </div>
      ) : (
        <>
          <section className="mt-6 rounded-3xl border border-line bg-white p-5" aria-labelledby="push-heading">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-leaf-soft text-leaf-deep"><BellRing size={19} aria-hidden /></span>
                <div>
                  <h2 id="push-heading" className="font-display text-lg font-extrabold">Notifications on this device</h2>
                  <p className="mt-0.5 text-sm text-ink-soft">{PUSH_COPY[push]}</p>
                </div>
              </div>
              {(push === 'default' || push === 'granted' || push === 'enabled') && (
                <button
                  type="button"
                  onClick={() => void togglePush()}
                  disabled={pushBusy}
                  className={cn('min-h-11 rounded-2xl px-4 font-bold disabled:opacity-60', push === 'enabled' ? 'border border-line bg-white text-ink hover:border-leaf' : 'bg-leaf text-white hover:bg-leaf-deep')}
                >
                  {pushBusy ? 'Working…' : push === 'enabled' ? 'Turn off' : 'Turn on'}
                </button>
              )}
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-mute"><Smartphone size={14} aria-hidden /> The Saplaya phone app asks for its own permission.</p>
          </section>

          <section className="mt-6 overflow-hidden rounded-3xl border border-line bg-white" aria-labelledby="events-heading">
            <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-1 border-b border-line px-5 py-3 text-xs font-bold uppercase tracking-wider text-ink-mute">
              <h2 id="events-heading">What to tell you about</h2>
              <span className="w-12 text-center">In app</span>
              <span className="w-12 text-center">Push</span>
            </div>
            {!prefs ? (
              <div className="space-y-3 p-5">{Array.from({ length: 4 }, (_, index) => <div key={index} className="h-12 animate-pulse rounded-xl bg-line" />)}</div>
            ) : (
              <ul className="divide-y divide-line">
                {prefs.map((pref) => {
                  const copy = EVENT_COPY[pref.event] ?? { title: pref.event, detail: '' };
                  return (
                    <li key={pref.event} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-1 px-5 py-3">
                      <div className="min-w-0 pr-2">
                        <p className="font-bold text-ink">{copy.title}</p>
                        <p className="text-sm text-ink-soft">{copy.detail}</p>
                      </div>
                      <Toggle checked={pref.in_app} label={`${copy.title}: in app`} onChange={(value) => void change(pref.event, 'in_app', value)} />
                      <Toggle checked={pref.push} label={`${copy.title}: push`} onChange={(value) => void change(pref.event, 'push', value)} />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
      <p role="status" aria-live="polite" className="sr-only">{saved}</p>
      {error && <p role="alert" className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p>}
    </div>
  );
}
