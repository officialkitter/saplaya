import type { Metadata } from 'next';
import ErrorPageLayout from '@/components/error-layout';

export const metadata: Metadata = { title: 'Page not found', robots: { index: false, follow: false } };

/** 404 inside the Market app: rendered within the Market layout, so the Market navigation stays. */
export default function MarketNotFound() {
  return (
    <ErrorPageLayout
      kind="not-found"
      variant="app"
      statusCode={404}
      title="We couldn’t find that page"
      description="It may have moved, or the link is out of date. Search the Market or pick a tab below."
    />
  );
}
