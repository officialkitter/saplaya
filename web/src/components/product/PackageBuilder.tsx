'use client';

import { Check, Crown, PackageCheck, Plus, Sparkles, X } from 'lucide-react';
import {
  PACKAGES,
  PACKAGE_FEATURES,
  PACKAGE_LEVEL,
  PACKAGE_STEPS,
  packagedPrice,
  type PackageId,
} from '@/lib/product-variants';
import type { StorefrontProduct } from '@/lib/storefront-contract';

const LEVELS: PackageId[] = ['essential', 'classic', 'premium'];

/** Essential in white and green, Classic in green, Premium in yellow: the platform colours. */
export function PackageLevelBadge({ level, size = 'md' }: { level: PackageId; size?: 'sm' | 'md' }) {
  const style = level === 'premium'
    ? 'border-sun bg-sun text-ink'
    : level === 'classic' ? 'border-leaf bg-leaf text-white' : 'border-leaf bg-white text-leaf-deep';
  const text = size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-3 py-1 text-xs';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border-2 font-extrabold uppercase tracking-wide ${style} ${text}`}>
      {level === 'premium' && <Crown size={size === 'sm' ? 11 : 13} aria-hidden />}
      {PACKAGES[level].label}
    </span>
  );
}

/**
 * Packaging built by adding upgrades: each one adds its price to the line and lifts the
 * level from Essential to Classic to Premium. Percentages stay with Saplaya staff.
 */
export function PackageBuilder({ product, basePrice, qty, value, onChange, formatPrice }: {
  product: StorefrontProduct;
  basePrice: number | null;
  qty: number;
  value: PackageId;
  onChange: (pkg: PackageId) => void;
  formatPrice: (tzs: number) => string;
}) {
  const level = PACKAGE_LEVEL[value];
  const included = PACKAGE_FEATURES.filter((feature) => (PACKAGES.essential.features as readonly string[]).includes(feature.key));
  const lineAt = (pkg: PackageId) => (basePrice === null ? null : Math.round(packagedPrice(product, basePrice, pkg) * qty));

  return (
    <section aria-labelledby="packaging-title" className="mt-6 rounded-2xl border-2 border-line bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="packaging-title" className="text-sm font-extrabold text-ink">Packaging</h2>
        <PackageLevelBadge level={value} />
      </div>

      <ol className="mt-3 grid grid-cols-3 gap-1.5" aria-label={`Packaging level: ${PACKAGES[value].label}`}>
        {LEVELS.map((id, index) => {
          const reached = index <= level;
          const fill = !reached ? 'bg-line' : value === 'premium' ? 'bg-sun' : 'bg-leaf';
          return (
            <li key={id} className="text-center">
              <span className={`block h-2 rounded-full transition-colors ${fill}`} aria-hidden />
              <span className={`mt-1 block text-[11px] font-extrabold ${reached ? 'text-ink' : 'text-ink-mute'}`}>{PACKAGES[id].label}</span>
            </li>
          );
        })}
      </ol>

      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-ink-soft">
        <span className="font-extrabold text-ink">Always included:</span>
        {included.map((feature) => (
          <span key={feature.key} className="inline-flex items-center gap-1"><Check size={13} aria-hidden className="text-leaf" />{feature.label}</span>
        ))}
      </p>

      <ul className="mt-3 space-y-2">
        {PACKAGE_STEPS.map((step, index) => {
          const added = level >= PACKAGE_LEVEL[step.level];
          const previous: PackageId = index === 0 ? 'essential' : PACKAGE_STEPS[index - 1].level;
          // What this upgrade adds to the line from the level the shopper has now.
          const from = lineAt(value);
          const to = lineAt(step.level);
          const extra = added || from === null || to === null ? null : Math.max(0, to - from);
          const Icon = step.level === 'premium' ? Sparkles : PackageCheck;
          const tone = step.level === 'premium' ? 'border-sun bg-sun-soft' : 'border-leaf bg-leaf-soft';
          return (
            <li key={step.level} className={`flex items-center gap-3 rounded-xl border-2 p-3 transition ${added ? tone : 'border-line bg-white'}`}>
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${step.level === 'premium' ? 'bg-sun text-ink' : 'bg-leaf text-white'}`}>
                <Icon size={18} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-ink">{step.title}</span>
                <span className="block text-xs text-ink-soft">{step.detail}</span>
                {!added && index > 0 && level < PACKAGE_LEVEL[previous] && (
                  <span className="block text-[11px] font-bold text-ink-mute">Adds the step above too</span>
                )}
              </span>
              {added ? (
                <button
                  type="button"
                  onClick={() => onChange(previous)}
                  aria-label={`Remove ${step.title}`}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full border-2 border-leaf bg-white px-3 text-xs font-extrabold text-leaf-deep hover:bg-leaf-soft"
                >
                  <Check size={14} aria-hidden /> Added <X size={13} aria-hidden className="text-ink-mute" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onChange(step.level)}
                  className={`inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-extrabold transition ${step.level === 'premium' ? 'bg-sun text-ink hover:brightness-95' : 'bg-leaf text-white hover:bg-leaf-deep'}`}
                >
                  <Plus size={14} aria-hidden /> {extra === null ? 'Add' : `Add ${formatPrice(extra)}`}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
