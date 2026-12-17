'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useCallback, useMemo, useState } from 'react';
import { SmartImage } from '@/components/ui/SmartImage';
import { drawerTitle, labeledName, type PackageId } from '@/lib/product-variants';
import type { StorefrontProduct } from '@/lib/storefront-contract';
import { ProductFeedback } from './ProductFeedback';
import { ProductPurchase } from './ProductPurchase';

/**
 * Photo and buying panel side by side, then the information tabs and questions.
 *
 * Choosing an option (colour, type, grade...) switches the product in place, the way a
 * clothing shop switches colour: the photo, price, stock and details change at once, the
 * address updates so the choice can be shared, and the chosen packaging level is kept.
 */
export function ProductDetailView({ product, grades, description, overview }: {
  product: StorefrontProduct;
  grades: StorefrontProduct[];
  description: string[];
  overview: { label: string; value: string }[];
}) {
  const [rating, setRating] = useState<{ average: number; count: number } | null>(null);
  const onSummary = useCallback((summary: { average: number; count: number }) => setRating({ average: summary.average, count: summary.count }), []);
  const [activeId, setActiveId] = useState(product.id);
  const [pkg, setPkg] = useState<PackageId>('essential');
  const reduceMotion = useReducedMotion();
  const active = grades.find((option) => option.id === activeId) ?? product;

  const select = useCallback((id: string) => {
    if (!grades.some((option) => option.id === id)) return;
    setActiveId(id);
    window.history.replaceState(null, '', `/products/${encodeURIComponent(id)}`);
  }, [grades]);

  // One thumbnail per distinct option photo, so shoppers can also pick by picture.
  const gallery = useMemo(() => {
    const seen = new Set<string>();
    return grades.flatMap((option) => {
      if (!option.image_url || seen.has(option.image_url)) return [];
      seen.add(option.image_url);
      return [{ id: option.id, image: option.image_url, label: drawerTitle(option, grades) || labeledName(option) }];
    });
  }, [grades]);
  const activeTitle = grades.length > 1 ? drawerTitle(active, grades) : '';

  return (
    <div className="space-y-8">
      <div className="grid gap-6 xl:grid-cols-2 xl:items-start">
        <div className="xl:sticky xl:top-28">
          <div className="relative aspect-square overflow-hidden rounded-3xl border border-line bg-white shadow-soft">
            <AnimatePresence initial={false}>
              <motion.div
                key={active.image_url ?? `none-${active.id}`}
                className="absolute inset-0"
                initial={{ opacity: 0, scale: reduceMotion ? 1 : 1.03 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.3, ease: 'easeOut' }}
              >
                <SmartImage
                  src={active.image_url ?? undefined}
                  alt={labeledName(active)}
                  priority
                  sizes="(max-width: 1279px) 100vw, 40vw"
                  className="absolute inset-0 h-full w-full text-6xl"
                />
              </motion.div>
            </AnimatePresence>
            {activeTitle && (
              <p className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[calc(100%-1.5rem)] truncate rounded-full bg-white/95 px-3.5 py-1.5 text-sm font-extrabold text-ink shadow-soft backdrop-blur" aria-live="polite">
                {activeTitle}
              </p>
            )}
          </div>
          {gallery.length > 1 && (
            <div role="group" aria-label="Option photos" className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {gallery.map((item) => {
                const current = item.image === active.image_url;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => select(item.id)}
                    aria-pressed={current}
                    aria-label={`Show ${item.label}`}
                    title={item.label}
                    className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border-2 bg-white transition sm:h-20 sm:w-20 ${current ? 'border-leaf ring-2 ring-leaf/30' : 'border-line hover:border-leaf'}`}
                  >
                    <SmartImage src={item.image} alt="" sizes="80px" className="absolute inset-0 h-full w-full" />
                  </button>
                );
              })}
            </div>
          )}
          {active.image_credit && (
            <p className="mt-2 text-xs text-ink-mute">
              Photo:{' '}
              <a href={active.image_credit.page_url} target="_blank" rel="noopener noreferrer nofollow" className="underline hover:text-leaf-deep">
                {active.image_credit.author || active.image_credit.title || 'source'}
              </a>
              {', '}
              {active.image_credit.license_url
                ? <a href={active.image_credit.license_url} target="_blank" rel="noopener noreferrer nofollow" className="underline hover:text-leaf-deep">{active.image_credit.license}</a>
                : active.image_credit.license}
              {' · '}{active.image_credit.source}
            </p>
          )}
        </div>
        <ProductPurchase key={active.id} product={active} grades={grades} rating={rating} onSelect={select} pkg={pkg} onPkgChange={setPkg} />
      </div>
      <ProductFeedback
        productId={product.id}
        productName={product.name}
        description={description}
        overview={overview}
        onSummary={onSummary}
      />
    </div>
  );
}
