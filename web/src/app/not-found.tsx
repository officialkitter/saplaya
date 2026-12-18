import type { Metadata } from 'next';
import { ErrorFrame } from '@/components/ErrorFrame';
import { STATUS_PAGES } from '@/lib/error-pages';

export const metadata: Metadata = { title: 'Page not found | Saplaya', robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <ErrorFrame
      kind="not-found"
      statusCode={404}
      title={STATUS_PAGES[404].title}
      description={STATUS_PAGES[404].description}
    />
  );
}
