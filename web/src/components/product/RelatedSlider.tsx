'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useReducedMotion } from 'framer-motion';
import type { StorefrontProduct } from '@/lib/storefront-contract';
import { ProductCard } from './ProductCard';

/** Related products that slide along on their own (paused on hover/focus or reduced motion), with arrows. */
export function RelatedSlider({ products, title = 'Related products' }: { products: StorefrontProduct[]; title?: string }) {
  const track = useRef<HTMLUListElement>(null);
  const reduce = useReducedMotion();
  const [paused, setPaused] = useState(false);

  const step = useCallback((direction: 1 | -1) => {
    const element = track.current;
    if (!element) return;
    const card = element.querySelector('li');
    const distance = (card?.getBoundingClientRect().width ?? 280) + 20;
    const atEnd = element.scrollLeft + element.clientWidth >= element.scrollWidth - 4;
    if (direction === 1 && atEnd) element.scrollTo({ left: 0, behavior: 'smooth' });
    else element.scrollBy({ left: direction * distance, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    if (reduce || paused || products.length < 2) return;
    const timer = window.setInterval(() => step(1), 4000);
    return () => window.clearInterval(timer);
  }, [reduce, paused, products.length, step]);

  if (!products.length) return null;

  return (
    <section aria-labelledby="related-title" className="mt-12">
      <div className="flex items-end justify-between gap-3">
        <h2 id="related-title" className="font-display text-2xl font-extrabold text-ink">{title}</h2>
        <div className="flex gap-2">
          <button type="button" onClick={() => step(-1)} aria-label="Previous products" className="grid h-10 w-10 place-items-center rounded-full border-2 border-line bg-white hover:border-leaf"><ChevronLeft size={18} aria-hidden /></button>
          <button type="button" onClick={() => step(1)} aria-label="Next products" className="grid h-10 w-10 place-items-center rounded-full border-2 border-line bg-white hover:border-leaf"><ChevronRight size={18} aria-hidden /></button>
        </div>
      </div>
      <ul
        ref={track}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        onTouchStart={() => setPaused(true)}
        className="mt-5 flex snap-x snap-mandatory gap-5 overflow-x-auto pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {products.map((product) => (
          <li key={product.id} className="w-[75%] shrink-0 snap-start sm:w-[45%] lg:w-[calc(25%-15px)]">
            <ProductCard product={product} sizes="(max-width: 639px) 75vw, (max-width: 1023px) 45vw, 25vw" />
          </li>
        ))}
      </ul>
    </section>
  );
}
