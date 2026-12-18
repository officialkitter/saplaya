import { MarketBrowser } from '@/components/web-app/MarketBrowser';
import { MARKET_LABEL } from '@/lib/market-brand';
import { marketPublicMetadata } from '@/lib/market-seo';
import { fetchStorefrontPage } from '@/lib/storefront-server';
import type { StorefrontPageData } from '@/lib/storefront-contract';

export const metadata = marketPublicMetadata({
  title: `${MARKET_LABEL.en} | Saplaya`,
  description: 'Shop fresh produce, grains and cooking essentials from Saplaya farms at retail or wholesale prices.',
  path: '/market',
});

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function MarketPage({ searchParams }: Props) {
  const params = await searchParams;
  const query = first(params.q)?.slice(0, 100) ?? '';
  const category = first(params.category)?.slice(0, 80) ?? '';
  const modeParam = first(params.mode);
  const mode = modeParam === 'wholesale' || modeParam === 'retail' || modeParam === 'mixed' ? modeParam : null;
  const product = first(params.product)?.slice(0, 80) ?? null;
  let initialData: StorefrontPageData | undefined;
  let initialError = false;
  try {
    initialData = await fetchStorefrontPage(40, 0, { query, category });
  } catch (error) {
    console.error('Could not render initial Market products:', error);
    initialError = true;
  }
  return (
    <MarketBrowser
      initialData={initialData}
      initialError={initialError}
      initialQuery={query}
      initialCategory={category}
      initialMode={mode}
      focusProductId={product}
    />
  );
}
