'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { Bell, Crosshair, ListChecks, LogOut, MapPin, Package, Settings, ShoppingBasket, User, X } from 'lucide-react';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { DeliveryAddressSearch } from '@/components/DeliveryAddressSearch';
import { cn } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { useStorefrontCart } from '@/lib/cart';
import { initialsFor, useCustomerSession } from '@/lib/customer-session';
import { badgeCount, useNotifications } from '@/lib/notifications';
import { marketHref, notificationHref } from '@/lib/market-brand';
import { useDismiss } from '@/lib/use-dismiss';

export const iconButton = 'relative grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-white text-ink-soft transition hover:bg-leaf-soft hover:text-leaf-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-leaf';

function Badge({ value, tone = 'sun' }: { value: string; tone?: 'sun' | 'red' }) {
  const reduce = useReducedMotion();
  if (!value) return null;
  return (
    <motion.span
      key={value}
      initial={reduce ? false : { scale: 1.6 }}
      animate={{ scale: 1 }}
      transition={{ type: 'spring', stiffness: 500, damping: 18 }}
      aria-hidden
      className={cn(
        'absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-extrabold leading-none ring-2 ring-milk',
        tone === 'sun' ? 'bg-sun text-ink' : 'bg-red-600 text-white',
      )}
    >
      {value}
    </motion.span>
  );
}

export function LocationPin({ panelAlign = 'right' }: { panelAlign?: 'left' | 'right' }) {
  const { location, placeName, placeNameStatus, requestLocation, clearLocation } = useGlobalMarket();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const label = location
    ? placeNameStatus === 'ready' ? placeName : placeNameStatus === 'loading' ? 'Finding location…' : 'Location set'
    : 'No delivery location set';
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className={iconButton}
        aria-label={`Delivery location: ${label}`}
        aria-expanded={open}
        aria-controls="location-panel"
        title={placeName ?? undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <MapPin size={19} aria-hidden />
        {location && <span aria-hidden className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-leaf ring-2 ring-white" />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id="location-panel"
            role="dialog"
            aria-label="Delivery location"
            initial={{ opacity: 0, width: 44, height: 44 }}
            animate={{ opacity: 1, width: 'min(22rem, calc(100vw - 2rem))', height: 'auto' }}
            exit={{ opacity: 0, width: 44, height: 44 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            className={cn('absolute top-0 z-50 overflow-hidden rounded-3xl border border-line bg-white shadow-lift', panelAlign === 'right' ? 'right-0' : 'left-0')}
          >
            <div className="w-[min(22rem,calc(100vw-2rem))] p-4">
              <div className="flex items-start gap-2">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-leaf-soft text-leaf-deep"><MapPin size={18} aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wide text-ink-mute">Delivering near</p>
                  <p className="truncate font-bold text-ink">{label}</p>
                </div>
                <button type="button" onClick={close} aria-label="Close location panel" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-leaf-soft"><X size={18} aria-hidden /></button>
              </div>
              <button
                type="button"
                onClick={() => { requestLocation(); }}
                className="mt-3 flex min-h-11 w-full items-center gap-2 rounded-2xl bg-leaf-soft px-3 font-bold text-leaf-deep hover:bg-[#d7ecd9]"
              >
                <Crosshair size={17} aria-hidden /> Use my current location
              </button>
              <div className="mt-3"><DeliveryAddressSearch /></div>
              {location && (
                <button type="button" onClick={() => { clearLocation(); close(); }} className="mt-3 min-h-11 text-sm font-bold text-red-700 underline">
                  Clear location
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function CurrencySelect({ id }: { id: string }) {
  const { currency, setCurrency, currencies } = useGlobalMarket();
  return (
    <>
      <label className="sr-only" htmlFor={id}>Display currency</label>
      <select
        id={id}
        value={currency}
        onChange={(event) => setCurrency(event.target.value)}
        className="h-11 shrink-0 rounded-full border border-line bg-white px-2.5 text-sm font-bold text-ink"
        aria-label="Display currency"
      >
        {(currencies.length ? currencies : [currency]).map((code) => <option key={code} value={code}>{code}</option>)}
      </select>
    </>
  );
}

export function NotificationBell() {
  const { items, unread, enabled, markRead } = useNotifications();
  const { openAuth } = useCustomerSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className={iconButton}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        aria-controls="notifications-panel"
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={19} aria-hidden />
        <Badge value={badgeCount(unread)} tone="red" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id="notifications-panel"
            role="dialog"
            aria-label="Notifications"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="fixed inset-x-0 top-[72px] z-50 max-h-[calc(100dvh-72px)] overflow-y-auto border-t border-line bg-white shadow-lift sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+8px)] sm:w-96 sm:rounded-3xl sm:border"
          >
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <p className="font-display text-lg font-extrabold">Notifications</p>
              <div className="flex items-center gap-1">
                {enabled && unread > 0 && (
                  <button type="button" onClick={() => void markRead('all')} className="min-h-11 rounded-xl px-2 text-sm font-bold text-leaf-deep underline">Mark all read</button>
                )}
                <button type="button" onClick={close} aria-label="Close notifications" className="grid h-11 w-11 place-items-center rounded-full hover:bg-leaf-soft sm:hidden"><X size={18} aria-hidden /></button>
              </div>
            </div>
            {!enabled ? (
              <div className="p-5 text-sm text-ink-soft">
                <p>Log in to get updates on your orders, planned deliveries and wishlist items.</p>
                <button type="button" onClick={() => { close(); openAuth('Log in to see your notifications.'); }} className="mt-3 min-h-11 rounded-2xl bg-leaf px-4 font-bold text-white">Register / Log in</button>
              </div>
            ) : items.length === 0 ? (
              <p className="p-5 text-sm text-ink-soft">You’re all caught up.</p>
            ) : (
              <ul className="divide-y divide-line">
                {items.slice(0, 8).map((item) => (
                  <li key={item.id}>
                    <Link
                      href={notificationHref(item.link)}
                      onClick={() => { if (!item.read) void markRead([item.id]); close(); }}
                      className={cn('block px-4 py-3 hover:bg-leaf-soft', !item.read && 'bg-sun-soft/60')}
                    >
                      <p className="text-sm font-bold text-ink">{item.subject}</p>
                      <p className="mt-0.5 line-clamp-2 text-sm text-ink-soft">{item.body}</p>
                      <p className="mt-1 text-xs text-ink-mute">{new Date(item.created_at).toLocaleString()}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {enabled && (
              <Link href={marketHref('/notifications')} onClick={close} className="block border-t border-line px-4 py-3 text-center text-sm font-bold text-leaf-deep">See all</Link>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function BasketButton() {
  const { lines } = useStorefrontCart();
  const items = lines.length;
  return (
    <Link href="/checkout" className={iconButton} aria-label={items ? `Basket, ${items} item${items === 1 ? '' : 's'}` : 'Basket, empty'}>
      <ShoppingBasket size={19} aria-hidden />
      <Badge value={badgeCount(items)} />
    </Link>
  );
}

export function OrdersLink({ href, onNavigate }: { href: string; onNavigate?: () => void }) {
  return (
    <Link href={href} onClick={onNavigate} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-bold text-ink-soft transition hover:bg-leaf-soft hover:text-leaf-deep">
      <Package size={18} aria-hidden /> Orders
    </Link>
  );
}

function MenuLink({ href, icon, children, onClick }: { href: string; icon: ReactNode; children: ReactNode; onClick: () => void }) {
  return (
    <Link href={href} role="menuitem" onClick={onClick} className="flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-bold text-ink hover:bg-leaf-soft">
      {icon}{children}
    </Link>
  );
}

export function AccountControl({ compact = false }: { compact?: boolean }) {
  const { status, profile, openAuth, signOut } = useCustomerSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);

  if (status === 'loading') return <span aria-hidden className="h-11 w-11 shrink-0 animate-pulse rounded-full bg-line" />;
  if (status !== 'signed_in') {
    return (
      <button
        type="button"
        onClick={() => openAuth()}
        aria-label="Register or log in"
        className={cn('inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-leaf px-3 text-sm font-extrabold text-white shadow-soft hover:bg-leaf-deep sm:px-4', compact && 'w-full')}
      >
        <User size={17} aria-hidden /> <span className={compact ? undefined : 'hidden sm:inline'}>Register / Log in</span>
      </button>
    );
  }
  const name = profile?.full_name ?? 'My account';
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={`Account menu for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-leaf-soft font-extrabold text-leaf-deep ring-2 ring-white shadow-soft"
      >
        {profile?.avatar_url
          // eslint-disable-next-line @next/next/no-img-element -- avatars come from Supabase storage or Google and are tiny.
          ? <img src={profile.avatar_url} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
          : <span aria-hidden>{initialsFor(profile)}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="absolute right-0 top-[calc(100%+8px)] z-50 w-60 rounded-3xl border border-line bg-white p-2 shadow-lift"
          >
            <p className="truncate px-3 py-2 text-sm font-extrabold text-ink">{name}</p>
            <MenuLink href={marketHref('/account')} icon={<User size={17} aria-hidden />} onClick={close}>My account</MenuLink>
            <MenuLink href={marketHref('/list')} icon={<ListChecks size={17} aria-hidden />} onClick={close}>My lists</MenuLink>
            <MenuLink href={marketHref('/orders')} icon={<Package size={17} aria-hidden />} onClick={close}>Orders</MenuLink>
            <MenuLink href={marketHref('/notifications/settings')} icon={<Settings size={17} aria-hidden />} onClick={close}>Notification settings</MenuLink>
            <button type="button" role="menuitem" onClick={() => { close(); void signOut(); }} className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-bold text-red-700 hover:bg-red-50">
              <LogOut size={17} aria-hidden /> Sign out
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
