'use client';

import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useGlobalMarket } from '@/lib/global-market';
import { harvestedWithinDay } from '@/lib/product-card';
import { drawerDimensions, drawerTitle, drawerValue, drawerValueLabel, type DrawerDimension } from '@/lib/product-variants';
import type { StorefrontProduct } from '@/lib/storefront-contract';
import { ColorDot } from './ColorDot';
import { ProductCard } from './ProductCard';

/** Every drawer of a cabinet, narrowed by its options (variety, class, grade, origin…). */
export function FamilyDrawers({ drawers }: { drawers: StorefrontProduct[] }) {
  const { formatPrice } = useGlobalMarket();
  const dimensions = useMemo(() => drawerDimensions(drawers), [drawers]);
  const [chosen, setChosen] = useState<Partial<Record<DrawerDimension, string>>>({});
  const [now] = useState(() => Date.now());
  const shown = drawers.filter((drawer) => Object.entries(chosen).every(([key, value]) => drawerValue(drawer, key as DrawerDimension) === value));
  const filtered = Object.keys(chosen).length > 0;
  const cheapest = shown.reduce<StorefrontProduct | null>((best, drawer) => (!best || drawer.retail_price < best.retail_price ? drawer : best), null);

  return (
    <div>
      {dimensions.length > 0 && (
        <div className="space-y-4 rounded-3xl border border-line bg-white p-5 shadow-soft">
          {dimensions.map((dimension) => (
            <fieldset key={dimension.key}>
              <legend className="text-sm font-extrabold text-ink">{dimension.label}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {dimension.values.map((value) => {
                  const active = chosen[dimension.key] === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setChosen((current) => {
                        const next = { ...current };
                        if (active) delete next[dimension.key]; else next[dimension.key] = value;
                        return next;
                      })}
                      className={`inline-flex min-h-10 items-center rounded-full border-2 px-4 text-sm font-extrabold transition ${active ? 'border-leaf bg-leaf text-white' : 'border-line bg-white text-ink hover:border-leaf'}`}
                    >
                      {dimension.key === 'color' && <ColorDot color={value} />}{drawerValueLabel(dimension.key, value)}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
          {filtered && (
            <button type="button" onClick={() => setChosen({})} className="inline-flex min-h-10 items-center gap-1 text-sm font-bold text-leaf-deep underline">
              <X size={14} aria-hidden /> Show all options
            </button>
          )}
        </div>
      )}

      <p className="mt-6 text-sm font-semibold text-ink-soft" aria-live="polite">
        {shown.length} {shown.length === 1 ? 'option' : 'options'}{cheapest ? ` · from ${formatPrice(cheapest.retail_price)} / ${cheapest.unit}` : ''}
      </p>
      {shown.length === 0 ? (
        <p className="mt-4 rounded-3xl border border-line bg-white p-8 text-center font-bold text-ink">No option matches all of these choices.</p>
      ) : (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-3" aria-label="Options">
          {shown.map((drawer, index) => (
            <li key={drawer.id} className="space-y-2">
              <ProductCard product={drawer} fresh={harvestedWithinDay(drawer, now)} priority={index < 3} sizes="(max-width: 1279px) 50vw, 30vw" />
              <p className="px-1 text-sm">
                <span className="flex items-center font-extrabold text-ink"><ColorDot color={drawer.variant?.color} />{drawerTitle(drawer, drawers) || drawer.variant?.label || `per ${drawer.unit}`}</span>
                <span className="font-semibold text-ink-soft">{formatPrice(drawer.retail_price)} / {drawer.unit}</span>
                {drawer.variant?.min_order_qty ? <span className="block text-xs font-bold text-ink-mute">Minimum {drawer.variant.min_order_qty} {drawer.unit}</span> : null}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
