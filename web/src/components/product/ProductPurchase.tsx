'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Leaf, Minus, Plus, ShoppingBasket } from 'lucide-react';
import { useStorefrontCart } from '@/lib/cart';
import { useGlobalMarket } from '@/lib/global-market';
import { marketHref } from '@/lib/market-brand';
import {
  MIN_LINE_TOTAL_TZS,
  PACKAGES,
  choiceLabel,
  drawerDimensions,
  drawerFor,
  optionValue,
  sharedDetails,
  minimumQty,
  packChoices,
  packagedPrice,
  productGrade,
  sizeAllowed,
  type PackageId, optionLabel, quantityLabel } from '@/lib/product-variants';
import type { StorefrontProduct } from '@/lib/storefront-contract';
import { volumePrice, volumeTheme, volumeTier } from '@/lib/volume';
import { SmartImage } from '@/components/ui/SmartImage';
import { ColorDot } from './ColorDot';
import { PackageBuilder, PackageLevelBadge } from './PackageBuilder';
import { Stars } from './Stars';

function formatQty(qty: number) {
  return Number.isInteger(qty) ? String(qty) : qty.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * The product page's buying panel, kept as simple as the mobile app: pick a grade, a size,
 * a package and how many, then one "Add to basket" button that stays on screen.
 * Prices shown here are a guide; the checkout quote from the server is what is charged.
 */
const chipBase = 'inline-flex min-h-10 items-center gap-2 rounded-full border-2 text-sm font-extrabold transition';

export function ProductPurchase({ product, grades, rating, onSelect, pkg: pkgProp, onPkgChange }: {
  product: StorefrontProduct;
  /**
   * Every listing of this product including this one: the drawers of its family when the
   * catalog has one, else one listing per grade (sorted A to C).
   */
  grades: StorefrontProduct[];
  rating?: { average: number; count: number } | null;
  /** Switch to another option in place; without it, options are links to their own pages. */
  onSelect?: (id: string) => void;
  /** The packaging level, kept by the page while the shopper switches options. */
  pkg?: PackageId;
  onPkgChange?: (pkg: PackageId) => void;
}) {
  const { add, lines, preferredMode, setQuantity } = useStorefrontCart();
  const { formatPrice } = useGlobalMarket();
  const sizes = useMemo(() => packChoices(product), [product]);
  const minimum = minimumQty(product);
  const retail = volumePrice(product, 1, 'retail');
  // Open on one kilo, litre or piece when it can be bought; else the first size that can.
  const firstAllowed = sizes.find((size) => size.qty === 1 && sizeAllowed(1, retail) && size.qty <= product.stock && size.qty >= minimum)
    ?? sizes.find((size) => sizeAllowed(size.qty, retail) && size.qty <= product.stock && size.qty >= minimum)
    ?? sizes.find((size) => sizeAllowed(size.qty, retail) && size.qty <= product.stock) ?? sizes[0];
  const [size, setSize] = useState(firstAllowed.qty);
  // Start at the minimum order when the chosen pack is smaller than it.
  const [packs, setPacks] = useState(() => (minimum > firstAllowed.qty ? Math.ceil(minimum / firstAllowed.qty) : 1));
  const family = product.variant?.family ?? null;
  const dimensions = useMemo(() => (family ? drawerDimensions(grades) : []), [family, grades]);
  const details = useMemo(() => sharedDetails(product, family ? grades : [product]), [family, grades, product]);
  const [ownPkg, setOwnPkg] = useState<PackageId>('essential');
  const pkg = pkgProp ?? ownPkg;
  const setPkg = onPkgChange ?? setOwnPkg;
  const [added, setAdded] = useState<number | null>(null);

  const totalQty = Math.round(size * packs * 1000) / 1000;
  const tier = volumeTier(product, totalQty, preferredMode);
  const basePrice = volumePrice(product, totalQty, preferredMode);
  const unitPrice = basePrice === null ? null : packagedPrice(product, basePrice, pkg);
  const lineTotal = unitPrice === null ? null : Math.round(unitPrice * totalQty);
  const theme = volumeTheme(tier);
  const inBasket = lines.find((line) => line.product.id === product.id);
  const overStock = totalQty > product.stock;
  const tooSmall = lineTotal !== null && lineTotal < MIN_LINE_TOTAL_TZS;
  const belowMinimum = minimum > 0 && totalQty + 1e-9 < minimum;
  const grade = productGrade(product);

  const addToBasket = () => {
    if (overStock || tooSmall || belowMinimum || product.stock < 1) return;
    add(product, { qty: totalQty, pkg });
    setAdded(Date.now());
  };

  return (
    <div className="rounded-3xl border border-line bg-white p-5 shadow-soft sm:p-7">
      <Link href={marketHref('/market', { category: product.category })} className="text-sm font-extrabold uppercase tracking-wide text-leaf-deep hover:underline">
        {product.category}
      </Link>
      <h1 className="mt-1 font-display text-2xl font-extrabold text-ink sm:text-3xl">{product.name}</h1>
      {optionLabel(product) && dimensions.length === 0 && (
        <p className="mt-1 flex items-center text-base font-bold text-ink-soft">
          <ColorDot color={product.variant?.color} />{optionLabel(product)}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        {rating && rating.count > 0 ? (
          <a href="#reviews" className="inline-flex items-center gap-2 font-bold text-ink-soft hover:text-leaf-deep">
            <Stars value={rating.average} size={16} />
            {rating.average.toFixed(1)} ({rating.count} {rating.count === 1 ? 'review' : 'reviews'})
          </a>
        ) : (
          <a href="#reviews" className="font-bold text-ink-soft hover:text-leaf-deep">Be the first to review</a>
        )}
        <span className="inline-flex items-center gap-1 font-bold text-leaf-deep">
          <Leaf size={14} aria-hidden /> {product.stock.toLocaleString('en')} {product.unit} available
        </span>
      </div>

      <p className="mt-4 font-display text-3xl font-extrabold" style={{ color: theme.accent }}>
        {unitPrice === null ? 'Price at checkout' : formatPrice(unitPrice)}
        <span className="ml-1 font-sans text-base font-semibold text-ink-mute">/ {product.unit}</span>
      </p>
      <p className="flex items-center gap-2 text-xs font-bold text-ink-mute">{theme.label} price {pkg !== 'essential' && <PackageLevelBadge level={pkg} size="sm" />}</p>
      {minimum > 0 && (
        <p className="mt-2 flex flex-wrap gap-2 text-xs font-extrabold">
          {minimum > 0 && <span className="rounded-full bg-sun-soft px-3 py-1 text-ink">Minimum order {formatQty(minimum)} {product.unit}</span>}
        </p>
      )}

      {(dimensions.length > 0 || (!family && grades.length > 1)) && (
        <section aria-labelledby="options-title" className="mt-6 rounded-2xl border-2 border-line bg-white p-4">
          <h2 id="options-title" className="text-sm font-extrabold text-ink">Choose your options</h2>
          <div className="mt-1 divide-y divide-line">
            {dimensions.map((dimension) => {
              const currentValue = optionValue(product, dimension.key);
              const targets = new Map(dimension.values.map((value) => [value, drawerFor(grades, product, dimension.key, value)]));
              // Like a clothing shop: when each choice has its own photo, the chip shows it.
              const photos = dimension.key !== 'color' && [...targets.values()].every((target) => target?.image_url)
                && new Set([...targets.values()].map((target) => target?.image_url)).size === targets.size;
              return (
                <fieldset key={dimension.key} className="grid gap-2 py-3 sm:grid-cols-[7rem_1fr] sm:items-center">
                  <legend className="sr-only">{dimension.label}</legend>
                  <span aria-hidden className="text-xs font-extrabold uppercase tracking-wide text-ink-mute">{dimension.label}</span>
                  <div className="flex flex-wrap gap-2">
                    {dimension.values.map((value) => {
                      const target = targets.get(value);
                      const label = choiceLabel(dimension.key, value);
                      const current = value === currentValue;
                      const lead = dimension.key === 'color'
                        ? <ColorDot color={value} />
                        : photos && target?.image_url
                          ? <span aria-hidden className="relative -ml-2.5 h-7 w-7 shrink-0 overflow-hidden rounded-full ring-2 ring-white"><SmartImage src={target.image_url} alt="" sizes="28px" className="absolute inset-0 h-full w-full" /></span>
                          : null;
                      const look = `${chipBase} ${lead && photos ? 'pl-3 pr-4' : 'px-4'} ${current ? 'border-leaf bg-leaf text-white' : 'border-line bg-white text-ink hover:border-leaf hover:bg-leaf-soft'}`;
                      if (!target) return null;
                      if (onSelect) {
                        return (
                          <button key={value} type="button" aria-pressed={current} aria-label={`${dimension.label}: ${label}`} onClick={() => { if (!current) onSelect(target.id); }} className={look}>
                            {lead}{label}
                          </button>
                        );
                      }
                      return current
                        ? <span key={value} aria-current="true" className={look}>{lead}{label}</span>
                        : <Link key={value} href={`/products/${encodeURIComponent(target.id)}`} aria-label={`${dimension.label}: ${label}`} className={look}>{lead}{label}</Link>;
                    })}
                  </div>
                </fieldset>
              );
            })}
            {!family && grades.length > 1 && (
              <fieldset className="grid gap-2 py-3 sm:grid-cols-[7rem_1fr] sm:items-center">
                <legend className="sr-only">Grade</legend>
                <span aria-hidden className="text-xs font-extrabold uppercase tracking-wide text-ink-mute">Grade</span>
                <div className="flex flex-wrap gap-2">
                  {grades.map((option) => {
                    const label = productGrade(option) ?? 'Standard';
                    const current = option.id === product.id;
                    const look = `${chipBase} px-4 ${current ? 'border-leaf bg-leaf text-white' : 'border-line bg-white text-ink hover:border-leaf'}`;
                    if (onSelect) {
                      return <button key={option.id} type="button" aria-pressed={current} aria-label={`Grade ${label}`} onClick={() => { if (!current) onSelect(option.id); }} className={look}>{label}</button>;
                    }
                    return current
                      ? <span key={option.id} aria-current="true" className={look}>{label}</span>
                      : <Link key={option.id} href={`/products/${encodeURIComponent(option.id)}`} aria-label={`Grade ${label}`} className={look}>{label}</Link>;
                  })}
                </div>
              </fieldset>
            )}
          </div>
          {product.variant?.family && grades.length > 1 && (
            <Link href={`/products/family/${encodeURIComponent(product.variant.family.id)}`} className="mt-2 inline-block text-sm font-bold text-leaf-deep underline">
              Compare all {grades.length} options side by side
            </Link>
          )}
        </section>
      )}

      {details.length > 0 && (
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {details.map((detail) => (
            <div key={detail.key} className="rounded-xl bg-milk px-3 py-2">
              <dt className="text-[11px] font-extrabold uppercase tracking-wide text-ink-mute">{detail.label}</dt>
              <dd className="flex items-center text-sm font-extrabold text-ink">{detail.key === 'color' && <ColorDot color={detail.value} />}{detail.text}</dd>
            </div>
          ))}
        </dl>
      )}

      <fieldset className="mt-6">
        <legend className="text-sm font-extrabold text-ink">{product.variant?.packs.length ? 'Pack' : 'Size'}</legend>
        <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {sizes.map((option) => {
            const allowed = sizeAllowed(option.qty, retail) && option.qty <= product.stock;
            const active = option.qty === size;
            return (
              <button
                key={option.qty}
                type="button"
                disabled={!allowed}
                aria-pressed={active}
                onClick={() => setSize(option.qty)}
                title={allowed ? undefined : `Packs start from ${formatPrice(MIN_LINE_TOTAL_TZS)}`}
                className={`min-h-11 rounded-xl border-2 px-2 text-sm font-extrabold transition ${active ? 'border-leaf bg-leaf-soft text-leaf-deep' : 'border-line bg-white text-ink hover:border-leaf'} disabled:cursor-not-allowed disabled:border-line disabled:bg-milk disabled:text-ink-mute disabled:line-through`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <PackageBuilder product={product} basePrice={basePrice} qty={totalQty} value={pkg} onChange={setPkg} formatPrice={formatPrice} />

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center rounded-full border-2 border-line bg-white">
          <button type="button" onClick={() => setPacks((value) => Math.max(1, value - 1))} aria-label="One pack fewer" className="grid h-11 w-11 place-items-center rounded-full text-ink hover:bg-leaf-soft">
            <Minus size={18} aria-hidden />
          </button>
          <span className="min-w-[3.5rem] text-center font-extrabold" aria-live="polite">{packs}</span>
          <button type="button" onClick={() => setPacks((value) => Math.min(999, value + 1))} aria-label="One pack more" className="grid h-11 w-11 place-items-center rounded-full text-ink hover:bg-leaf-soft">
            <Plus size={18} aria-hidden />
          </button>
        </div>
        <button
          type="button"
          onClick={addToBasket}
          disabled={product.stock < 1 || overStock || tooSmall || belowMinimum}
          className={`inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full border-2 px-6 font-extrabold transition disabled:cursor-not-allowed disabled:border-line disabled:bg-line disabled:text-ink-mute ${inBasket ? 'border-leaf bg-white text-leaf-deep hover:bg-leaf-soft' : 'border-leaf bg-leaf text-white hover:bg-leaf-deep'}`}
        >
          <ShoppingBasket size={20} aria-hidden />
          {product.stock < 1 ? 'Out of stock' : inBasket ? 'Add more to basket' : 'Add to basket'}
        </button>
      </div>
      <p className="mt-3 text-sm text-ink-soft" aria-live="polite">
        {overStock
          ? `Only ${formatQty(product.stock)} ${product.unit} available.`
          : belowMinimum
            ? `The minimum order is ${formatQty(minimum)} ${product.unit}. Add more packs.`
          : tooSmall
            ? `Each item starts from ${formatPrice(MIN_LINE_TOTAL_TZS)}. Choose a bigger size or more packs.`
            : <>{quantityLabel(totalQty, product.unit)} · <strong className="text-ink">{lineTotal === null ? 'priced at checkout' : formatPrice(lineTotal)}</strong></>}
      </p>
      {inBasket && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-leaf-soft px-4 py-3 text-sm">
          <span className="font-bold text-leaf-deep">
            {added ? 'Added. ' : ''}{formatQty(inBasket.qty)} {product.unit} in your basket{inBasket.pkg ? ` (${PACKAGES[inBasket.pkg].label})` : ''}
          </span>
          <span className="flex items-center gap-3">
            <button type="button" onClick={() => setQuantity(product.id, 0)} className="font-bold text-ink-soft underline hover:text-red-700">Remove</button>
            <Link href="/checkout" className="font-extrabold text-leaf-deep underline">Go to checkout</Link>
          </span>
        </div>
      )}
    </div>
  );
}
