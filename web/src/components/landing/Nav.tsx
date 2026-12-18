'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Logo } from '@/components/ui/Logo';
import { LinkButton } from '@/components/ui/Button';
import { AccountControl, BasketButton, CurrencySelect, LocationPin, NotificationBell, OrdersLink } from '@/components/nav/NavActions';
import { TopInfoBar } from '@/components/nav/TopInfoBar';
import { useGlobalMarket } from '@/lib/global-market';
import { marketHref } from '@/lib/market-brand';

const LINKS = [
  { href: '/how-it-works', label: 'How it works' },
  { href: marketHref('/highlights'), label: 'Highlights' },
  { href: marketHref('/market'), label: 'Market' },
  { href: '/for-farmers', label: 'For farmers' },
  { href: '/faq', label: 'Questions' },
];

/** Where the top-bar "Orders" item points on the public site. */
export const SITE_ORDERS_HREF = marketHref('/orders');

export function Nav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const requested = useRef(false);
  const { locationError, requestLocation } = useGlobalMarket();
  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    requestLocation();
  }, [requestLocation]);
  useEffect(() => setOpen(false), [pathname]);

  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-milk/95 shadow-sm backdrop-blur-md">
      <TopInfoBar />
      <div className="mx-auto flex min-h-[72px] max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" aria-label="Saplaya home" className="shrink-0">
          <Logo grow />
        </Link>
        <nav className="hidden shrink-0 items-center gap-1 xl:flex" aria-label="Main">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={pathname === l.href ? 'page' : undefined} className="whitespace-nowrap rounded-full px-2.5 py-2 text-[15px] 2xl:px-3 font-semibold text-ink-soft transition hover:bg-leaf-soft hover:text-leaf-deep">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden items-center gap-2 sm:flex"><LocationPin /></div>
          <div className="hidden xl:block"><CurrencySelect id="market-currency-desktop" /></div>
          <NotificationBell />
          <BasketButton />
          <div className="hidden xl:flex xl:items-center xl:gap-2">
            <OrdersLink href={SITE_ORDERS_HREF} />
            <AccountControl />
            <LinkButton href="/#download" variant="sun" className="hidden min-[1440px]:inline-flex">Get the app</LinkButton>
          </div>
          <button className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-ink hover:bg-leaf-soft xl:hidden" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((o) => !o)}>
            {open ? <X size={26} aria-hidden /> : <Menu size={26} aria-hidden />}
          </button>
        </div>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            id="mobile-menu"
            className="max-h-[calc(100dvh-72px)] overflow-y-auto border-t border-line bg-milk xl:hidden"
          >
            <div className="flex flex-col gap-1 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2 pb-2">
                <div className="sm:hidden"><LocationPin panelAlign="left" /></div>
                <CurrencySelect id="market-currency-mobile" />
                <OrdersLink href={SITE_ORDERS_HREF} onNavigate={() => setOpen(false)} />
              </div>
              {LINKS.map((l) => (
                <Link key={l.href} href={l.href} aria-current={pathname === l.href ? 'page' : undefined} onClick={() => setOpen(false)} className="rounded-xl px-3 py-3 text-lg font-semibold text-ink hover:bg-leaf-soft">
                  {l.label}
                </Link>
              ))}
              <div className="mt-2 grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                <AccountControl compact />
                <LinkButton href="/#download" variant="sun">Get the app</LinkButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {locationError && <p role="status" className="mx-auto max-w-7xl px-5 pb-2 text-xs font-semibold text-red-700">{locationError} You can continue browsing.</p>}
    </header>
  );
}
