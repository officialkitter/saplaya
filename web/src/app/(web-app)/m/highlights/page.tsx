import { HighlightsView } from '@/components/highlights/HighlightsView';
import { parseHighlights, type HighlightsData } from '@/lib/highlights';
import { marketPublicMetadata } from '@/lib/market-seo';

export const metadata = marketPublicMetadata({
  title: 'Highlights | Saplaya',
  description: 'Recommended staples, specials, ready-made combos, trending products and budget basics from Saplaya farms.',
  path: '/highlights',
});

async function initialHighlights(): Promise<HighlightsData | null> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!apiUrl) return null;
  try {
    const response = await fetch(`${apiUrl}/highlights`, { next: { revalidate: 60 } });
    return response.ok ? parseHighlights(await response.json()) : null;
  } catch (error) {
    console.error('Could not render initial highlights:', error);
    return null;
  }
}

export default async function HighlightsPage() {
  return <HighlightsView initialData={await initialHighlights()} />;
}
