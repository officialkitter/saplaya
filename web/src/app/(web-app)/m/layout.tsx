import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { MarketShell } from '@/components/web-app/MarketShell';
import { MARKET_LABEL } from '@/lib/market-brand';

export const metadata: Metadata = {
  title: { default: `Saplaya ${MARKET_LABEL.en}`, template: `%s | Saplaya ${MARKET_LABEL.en}` },
  // Account-style pages stay out of search; /market, /about and /contact opt back in.
  robots: { index: false, follow: true },
};

export default async function MarketLayout({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  const host = (requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host') ?? '').split(',')[0].trim().replace(/:\d+$/, '').toLowerCase();
  const base = host === 'app.saplaya.org' ? '' : '/m';
  return <MarketShell base={base}>{children}</MarketShell>;
}
