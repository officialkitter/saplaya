'use client';

import Link from 'next/link';
import { ArrowLeft, CircleHelp, Mail, Package, Search, Store, type LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { MARKET_LABEL, marketHref, siteHref } from '@/lib/market-brand';
import { useMarketPath } from '@/lib/market-base';
import { ErrorIllustration } from '@/components/ErrorIllustration';

export type ErrorKind =
  | 'bad-request' | 'unauthorized' | 'payment' | 'forbidden' | 'not-found'
  | 'timeout' | 'rate-limit' | 'server' | 'unavailable';

/** A short name for each kind of error. */
const KIND: Record<ErrorKind, { name: string }> = {
  'bad-request': { name: 'Request not understood' },
  unauthorized: { name: 'Login required' },
  payment: { name: 'Payment required' },
  forbidden: { name: 'Access denied' },
  'not-found': { name: 'Page not found' },
  timeout: { name: 'Took too long' },
  'rate-limit': { name: 'Too many requests' },
  server: { name: 'Server error' },
  unavailable: { name: 'Temporarily unavailable' },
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
  const { name } = KIND[kind] ?? KIND.server;
  const primary = primaryHref ?? (inApp ? marketPath('/') : '/');
  const primaryText = primaryLabel ?? (inApp ? `${MARKET_LABEL.en} home` : 'Saplaya home');
  const links: { label: string; hint: string; href: string; icon: LucideIcon }[] = [
    { label: MARKET_LABEL.en, hint: 'Browse fresh produce', href: market('/market'), icon: Store },
    { label: 'Your orders', hint: 'Track and reorder', href: market('/orders'), icon: Package },
    { label: 'Help and questions', hint: 'Answers to common questions', href: site('/faq'), icon: CircleHelp },
    { label: 'Contact us', hint: 'We reply by email or phone', href: market('/contact'), icon: Mail },
  ];

  return (
    <main className="flex flex-1 justify-center bg-milk px-4 pb-14 pt-8 sm:px-6 sm:pb-20 sm:pt-12">
      <section className="w-full max-w-3xl text-center" aria-labelledby="error-title">
        <ErrorIllustration kind={kind} className="mx-auto h-auto w-full max-w-[22rem] sm:max-w-[26rem]" />

        <p className="mt-2 inline-flex items-center gap-2 rounded-full border border-line bg-white px-3.5 py-1.5 text-[13px] font-bold text-ink-soft shadow-sm">
          {statusCode ? <span className="font-display font-extrabold tabular-nums text-leaf-deep">{statusCode}</span> : null}
          {statusCode ? <span aria-hidden className="h-3.5 w-px bg-line" /> : null}
          <span>{name}</span>
        </p>
        <h1 id="error-title" className="mx-auto mt-4 max-w-2xl font-display text-[2rem] font-extrabold leading-[1.1] tracking-tight text-ink sm:text-5xl">{title}</h1>
        <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-ink-soft sm:text-lg">{description}</p>

        <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          {onPrimaryAction ? (
            <button type="button" onClick={onPrimaryAction} className="inline-flex min-h-12 items-center justify-center rounded-full bg-leaf px-7 font-extrabold text-white shadow-[0_10px_24px_-12px_rgba(46,125,50,0.9)] transition hover:bg-leaf-deep">
              {primaryText}
            </button>
          ) : (
            <a href={primary} className="inline-flex min-h-12 items-center justify-center rounded-full bg-leaf px-7 font-extrabold text-white shadow-[0_10px_24px_-12px_rgba(46,125,50,0.9)] transition hover:bg-leaf-deep">
              {primaryText}
            </a>
          )}
          <button type="button" onClick={() => (window.history.length > 1 ? window.history.back() : window.location.assign(primary))} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-line bg-white px-7 font-bold text-ink transition hover:border-leaf hover:text-leaf-deep">
            <ArrowLeft size={18} aria-hidden /> Go back
          </button>
        </div>

        <form action={market('/market')} method="get" role="search" className="mx-auto mt-10 max-w-xl">
          <label htmlFor={searchId} className="text-sm font-bold text-ink-soft">Or find what you came for</label>
          <div className="mt-2 flex gap-2 rounded-full border border-line bg-white p-1.5 shadow-sm focus-within:border-leaf focus-within:ring-4 focus-within:ring-leaf/15">
            <span className="relative min-w-0 flex-1">
              <Search size={18} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-mute" />
              <input id={searchId} name="q" type="search" maxLength={100} placeholder="Search the market" className="h-11 w-full rounded-full bg-transparent pl-11 pr-3 text-[16px] text-ink focus:outline-none" />
            </span>
            <button type="submit" className="h-11 shrink-0 rounded-full bg-ink px-5 font-bold text-white transition hover:bg-leaf-deep">Search</button>
          </div>
        </form>

        <nav aria-label="Helpful links" className="mt-12 text-left">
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

