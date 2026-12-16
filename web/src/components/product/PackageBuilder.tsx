'use client';

import { Check, Crown, Lock, Package, PackageCheck } from 'lucide-react';
import {
  PACKAGES,
  PACKAGE_FEATURES,
  PACKAGE_LEVEL,
  packagedPrice,
  type PackageId,
} from '@/lib/product-variants';
import type { StorefrontProduct } from '@/lib/storefront-contract';

const LEVELS: PackageId[] = ['essential', 'classic', 'premium'];

/**
 * Colour code of each level, used on the level, on its badge and on every detail it brings:
 * Essential white with green, Classic green, Premium yellow.
 */
export const LEVEL_COLORS: Record<PackageId, { badge: string; mark: string; tag: string; card: string; bar: string }> = {
  essential: {
    badge: 'border-leaf bg-white text-leaf-deep',
    mark: 'border-2 border-leaf bg-white text-leaf-deep',
    tag: 'border border-leaf bg-white text-leaf-deep',
    card: 'border-leaf bg-white',
    bar: 'bg-white ring-2 ring-inset ring-leaf',
  },
  classic: {
    badge: 'border-leaf bg-leaf text-white',
    mark: 'bg-leaf text-white',
    tag: 'bg-leaf text-white',
    card: 'border-leaf bg-leaf-soft',
    bar: 'bg-leaf',
  },
  premium: {
    badge: 'border-sun bg-sun text-ink',
    mark: 'bg-sun text-ink',
    tag: 'bg-sun text-ink',
    card: 'border-sun bg-sun-soft',
    bar: 'bg-sun',
  },
};

const LEVEL_ICON = { essential: Package, classic: PackageCheck, premium: Crown } as const;

/** Essential in white and green, Classic in green, Premium in yellow: the platform colours. */
export function PackageLevelBadge({ level, size = 'md' }: { level: PackageId; size?: 'sm' | 'md' }) {
  const text = size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-3 py-1 text-xs';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border-2 font-extrabold uppercase tracking-wide ${LEVEL_COLORS[level].badge} ${text}`}>
      {level === 'premium' && <Crown size={size === 'sm' ? 11 : 13} aria-hidden />}
      {PACKAGES[level].label}
    </span>
  );
}

/**
 * Packaging chosen by level in one tap: the level brings in every detail it includes, and each
 * detail carries the colour of the level it belongs to. Shoppers see what a level adds in money,
 * never the percentage behind it.
 */
export function PackageBuilder({ product, basePrice, qty, value, onChange, formatPrice }: {
  product: StorefrontProduct;
  basePrice: number | null;
  qty: number;
  value: PackageId;
  onChange: (pkg: PackageId) => void;
  formatPrice: (tzs: number) => string;
}) {
  const lineAt = (pkg: PackageId) => (basePrice === null ? null : Math.round(packagedPrice(product, basePrice, pkg) * qty));
  const base = lineAt('essential');
  const chosen = PACKAGE_LEVEL[value];

  return (
    <section aria-labelledby="packaging-title" className="mt-6 rounded-2xl border-2 border-line bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="packaging-title" className="text-sm font-extrabold text-ink">Packaging</h2>
        <p className="text-xs font-semibold text-ink-soft">Choose a level. Everything in it is included.</p>
      </div>

      <div role="radiogroup" aria-label="Packaging level" className="mt-3 grid grid-cols-3 gap-2">
        {LEVELS.map((level) => {
          const active = level === value;
          const Icon = LEVEL_ICON[level];
          const total = lineAt(level);
          const extra = total === null || base === null ? null : total - base;
          const colors = LEVEL_COLORS[level];
          return (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(level)}
              className={`relative flex flex-col items-start overflow-hidden rounded-xl border-2 p-2.5 pt-3.5 text-left transition sm:p-3 sm:pt-4 ${active ? colors.card : 'border-line bg-white hover:border-leaf'}`}
            >
              <span className={`absolute inset-x-0 top-0 h-1.5 ${colors.bar}`} aria-hidden />
              <span className={`grid h-8 w-8 place-items-center rounded-full ${colors.mark}`}><Icon size={16} aria-hidden /></span>
              <span className="mt-1.5 text-sm font-extrabold text-ink">{PACKAGES[level].label}</span>
              <span className="hidden text-[11px] font-semibold leading-tight text-ink-soft sm:block">{PACKAGES[level].tagline}</span>
              <span className="mt-1 text-xs font-extrabold text-leaf-deep">
                {level === 'essential' ? 'Included' : extra === null ? 'Priced at checkout' : `+${formatPrice(extra)}`}
              </span>
              <span className="text-[11px] font-bold text-ink-mute">{PACKAGES[level].features.length} details</span>
              {active && <Check size={16} aria-hidden className="absolute right-2 top-3 text-leaf-deep" />}
            </button>
          );
        })}
      </div>

      <ul className="mt-4 grid gap-1.5 sm:grid-cols-2" aria-label={`${PACKAGES[value].label} packaging includes`}>
        {PACKAGE_FEATURES.map((feature) => {
          const included = PACKAGE_LEVEL[feature.level] <= chosen;
          const colors = LEVEL_COLORS[feature.level];
          return (
            <li key={feature.key} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition ${included ? 'bg-milk font-semibold text-ink' : 'text-ink-mute'}`}>
              <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full ${included ? colors.mark : 'bg-line text-ink-mute'}`}>
                {included ? <Check size={12} aria-hidden /> : <Lock size={10} aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">{feature.label}<span className="sr-only">{included ? ' (included)' : ` (in ${PACKAGES[feature.level].label})`}</span></span>
              <span aria-hidden className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${included ? colors.tag : 'border border-line text-ink-mute'}`}>
                {PACKAGES[feature.level].label}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
