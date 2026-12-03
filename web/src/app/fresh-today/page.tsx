import { permanentRedirect } from 'next/navigation';
import { marketHref } from '@/lib/market-brand';

type FreshTodayPageProps = {
  searchParams: Promise<{ q?: string | string[]; category?: string | string[] }>;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** "Fresh today" was replaced by the Market. Old links and bookmarks land there with their search kept. */
export default async function FreshTodayPage({ searchParams }: FreshTodayPageProps) {
  const params = await searchParams;
  permanentRedirect(marketHref('/market', {
    q: first(params.q)?.slice(0, 100),
    category: first(params.category)?.slice(0, 80),
  }));
}
