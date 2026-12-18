'use client';

import Link from 'next/link';
import {
  ArrowLeft, CircleHelp, Clock, CreditCard, FileWarning, Gauge, LockKeyhole, Mail, Package, Search, SearchX,
  ServerCrash, ShieldAlert, Store, Wrench, type LucideIcon,
} from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { MARKET_LABEL, marketHref, siteHref } from '@/lib/market-brand';
import { useMarketPath } from '@/lib/market-base';

export type ErrorKind =
  | 'bad-request' | 'unauthorized' | 'payment' | 'forbidden' | 'not-found'
  | 'timeout' | 'rate-limit' | 'server' | 'unavailable';

/** A plain icon and a short name for each kind of error. */
const KIND: Record<ErrorKind, { icon: LucideIcon; name: string }> = {
  'bad-request': { icon: FileWarning, name: 'Request not understood' },
  unauthorized: { icon: LockKeyhole, name: 'Login required' },
  payment: { icon: CreditCard, name: 'Payment required' },
  forbidden: { icon: ShieldAlert, name: 'Access denied' },
  'not-found': { icon: SearchX, name: 'Page not found' },
  timeout: { icon: Clock, name: 'Took too long' },
  'rate-limit': { icon: Gauge, name: 'Too many requests' },
  server: { icon: ServerCrash, name: 'Server error' },
  unavailable: { icon: Wrench, name: 'Temporarily unavailable' },
};

type ErrorPageProps = {
  kind: ErrorKind;
  statusCode?: number;
  title: string;
  description: string;
  /** "app" when shown inside the Market app (links stay in the app). */
  variant?: 'site' | 'app';
  primaryHref?: string;
  primaryLabel?: string;
  onPrimaryAction?: () => void;
  /** Extra note under the actions, e.g. an error reference. */
  footnote?: ReactNode;
};

/** Error screen: status, a clear message, product search, the next step and helpful links. */
export default function ErrorPageLayout({
  kind,
  statusCode,
  title,
  description,
  variant = 'site',
  primaryHref,
  primaryLabel,
  onPrimaryAction,
  footnote,
}: ErrorPageProps) {
  const marketPath = useMarketPath();
  const searchId = useId();
  const inApp = variant === 'app';
  const market = (path: string) => (inApp ? marketPath(path) : marketHref(path));
  const site = (path: string) => (inApp ? siteHref(path) : path);
  const { icon: Icon, name } = KIND[kind] ?? KIND.server;
  const primary = primaryHref ?? (inApp ? marketPath('/') : '/');
  const primaryText = primaryLabel ?? (inApp ? `${MARKET_LABEL.en} home` : 'Saplaya home');
  const links: { label: string; hint: string; href: string; icon: LucideIcon }[] = [
    { label: MARKET_LABEL.en, hint: 'Browse fresh produce', href: market('/market'), icon: Store },
    { label: 'Your orders', hint: 'Track and reorder', href: market('/orders'), icon: Package },
    { label: 'Help and questions', hint: 'Answers to common questions', href: site('/faq'), icon: CircleHelp },
    { label: 'Contact us', hint: 'We reply by email or phone', href: market('/contact'), icon: Mail },
  ];

  return (
    <main className="flex flex-1 justify-center bg-milk px-4 py-10 sm:px-6 sm:py-16">
      <section className="w-full max-w-3xl" aria-labelledby="error-title">
        <div className="rounded-3xl border border-line bg-white p-6 shadow-sm sm:p-10">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-leaf-soft text-leaf-deep" aria-hidden>
              <Icon size={28} strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink-mute">
                {statusCode ? <><span className="tabular-nums">Error {statusCode}</span><span aria-hidden> · </span></> : null}{name}
              </p>
              <h1 id="error-title" className="mt-1.5 font-display text-2xl font-extrabold leading-tight text-ink sm:text-3xl">{title}</h1>
              <p className="mt-3 max-w-xl text-base leading-relaxed text-ink-soft sm:text-lg">{description}</p>
            </div>
          </div>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {onPrimaryAction ? (
              <button type="button" onClick={onPrimaryAction} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-leaf px-6 font-extrabold text-white transition hover:bg-leaf-deep">
                {primaryText}
              </button>
            ) : (
              <a href={primary} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-leaf px-6 font-extrabold text-white transition hover:bg-leaf-deep">
                {primaryText}
              </a>
            )}
            <button type="button" onClick={() => (window.history.length > 1 ? window.history.back() : window.location.assign(primary))} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-white px-6 font-bold text-ink transition hover:border-leaf hover:text-leaf-deep">
              <ArrowLeft size={18} aria-hidden /> Go back
            </button>
          </div>

          <form action={market('/market')} method="get" role="search" className="mt-7 border-t border-line pt-7">
            <label htmlFor={searchId} className="text-sm font-bold text-ink">Looking for something?</label>
            <div className="mt-2 flex gap-2">
              <span className="relative min-w-0 flex-1">
                <Search size={18} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-mute" />
                <input id={searchId} name="q" type="search" maxLength={100} placeholder="Search tomatoes, rice, oil" className="h-12 w-full rounded-xl border border-line bg-white pl-11 pr-4 text-[16px] text-ink focus:border-leaf focus:outline-none focus:ring-4 focus:ring-leaf/15" />
              </span>
              <button type="submit" className="h-12 shrink-0 rounded-xl bg-ink px-5 font-bold text-white transition hover:bg-leaf-deep">Search</button>
            </div>
          </form>
        </div>

        <nav aria-label="Helpful links" className="mt-6">
          <ul className="grid gap-3 sm:grid-cols-2">
            {links.map(({ label, hint, href, icon: LinkIcon }) => {
              const body = (
                <>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-milk text-leaf-deep" aria-hidden><LinkIcon size={19} /></span>
                  <span className="min-w-0">
                    <span className="block font-bold text-ink">{label}</span>
                    <span className="block truncate text-sm text-ink-soft">{hint}</span>
                  </span>
                </>
              );
              const className = 'flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3 transition hover:border-leaf hover:shadow-sm';
              return (
                <li key={label}>
                  {href.startsWith('http') ? <a href={href} className={className}>{body}</a> : <Link href={href} className={className}>{body}</Link>}
                </li>
              );
            })}
          </ul>
        </nav>
        {footnote && <p className="mt-6 text-center text-sm text-ink-mute">{footnote}</p>}
      </section>
    </main>
  );
}

