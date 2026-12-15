import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PublicPage } from '@/components/landing/PublicPage';
import { FamilyDrawers } from '@/components/product/FamilyDrawers';
import { marketHref } from '@/lib/market-brand';
import { publicMetadata } from '@/lib/seo';
import { fetchStorefrontFamily, type StorefrontFamily } from '@/lib/storefront-server';

export const revalidate = 120;

type FamilyPageProps = { params: Promise<{ id: string }> };

async function loadFamily(id: string): Promise<StorefrontFamily | null | 'error'> {
  try {
    return await fetchStorefrontFamily(id);
  } catch (error) {
    console.error('Could not load product family:', error);
    return 'error';
  }
}

function familyTitle(family: StorefrontFamily['family']) {
  return family.local_name ? `${family.name} / ${family.local_name}` : family.name;
}

export async function generateMetadata({ params }: FamilyPageProps): Promise<Metadata> {
  const { id } = await params;
  const result = await loadFamily(id);
  const pathname = `/products/family/${encodeURIComponent(id)}`;
  if (!result || result === 'error') return { title: 'Fresh produce | Saplaya', robots: { index: false, follow: true } };
  return publicMetadata({
    title: `${familyTitle(result.family)} | Saplaya`,
    description: `Compare every ${result.family.name.toLocaleLowerCase('en')} option on Saplaya by variety, grade, class and origin.`,
    pathname,
    image: result.family.image_url ?? result.drawers.find((drawer) => drawer.image_url)?.image_url ?? '/saplaya-icon.png',
    imageAlt: result.family.name,
  });
}

/** The cabinet: one product (e.g. Apple / Tufaha) and every option in stock. */
export default async function FamilyPage({ params }: FamilyPageProps) {
  const { id } = await params;
  const pathname = `/products/family/${encodeURIComponent(id)}`;
  const marketLink = marketHref('/market');
  const result = await loadFamily(id);
  if (result === null) notFound();
  if (result === 'error') {
    return (
      <PublicPage pathname={pathname} title="Product unavailable" description="This product is temporarily unavailable." parents={[{ href: marketLink, label: 'Market' }]}>
        <p className="mx-auto max-w-7xl px-5 pb-16"><Link href={marketLink} className="font-bold text-leaf-deep underline">Browse the Market</Link></p>
      </PublicPage>
    );
  }
  const { family, drawers } = result;
  return (
    <PublicPage
      pathname={pathname}
      title={familyTitle(family)}
      description={family.description ?? `Every ${family.name.toLocaleLowerCase('en')} option available today.`}
      parents={[{ href: marketLink, label: 'Market' }]}
    >
      <div className="mx-auto max-w-[1200px] px-4 pb-16 sm:px-6">
        {drawers.length === 0 ? (
          <p className="rounded-3xl border border-line bg-white p-8 text-center font-bold text-ink">
            No {family.name.toLocaleLowerCase('en')} is in stock right now. <Link href={marketLink} className="text-leaf-deep underline">Browse the Market</Link>
          </p>
        ) : (
          <FamilyDrawers drawers={drawers} />
        )}
      </div>
    </PublicPage>
  );
}
