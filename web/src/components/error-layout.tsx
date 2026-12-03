'use client';

import Link from 'next/link';
import { ArrowLeft, Search } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { LockedCrateGraphic, LostBasketGraphic, SpilledBasketGraphic } from '@/components/ui/Graphics';
import { MARKET_LABEL, marketHref, siteHref } from '@/lib/market-brand';
import { useMarketPath } from '@/lib/market-base';

export type ErrorKind = 'not-found' | 'unauthorized' | 'forbidden' | 'server';

const ILLUSTRATION: Record<ErrorKind, (props: { className?: string }) => ReactNode> = {
  'not-found': LostBasketGraphic,
  unauthorized: LockedCrateGraphic,
  forbidden: LockedCrateGraphic,
  server: SpilledBasketGraphic,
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

/** Friendly error screen: illustration, message, product search, helpful links and Back. */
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
  const Illustration = ILLUSTRATION[kind];
  const primary = primaryHref ?? (inApp ? marketPath('/') : '/');
  const primaryText = primaryLabel ?? (inApp ? `${MARKET_LABEL.en} home` : 'Back to Saplaya');
  const links = [
    { label: MARKET_LABEL.en, href: market('/market') },
    { label: 'Fresh today', href: site('/fresh-today') },
    { label: 'Orders', href: market('/orders') },
    { label: 'Questions (FAQ)', href: site('/faq') },
    { label: 'Contact us', href: market('/contact') },
  ];

  return (
    <main className="flex flex-1 items-center justify-center bg-milk px-5 py-10 sm:py-16">
      <section className="w-full max-w-2xl text-center" aria-labelledby="error-title">
        <Illustration className="mx-auto h-40 w-auto sm:h-52 motion-safe:animate-floaty" />
        {statusCode && <p className="mt-4 text-sm font-extrabold uppercase tracking-[0.18em] text-leaf-deep">Error {statusCode}</p>}
        <h1 id="error-title" className="mt-2 font-display text-3xl font-extrabold text-ink sm:text-4xl">{title}</h1>
        <p className="mx-auto mt-3 max-w-md text-lg text-ink-soft">{description}</p>

        <form action={market('/market')} method="get" role="search" className="mx-auto mt-7 flex max-w-md gap-2">
          <label htmlFor={searchId} className="sr-only">Search fresh produce</label>
          <span className="relative flex-1">
            <Search size={18} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-mute" />
            <input id={searchId} name="q" type="search" maxLength={100} placeholder="Search tomatoes, rice, oil…" className="h-12 w-full rounded-2xl border-2 border-line bg-white pl-11 pr-4 text-[16px] text-ink focus:border-sprout focus:outline-none focus:ring-4 focus:ring-sprout/15" />
          </span>
          <button type="submit" className="h-12 rounded-2xl bg-ink px-5 font-bold text-white hover:bg-leaf-deep">Search</button>
        </form>

        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          {onPrimaryAction ? (
            <button type="button" onClick={onPrimaryAction} className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-leaf px-6 py-3 font-extrabold text-white transition hover:bg-leaf-deep">
              {primaryText}
            </button>
          ) : (
            <a href={primary} className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-leaf px-6 py-3 font-extrabold text-white transition hover:bg-leaf-deep">
              {primaryText}
            </a>
          )}
          <button type="button" onClick={() => (window.history.length > 1 ? window.history.back() : window.location.assign(primary))} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border-2 border-line bg-white px-6 py-3 font-bold text-ink transition hover:border-leaf">
            <ArrowLeft size={18} aria-hidden /> Go back
          </button>
        </div>

        <nav aria-label="Helpful links" className="mt-8">
          <ul className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-[15px] font-bold">
            {links.map((link) => (
              <li key={link.label}>
                {link.href.startsWith('http')
                  ? <a href={link.href} className="inline-flex min-h-11 items-center text-leaf-deep underline-offset-4 hover:underline">{link.label}</a>
                  : <Link href={link.href} className="inline-flex min-h-11 items-center text-leaf-deep underline-offset-4 hover:underline">{link.label}</Link>}
              </li>
            ))}
          </ul>
        </nav>
        {footnote && <p className="mt-6 text-sm text-ink-mute">{footnote}</p>}
      </section>
    </main>
  );
}
