'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { HelpCircle, Info, Mail, Shield, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Logo } from '@/components/ui/Logo';
import { NavIcon } from '@/components/ui/NavIcon';
import type { NavIconName } from '@/lib/nav-icon-paths';
import { SiteFooter } from '@/components/landing/SiteFooter';
import { AccountControl, BasketButton, CurrencySelect, LocationPin, NotificationBell } from '@/components/nav/NavActions';
import { TopInfoBar } from '@/components/nav/TopInfoBar';
import { cn } from '@/lib/format';
import { useCustomerSession } from '@/lib/customer-session';
import { MARKET_LABEL, siteHref } from '@/lib/market-brand';
import { MarketBaseProvider, useMarketPath, useMarketRelativePath } from '@/lib/market-base';
import { useDismiss } from '@/lib/use-dismiss';

type Tab = { path: string; label: string; icon: NavIconName };

export const MARKET_TABS: Tab[] = [
  { path: '/', label: 'Home', icon: 'home' },
  { path: '/highlights', label: 'Highlights', icon: 'highlights' },
  { path: '/market', label: MARKET_LABEL.en, icon: 'market' },
  { path: '/list', label: 'My List', icon: 'list' },
  { path: '/orders', label: 'Orders', icon: 'orders' },
];

const MORE_LINKS: { path: string; label: string; icon: LucideIcon; site?: boolean }[] = [
  { path: '/contact', label: 'Contact', icon: Mail },
  { path: '/about', label: 'About us', icon: Info },
  { path: '/faq', label: 'FAQ', icon: HelpCircle, site: true },
  { path: '/privacy', label: 'Privacy', icon: Shield, site: true },
];

const WELCOME_KEY = 'saplaya.market.welcomed';

function isActive(relative: string, path: string) {
  return path === '/' ? relative === '/' : relative === path || relative.startsWith(`${path}/`);
}

function MoreMenu({ placement }: { placement: 'top' | 'bottom' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const marketPath = useMarketPath();
  useDismiss(ref, open, close);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          placement === 'top'
            ? 'inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-bold text-ink-soft hover:bg-leaf-soft hover:text-leaf-deep'
            : 'flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-[11px] font-bold text-ink-soft',
        )}
      >
        <NavIcon name="more" size={placement === 'top' ? 20 : 24} /> More
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: placement === 'top' ? -6 : 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: placement === 'top' ? -6 : 6 }}
            className={cn('absolute z-50 w-52 rounded-3xl border border-line bg-white p-2 shadow-lift', placement === 'top' ? 'right-0 top-[calc(100%+8px)]' : 'bottom-[calc(100%+8px)] right-1')}
          >
            {MORE_LINKS.map(({ path, label, icon: Icon, site }) => (
              <Link key={path} role="menuitem" href={site ? siteHref(path) : marketPath(path)} onClick={close} className="flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-bold text-ink hover:bg-leaf-soft">
                <Icon size={17} aria-hidden /> {label}
              </Link>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ShellChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const relative = useMarketRelativePath(pathname);
  const marketPath = useMarketPath();
  const reduce = useReducedMotion();
  const { status, openAuth } = useCustomerSession();

  // Invite guests to log in once per visit; they can always continue as guest.
  useEffect(() => {
    if (status !== 'guest') return;
    try {
      if (window.sessionStorage.getItem(WELCOME_KEY)) return;
      window.sessionStorage.setItem(WELCOME_KEY, '1');
    } catch {
      return;
    }
    openAuth(`Welcome to the ${MARKET_LABEL.en}. Log in or register to save lists and plan orders, or continue as guest.`);
  }, [status, openAuth]);

  return (
    <div className="flex min-h-dvh flex-col bg-milk pb-[calc(4rem+env(safe-area-inset-bottom))] xl:pb-0">
      <motion.header
        initial={reduce ? false : { y: -24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 28 }}
        className="sticky top-0 z-40 border-b border-line/70 bg-milk/95 shadow-sm backdrop-blur-md"
      >
        <TopInfoBar siteOrigin={siteHref('')} />
        <div className="mx-auto flex min-h-[72px] max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex shrink-0 items-center gap-2">
            <a href={siteHref('/')} aria-label="Saplaya home"><Logo /></a>
            <Link href={marketPath('/')} className="hidden rounded-full bg-sun px-2.5 py-1 text-xs font-extrabold uppercase tracking-wide text-ink sm:inline">{MARKET_LABEL.en}</Link>
          </div>
          <nav aria-label={MARKET_LABEL.en} className="hidden items-center gap-1 xl:flex">
            {MARKET_TABS.map(({ path, label, icon }) => {
              const active = isActive(relative, path);
              return (
                <Link key={path} href={marketPath(path)} aria-current={active ? 'page' : undefined} className={cn('relative inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[15px] font-bold transition 2xl:px-3.5', active ? 'text-leaf-deep' : 'text-ink-soft hover:bg-leaf-soft hover:text-leaf-deep')}>
                  {active && <motion.span layoutId="market-tab" className="absolute inset-0 rounded-full bg-leaf-soft" transition={{ type: 'spring', stiffness: 400, damping: 34 }} aria-hidden />}
                  <NavIcon name={icon} size={20} strokeWidth={active ? 2.1 : 1.75} className="relative" />
                  <span className="relative">{label}</span>
                </Link>
              );
            })}
            <MoreMenu placement="top" />
          </nav>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="hidden sm:block"><LocationPin /></div>
            <div className="hidden md:block"><CurrencySelect id="market-app-currency" /></div>
            <NotificationBell />
            <BasketButton />
            <AccountControl />
          </div>
        </div>
      </motion.header>

      <motion.div
        key="market-content"
        initial={reduce ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="flex-1"
      >
        {children}
      </motion.div>

      <SiteFooter variant="app" />

      <nav data-bottom-bar aria-label={`${MARKET_LABEL.en} tabs`} className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md xl:hidden">
        <ul className="mx-auto grid max-w-xl grid-cols-6">
          {MARKET_TABS.map(({ path, label, icon }) => {
            const active = isActive(relative, path);
            return (
              <li key={path}>
                <Link href={marketPath(path)} aria-current={active ? 'page' : undefined} className={cn('relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-bold', active ? 'text-leaf-deep' : 'text-ink-soft')}>
                  {active && <motion.span layoutId="market-bottom-tab" className="absolute inset-x-3 top-0 h-1 rounded-b-full bg-leaf" aria-hidden />}
                  <NavIcon name={icon} size={24} strokeWidth={active ? 2.1 : 1.75} />
                  {label}
                </Link>
              </li>
            );
          })}
          <li><MoreMenu placement="bottom" /></li>
        </ul>
      </nav>
    </div>
  );
}

export function MarketShell({ base, children }: { base: string; children: ReactNode }) {
  return (
    <MarketBaseProvider base={base}>
      <ShellChrome>{children}</ShellChrome>
    </MarketBaseProvider>
  );
}
