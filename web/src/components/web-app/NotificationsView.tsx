'use client';

import Link from 'next/link';
import { Bell, BellRing, CalendarClock, CheckCheck, ListChecks, Package, Settings, Sprout, Tag } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { accountRequest } from '@/lib/account-api';
import { useCustomerSession } from '@/lib/customer-session';
import { cn } from '@/lib/format';
import { useMarketPath } from '@/lib/market-base';
import { useNotifications, type CustomerNotification } from '@/lib/notifications';

const ICONS: Record<string, ReactNode> = {
  order_updates: <Package size={18} aria-hidden />,
  planned_orders: <CalendarClock size={18} aria-hidden />,
  list_activity: <ListChecks size={18} aria-hidden />,
  wishlist_alerts: <Tag size={18} aria-hidden />,
  harvest_today: <Sprout size={18} aria-hidden />,
};

function dayLabel(iso: string, today: string) {
  const day = new Date(iso).toDateString();
  if (day === today) return 'Today';
  return new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
}

export function NotificationsView() {
  const { status, openAuth, getIdToken } = useCustomerSession();
  const { items, unread, loading, enabled, markRead } = useNotifications();
  const marketPath = useMarketPath();
  const [older, setOlder] = useState<CustomerNotification[]>([]);
  const [olderState, setOlderState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');

  if (status === 'loading') {
    return <div className="mx-auto max-w-3xl px-4 py-10"><div className="h-40 animate-pulse rounded-3xl bg-line" /></div>;
  }

  if (!enabled) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-leaf-soft text-leaf-deep"><Bell size={28} aria-hidden /></span>
        <h1 className="mt-4 font-display text-3xl font-extrabold">Notifications</h1>
        <p className="mx-auto mt-2 max-w-md text-ink-soft">Log in to hear when your order is paid, packed and on the way, when a planned order is due, and when wishlist items are back.</p>
        <button type="button" onClick={() => openAuth('Log in to see your notifications.')} className="mt-5 min-h-11 rounded-2xl bg-leaf px-5 font-bold text-white hover:bg-leaf-deep">Register / Log in</button>
      </div>
    );
  }

  const all = [...items, ...older.filter((item) => !items.some((current) => current.id === item.id))];
  const today = new Date().toDateString();
  const groups: { label: string; entries: CustomerNotification[] }[] = [];
  for (const item of all) {
    const label = dayLabel(item.created_at, today);
    const group = groups.at(-1);
    if (group?.label === label) group.entries.push(item);
    else groups.push({ label, entries: [item] });
  }

  const loadOlder = async () => {
    const last = all.at(-1);
    if (!last) return;
    setOlderState('loading');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Log in again.');
      const result = await accountRequest<{ items: CustomerNotification[] }>(token, `/me/notifications?limit=20&before=${encodeURIComponent(last.created_at)}`);
      setOlder((current) => [...current, ...result.items]);
      setOlderState(result.items.length < 20 ? 'done' : 'idle');
    } catch {
      setOlderState('error');
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Notifications</h1>
          <p className="text-ink-soft" aria-live="polite">{unread ? `${unread} unread` : 'You’re all caught up.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {unread > 0 && (
            <button type="button" onClick={() => void markRead('all')} className="inline-flex min-h-11 items-center gap-1.5 rounded-2xl border border-line bg-white px-4 text-sm font-bold text-ink hover:border-leaf">
              <CheckCheck size={17} aria-hidden /> Mark all read
            </button>
          )}
          <Link href={marketPath('/notifications/settings')} className="inline-flex min-h-11 items-center gap-1.5 rounded-2xl border border-line bg-white px-4 text-sm font-bold text-ink hover:border-leaf">
            <Settings size={17} aria-hidden /> Settings
          </Link>
        </div>
      </div>

      {loading && !all.length ? (
        <div className="mt-6 space-y-3">{Array.from({ length: 4 }, (_, index) => <div key={index} className="h-20 animate-pulse rounded-2xl bg-line" />)}</div>
      ) : !all.length ? (
        <div className="mt-8 rounded-3xl border border-line bg-white p-8 text-center">
          <BellRing size={28} aria-hidden className="mx-auto text-leaf" />
          <p className="mt-3 font-bold text-ink">No notifications yet</p>
          <p className="mt-1 text-sm text-ink-soft">Order updates, planned-order reminders and wishlist alerts will show up here.</p>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          {groups.map((group) => (
            <section key={group.label} aria-label={group.label}>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-mute">{group.label}</h2>
              <ul className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-white">
                {group.entries.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={item.link?.startsWith('/') ? marketPath(item.link) : marketPath('/notifications')}
                      onClick={() => { if (!item.read) void markRead([item.id]); }}
                      className={cn('flex gap-3 px-4 py-4 transition hover:bg-leaf-soft', !item.read && 'bg-sun-soft/60')}
                    >
                      <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-leaf-soft text-leaf-deep">
                        {ICONS[item.category ?? ''] ?? <Bell size={18} aria-hidden />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className="font-bold text-ink">{item.subject}</span>
                          {!item.read && <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-leaf" aria-label="Unread" />}
                        </span>
                        <span className="mt-0.5 block text-sm text-ink-soft">{item.body}</span>
                        <span className="mt-1 block text-xs text-ink-mute">{new Date(item.created_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {all.length >= 20 && olderState !== 'done' && (
            <div className="text-center">
              <button type="button" disabled={olderState === 'loading'} onClick={() => void loadOlder()} className="min-h-11 rounded-2xl border border-line bg-white px-5 font-bold text-ink hover:border-leaf disabled:opacity-60">
                {olderState === 'loading' ? 'Loading…' : olderState === 'error' ? 'Try again' : 'Show older'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
