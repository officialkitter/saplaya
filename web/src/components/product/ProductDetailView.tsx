'use client';

import { useCallback, useState } from 'react';
import { SmartImage } from '@/components/ui/SmartImage';
import type { StorefrontProduct } from '@/lib/storefront-contract';
import { ProductFeedback } from './ProductFeedback';
import { ProductPurchase } from './ProductPurchase';

/** Photo and buying panel side by side, then the information tabs and questions. */
export function ProductDetailView({ product, grades, description, overview }: {
  product: StorefrontProduct;
  grades: StorefrontProduct[];
  description: string[];
  overview: { label: string; value: string }[];
}) {
  const [rating, setRating] = useState<{ average: number; count: number } | null>(null);
  const onSummary = useCallback((summary: { average: number; count: number }) => setRating({ average: summary.average, count: summary.count }), []);

  return (
    <div className="space-y-8">
      <div className="grid gap-6 xl:grid-cols-2 xl:items-start">
        <div className="overflow-hidden rounded-3xl border border-line bg-white shadow-soft xl:sticky xl:top-28">
          <SmartImage
            src={product.image_url ?? undefined}
            alt={product.name}
            priority
            sizes="(max-width: 1279px) 100vw, 40vw"
            className="aspect-square w-full text-6xl"
          />
        </div>
        <ProductPurchase product={product} grades={grades} rating={rating} />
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
