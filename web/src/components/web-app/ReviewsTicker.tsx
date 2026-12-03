'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MessageSquareQuote } from 'lucide-react';
import { Stars } from '@/components/product/Stars';

export type RecentReview = {
  id: string;
  product_id: string;
  product_name: string;
  author_name: string;
  rating: number;
  body: string;
  created_at: string;
};

function isRecentReview(value: unknown): value is RecentReview {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' && typeof row.product_id === 'string' && typeof row.author_name === 'string'
    && typeof row.rating === 'number' && typeof row.body === 'string';
}

/** Recent customer reviews drifting across the market. Renders nothing until there are reviews to show. */
export function ReviewsTicker() {
  const [reviews, setReviews] = useState<RecentReview[]>([]);

  useEffect(() => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
    if (!apiUrl) return;
    const controller = new AbortController();
    fetch(`${apiUrl}/reviews/recent`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { reviews?: unknown } | null) => {
        if (Array.isArray(body?.reviews)) setReviews(body.reviews.filter(isRecentReview));
      })
      .catch(() => { /* Reviews are decoration; the market works without them. */ });
    return () => controller.abort();
  }, []);

  if (!reviews.length) return null;
  // Duplicate the list so the -50% marquee loops seamlessly.
  const loop = [...reviews, ...reviews];

  return (
    <section aria-label="What customers say" className="group relative mt-6 overflow-hidden rounded-2xl border border-line bg-white py-3">
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-10 w-12 bg-gradient-to-r from-white to-transparent" />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-white to-transparent" />
      <ul
        className="flex w-max animate-marquee gap-4 px-4 group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused]"
        style={{ animationDuration: `${Math.max(30, reviews.length * 8)}s` }}
      >
        {loop.map((review, index) => (
          <li key={`${review.id}-${index}`} aria-hidden={index >= reviews.length || undefined} className="w-72 shrink-0">
            <Link
              href={`/products/${encodeURIComponent(review.product_id)}#reviews`}
              tabIndex={index >= reviews.length ? -1 : undefined}
              className="flex h-full gap-3 rounded-xl bg-leaf-soft/60 p-3 transition hover:bg-leaf-soft"
            >
              <MessageSquareQuote size={20} aria-hidden className="mt-0.5 shrink-0 text-leaf-deep" />
              <span className="min-w-0">
                <span className="flex items-center gap-2">
                  <Stars value={review.rating} size={12} />
                  <span className="truncate text-xs font-extrabold text-ink">{review.author_name}</span>
                </span>
                <span className="mt-1 line-clamp-2 text-sm text-ink-soft">{review.body}</span>
                {review.product_name && <span className="mt-1 block truncate text-xs font-bold text-leaf-deep">{review.product_name}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
