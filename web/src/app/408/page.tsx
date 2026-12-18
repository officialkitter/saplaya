import type { Metadata } from 'next';
import { ErrorFrame } from '@/components/ErrorFrame';
import { STATUS_PAGES } from '@/lib/error-pages';

const page = STATUS_PAGES[408];

export const metadata: Metadata = { title: `${page.tab} | Saplaya`, robots: { index: false, follow: false } };

export default function Status408Page() {
  return <ErrorFrame statusCode={408} kind={page.kind} title={page.title} description={page.description} primaryHref={page.primaryHref} primaryLabel={page.primaryLabel} />;
}
