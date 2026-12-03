import type { Metadata } from 'next';
import { ErrorFrame } from '@/components/ErrorFrame';

export const metadata: Metadata = { title: 'Page not found | Saplaya', robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <ErrorFrame
      kind="not-found"
      statusCode={404}
      title="We couldn’t find that page"
      description="The link may be out of date, or the page has moved. Search for what you need, or pick a place to start below."
    />
  );
}
