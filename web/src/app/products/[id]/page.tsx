import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Search } from 'lucide-react';
import { Footer } from '@/components/landing/Footer';
import { Nav } from '@/components/landing/Nav';
import { PublicPage } from '@/components/landing/PublicPage';
import { FeaturedProducts } from '@/components/product/FeaturedProducts';
import { ProductDetailView } from '@/components/product/ProductDetailView';
import { PromoBanner } from '@/components/product/PromoBanner';
import { RelatedSlider } from '@/components/product/RelatedSlider';
import { PageHero } from '@/components/ui/PageHero';
import { serializeJsonLd } from '@/lib/json-ld';
import { marketHref } from '@/lib/market-brand';
import {
  MIN_LINE_TOTAL_TZS,
  PACKAGES,
  PACKAGE_FEATURES,
  baseProductName,
  gradeLabel,
  packChoices,
  pickFeatured,
  siblingGrades,
  sizeAllowed,
  sizeOptions, labeledName, dimensionsOf, choiceLabel, drawerValue } from '@/lib/product-variants';
import { publicMetadata, SITE_URL } from '@/lib/seo';
import { catalogFacts, sellerLine, type StorefrontPageData, type StorefrontProduct } from '@/lib/storefront-contract';
import { isGrown } from '@/lib/product-card';
import {
  fetchStorefrontFamily,
  fetchStorefrontPage,
  fetchStorefrontProduct,
  StorefrontProductNotFoundError,
} from '@/lib/storefront-server';

export const revalidate = 300;

type ProductPageProps = { params: Promise<{ id: string }> };

function productTitle(name: string): string {
  const shortName = name.length > 29 ? `${name.slice(0, 28).trimEnd()}…` : name;
  return `${shortName} | Fresh Produce | Saplaya`;
}

function productDescription(name: string): string {
  const shortName = name.length > 55 ? `${name.slice(0, 52).trimEnd()}…` : name;
  return `Shop ${shortName} from Saplaya, a fresh produce delivery and wholesale marketplace. See retail and wholesale availability.`;
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { id } = await params;
  const pathname = `/products/${encodeURIComponent(id)}`;
  try {
    const product = await fetchStorefrontProduct(id);
    return publicMetadata({
      title: productTitle(labeledName(product)),
      description: productDescription(labeledName(product)),
      pathname,
      image: product.image_url ?? '/saplaya-icon.png',
      imageAlt: product.name,
    });
  } catch (error) {
    if (!(error instanceof StorefrontProductNotFoundError)) {
      console.error('Could not generate product metadata:', error);
    }
    return {
      title: 'Fresh produce | Saplaya',
      description: 'Browse fresh farm produce and pantry essentials on Saplaya.',
      alternates: { canonical: new URL(pathname, SITE_URL).toString() },
      robots: { index: false, follow: true },
    };
  }
}

const tzs = (value: number) => `TZS ${Math.round(value).toLocaleString('en')}`;

function harvestLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Dar_es_Salaam' });
}

/** Description built only from facts in the listing, so nothing is claimed that the farm did not record. */
/** Who the shopper is buying from, in words: a named market vendor, or Saplaya partner farms. */
function soldFrom(product: StorefrontProduct) {
  if (product.seller?.channel === 'market') return product.seller.name ? `${product.seller.name}${product.seller.market ? ` at ${product.seller.market}` : ''}` : 'a market vendor on Saplaya';
  return 'Saplaya partner farms';
}

function describe(product: StorefrontProduct) {
  const harvested = isGrown(product) ? harvestLabel(product.harvested_at) : null;
  const grade = gradeLabel(product.name);
  const smallest = sizeOptions(product.unit).find((size) => sizeAllowed(size.qty, product.retail_price));
  const premium = PACKAGES.premium.features.map((key) => PACKAGE_FEATURES.find((feature) => feature.key === key)?.label.toLocaleLowerCase()).filter(Boolean);
  return [
    `${labeledName(product)} is sold by the ${product.unit} from ${soldFrom(product)}${harvested ? ` and was harvested on ${harvested}` : ''}. ${product.stock.toLocaleString('en')} ${product.unit} is available right now.`,
    `Buy ${smallest ? `from ${smallest.label}` : 'small amounts'} for your kitchen, or buy in volume: wholesale pricing starts at ${Math.max(1, product.wholesale_min_qty)} ${product.unit}. Each order line starts from ${tzs(MIN_LINE_TOTAL_TZS)}.`,
    `Choose how it is packed. Essential is our standard packing at the normal price, Classic adds hand-sorting, a second quality check and a sturdy crate, and Premium includes everything: ${premium.join(', ')}.`,
    ...(grade ? [`This listing is Grade ${grade}. When other grades of the same produce are in stock you can switch between them above.`] : []),
  ];
}

function overviewRows(product: StorefrontProduct, grades: StorefrontProduct[]) {
  const harvested = isGrown(product) ? harvestLabel(product.harvested_at) : null;
  const smallest = packChoices(product).find((size) => sizeAllowed(size.qty, product.retail_price));
  const gradeList = grades.map((item) => gradeLabel(item.name)).filter(Boolean);
  return [
    { label: 'Category', value: product.category || 'Fresh produce' },
    ...(product.seller?.channel === 'market' ? [{ label: 'Sold by', value: (sellerLine(product.seller) ?? 'Sold by a market vendor').replace(/^Sold by /, '') }] : []),
    { label: 'Grade', value: product.variant?.grade ?? (gradeList.length ? gradeList.join(', ') : 'Standard') },
    ...(product.variant?.family ? [{ label: 'Family', value: [product.variant.family.name].filter(Boolean).join(' / ') }] : []),
    // Each option once, under its own heading: "A" under Grade, "Mtwara" under Origin.
    ...dimensionsOf([product]).flatMap(({ key, label }) => {
      if (key === 'grade') return [];
      const value = drawerValue(product, key);
      return value ? [{ label, value: choiceLabel(key, value) }] : [];
    }),
    ...(product.variant?.packs.length ? [{ label: 'Packs', value: product.variant.packs.map((pack) => pack.label).join(', ') }] : []),
    ...(product.variant?.min_order_qty ? [{ label: 'Minimum order', value: `${product.variant.min_order_qty} ${product.unit}` }] : []),
    { label: 'Sold per', value: product.unit },
    { label: 'Smallest pack', value: smallest?.label ?? `1 ${product.unit}` },
    { label: 'Retail price', value: `${tzs(product.retail_price)} / ${product.unit}` },
    { label: 'Wholesale price', value: `${tzs(product.wholesale_price)} / ${product.unit} from ${Math.max(1, product.wholesale_min_qty)} ${product.unit}` },
    { label: 'Packages', value: 'Essential, Classic, Premium' },
    { label: 'Available', value: `${product.stock.toLocaleString('en')} ${product.unit}` },
    ...(harvested ? [{ label: 'Harvested', value: harvested }] : []),
  ];
}

async function safePage(...args: Parameters<typeof fetchStorefrontPage>): Promise<StorefrontPageData | null> {
  try {
    return await fetchStorefrontPage(...args);
  } catch (error) {
    console.error('Could not load products for the product page:', error);
    return null;
  }
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { id } = await params;
  const pathname = `/products/${encodeURIComponent(id)}`;
  const marketLink = marketHref('/market');
  let product: StorefrontProduct;
  try {
    product = await fetchStorefrontProduct(id);
  } catch (error) {
    if (error instanceof StorefrontProductNotFoundError) notFound();
    console.error('Could not load storefront product detail:', error);
    return (
      <PublicPage
        pathname={pathname}
        title="Product details unavailable"
        description="Product details are temporarily unavailable. Browse the Market and try again."
        parents={[{ href: marketLink, label: 'Market' }]}
      >
        <p className="mx-auto max-w-7xl px-5 pb-16">
          <Link href={marketLink} className="font-bold text-leaf-deep underline">Browse the Market</Link>
        </p>
      </PublicPage>
    );
  }

  const familyId = product.variant?.family?.id;
  const [sameName, sameCategory, catalog, family] = await Promise.all([
    !familyId && gradeLabel(product.name) ? safePage(40, 0, { query: baseProductName(product.name) }) : Promise.resolve(null),
    product.category ? safePage(16, 0, { category: product.category }) : Promise.resolve(null),
    safePage(40, 0, {}),
    familyId ? fetchStorefrontFamily(familyId).catch((error) => { console.error('Could not load product family:', error); return null; }) : Promise.resolve(null),
  ]);

  // One listing per grade, best grade first; the current listing always represents its own grade.
  const seenGrades = new Set([gradeLabel(product.name)]);
  const otherGrades = siblingGrades(product, sameName?.items ?? []).filter((item) => {
    const grade = gradeLabel(item.name);
    if (seenGrades.has(grade)) return false;
    seenGrades.add(grade);
    return true;
  });
  // With a catalog family, every drawer is an option (this listing stands for its own drawer).
  const grades = family?.drawers.length
    ? [product, ...family.drawers.filter((drawer) => drawer.id !== product.id)]
    : [product, ...otherGrades].sort((a, b) => (gradeLabel(a.name) ?? 'Z').localeCompare(gradeLabel(b.name) ?? 'Z'));
  const gradeIds = new Set(grades.map((item) => item.id));
  const relatedPool = [...(sameCategory?.items ?? []), ...(catalog?.items ?? [])];
  const related = relatedPool
    .filter((item, index) => !gradeIds.has(item.id) && relatedPool.findIndex((other) => other.id === item.id) === index)
    .slice(0, 10);
  const featured = pickFeatured(catalog?.items ?? [], 4, product.id);
  const facts = catalogFacts(catalog ?? undefined);
  const categories = Object.entries(facts.counts).sort(([a], [b]) => a.localeCompare(b));
  const bannerProduct = featured.find((item) => item.image_url) ?? product;

  const productUrl = new URL(pathname, SITE_URL).toString();
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: labeledName(product),
    description: productDescription(labeledName(product)),
    image: product.image_url ? [product.image_url] : [`${SITE_URL}/saplaya-icon.png`],
    category: product.category,
    sku: product.id,
    offers: {
      '@type': 'Offer',
      url: productUrl,
      priceCurrency: 'TZS',
      price: product.retail_price,
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
    },
  };
  const breadcrumbData = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: 'Market', item: new URL(marketLink, SITE_URL).toString() },
      { '@type': 'ListItem', position: 3, name: labeledName(product), item: productUrl },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbData) }} />
      <Nav />
      <main>
        <PageHero
          title="Product Details"
          titleAs="p"
          image={product.image_url}
          crumbs={[{ href: '/', label: 'Home' }, { href: marketLink, label: 'Market' }, { label: product.name }]}
        />
        <div className="mx-auto grid max-w-[1400px] gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0">
            <ProductDetailView product={product} grades={grades} description={describe(product)} overview={overviewRows(product, grades)} />
            <RelatedSlider products={related} />
          </div>

          <aside className="space-y-6" aria-label="Browse the Market">
            <form action={marketLink} method="get" role="search" className="rounded-2xl border border-line bg-white p-4 shadow-soft">
              <label htmlFor="product-sidebar-search" className="text-sm font-extrabold text-ink">Search the Market</label>
              <div className="mt-2 flex overflow-hidden rounded-xl border border-line focus-within:border-leaf">
                <input id="product-sidebar-search" name="q" type="search" placeholder="Keywords" className="min-w-0 flex-1 px-3 py-2.5 text-sm outline-none" />
                <button type="submit" aria-label="Search" className="grid w-11 place-items-center bg-leaf text-white hover:bg-leaf-deep"><Search size={18} aria-hidden /></button>
              </div>
            </form>

            {categories.length > 0 && (
              <nav aria-label="Categories" className="rounded-2xl border border-line bg-white p-4 shadow-soft">
                <h2 className="text-sm font-extrabold text-ink">Categories</h2>
                <ul className="mt-2 divide-y divide-line">
                  {categories.map(([name, count]) => (
                    <li key={name}>
                      <Link
                        href={marketHref('/market', { category: name })}
                        aria-current={name === product.category ? 'true' : undefined}
                        className={`flex items-center justify-between py-2 text-sm font-semibold hover:text-leaf-deep ${name === product.category ? 'text-leaf-deep' : 'text-ink-soft'}`}
                      >
                        <span>{name}</span>
                        <span className="rounded-full bg-leaf-soft px-2 text-xs font-extrabold text-leaf-deep">{count}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            )}

            {featured.length > 0 && <FeaturedProducts products={featured} moreHref={marketLink} />}

            <PromoBanner
              image={bannerProduct.image_url}
              title={bannerProduct.category || 'Fresh today'}
              subtitle="Farm fresh, delivered to your door"
              href={marketHref('/market', { category: bannerProduct.category })}
            />
          </aside>
        </div>
      </main>
      <Footer />
    </>
  );
}
