import { headers } from 'next/headers';
import type { ComponentProps } from 'react';
import ErrorPageLayout from '@/components/error-layout';
import { Footer } from '@/components/landing/Footer';
import { Nav } from '@/components/landing/Nav';
import { MarketShell } from '@/components/web-app/MarketShell';
import { APP_HOST } from '@/lib/market-brand';

type Props = Omit<ComponentProps<typeof ErrorPageLayout>, 'variant' | 'onPrimaryAction'>;

/** Error page with the Market navigation on app.saplaya.org and the site navigation everywhere else. */
export async function ErrorFrame(props: Props) {
  const requestHeaders = await headers();
  const host = (requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host') ?? '').split(',')[0].trim().replace(/:\d+$/, '').toLowerCase();
  if (host === APP_HOST) {
    return (
      <MarketShell base="">
        <ErrorPageLayout {...props} variant="app" />
      </MarketShell>
    );
  }
  return (
    <div className="flex min-h-dvh flex-col bg-milk">
      <Nav />
      <ErrorPageLayout {...props} variant="site" />
      <Footer />
    </div>
  );
}
