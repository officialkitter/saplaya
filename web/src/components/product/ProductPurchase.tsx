'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Check, Leaf, Minus, Plus, ShoppingBasket, X } from 'lucide-react';
import { useStorefrontCart } from '@/lib/cart';
import { useGlobalMarket } from '@/lib/global-market';
import { marketHref } from '@/lib/market-brand';
import { usePackagePercentages } from '@/lib/packages';
import {
  MIN_LINE_TOTAL_TZS,
  PACKAGES,
  PACKAGE_FEATURES,
  PACKAGE_IDS,
  drawerDimensions,
  drawerFor,
  drawerTitle,
  drawersComplete,
  drawerValue,
  drawerValueLabel,
  minimumQty,
  packChoices,
  packagedUnitPrice,
  productGrade,
  sizeAllowed,
  type PackageId, optionLabel } from '@/lib/product-variants';
import type { StorefrontProduct } from '@/lib/storefront-contract';
import { volumePrice, volumeTheme, volumeTier } from '@/lib/volume';
import { ColorDot } from './ColorDot';
import { Stars } from './Stars';

function formatQty(qty: number) {
  return Number.isInteger(qty) ? String(qty) : qty.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * The product page's buying panel, kept as simple as the mobile app: pick a grade, a size,
 * a package and how many, then one "Add to basket" button that stays on screen.
 * Prices shown here are a guide; the checkout quote from the server is what is charged.
 */
export function ProductPurchase({ product, grades, rating }: {
  product: StorefrontProduct;
  /**
   * Every listing of this product including this one: the drawers of its family when the
   * catalog has one, else one listing per grade (sorted A to C).
   */
  grades: StorefrontProduct[];
  rating?: { average: number; count: number } | null;
}) {
  const { add, lines, preferredMode, setQuantity } = useStorefrontCart();
  const { formatPrice } = useGlobalMarket();
  const percentages = usePackagePercentages();
  const sizes = useMemo(() => packChoices(product), [product]);
  const minimum = minimumQty(product);
  const retail = volumePrice(product, 1, 'retail');
  const firstAllowed = sizes.find((size) => sizeAllowed(size.qty, retail) && size.qty <= product.stock && size.qty >= minimum)
    ?? sizes.find((size) => sizeAllowed(size.qty, retail) && size.qty <= product.stock) ?? sizes[0];
  const [size, setSize] = useState(firstAllowed.qty);
  // Start at the minimum order when the chosen pack is smaller than it.
  const [packs, setPacks] = useState(() => (minimum > firstAllowed.qty ? Math.ceil(minimum / firstAllowed.qty) : 1));
  const family = product.variant?.family ?? null;
  const complete = useMemo(() => drawersComplete(grades), [grades]);
  const dimensions = useMemo(() => (family && complete ? drawerDimensions(grades) : []), [complete, family, grades]);
  const facts = [
    product.variant?.cultivation ? drawerValueLabel('cultivation', product.variant.cultivation) : null,
    product.variant?.condition ? drawerValueLabel('condition', product.variant.condition) : null,
  ].filter(Boolean).join(' · ');
  const [pkg, setPkg] = useState<PackageId>('essential');
  const [added, setAdded] = useState<number | null>(null);

  const totalQty = Math.round(size * packs * 1000) / 1000;
  const tier = volumeTier(product, totalQty, preferredMode);
  const basePrice = volumePrice(product, totalQty, preferredMode);
  const unitPrice = basePrice === null ? null : packagedUnitPrice(basePrice, pkg, percentages);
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
      {optionLabel(product) && (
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
      <p className="text-xs font-bold text-ink-mute">{theme.label} price{pkg !== 'essential' ? ` · ${PACKAGES[pkg].label} package` : ''}</p>
      {(facts || minimum > 0) && (
        <p className="mt-2 flex flex-wrap gap-2 text-xs font-extrabold">
          {facts && <span className="rounded-full bg-leaf-soft px-3 py-1 text-leaf-deep">{facts}</span>}
          {minimum > 0 && <span className="rounded-full bg-sun-soft px-3 py-1 text-ink">Minimum order {formatQty(minimum)} {product.unit}</span>}
        </p>
      )}

      {dimensions.map((dimension) => {
        const currentValue = drawerValue(product, dimension.key);
        return (
          <fieldset key={dimension.key} className="mt-6">
            <legend className="text-sm font-extrabold text-ink">{dimension.label}</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {dimension.values.map((value) => {
                const target = drawerFor(grades, product, dimension.key, value);
                const label = drawerValueLabel(dimension.key, value);
                const dot = dimension.key === 'color' ? <ColorDot color={value} /> : null;
                if (value === currentValue) {
                  return <span key={value} aria-current="true" className="inline-flex min-h-10 items-center rounded-full border-2 border-leaf bg-leaf px-4 text-sm font-extrabold text-white">{dot}{label}</span>;
                }
                return target ? (
                  <Link key={value} href={`/products/${encodeURIComponent(target.id)}`} className="inline-flex min-h-10 items-center rounded-full border-2 border-line bg-white px-4 text-sm font-extrabold text-ink hover:border-leaf">
                    {dot}{label}
                    <span className="ml-2 font-semibold text-ink-mute">{formatPrice(target.retail_price)}</span>
                  </Link>
                ) : null;
              })}
            </div>
          </fieldset>
        );
      })}

      {family && !complete && grades.length > 1 && (
        <fieldset className="mt-6">
          <legend className="text-sm font-extrabold text-ink">Options</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {grades.map((option) => {
              const label = drawerTitle(option, grades) || optionLabel(option) || `per ${option.unit}`;
              return option.id === product.id ? (
                <span key={option.id} aria-current="true" className="inline-flex min-h-10 items-center rounded-full border-2 border-leaf bg-leaf px-4 text-sm font-extrabold text-white"><ColorDot color={option.variant?.color} />{label}</span>
              ) : (
                <Link key={option.id} href={`/products/${encodeURIComponent(option.id)}`} className="inline-flex min-h-10 items-center rounded-full border-2 border-line bg-white px-4 text-sm font-extrabold text-ink hover:border-leaf">
                  <ColorDot color={option.variant?.color} />{label}
                  <span className="ml-2 font-semibold text-ink-mute">{formatPrice(option.retail_price)} / {option.unit}</span>
                </Link>
              );
            })}
          </div>
        </fieldset>
      )}

      {!family && grades.length > 1 && (
        <fieldset className="mt-6">
          <legend className="text-sm font-extrabold text-ink">Grade</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {grades.map((option) => {
              const label = productGrade(option) ?? 'Standard';
              const active = option.id === product.id;
              return active ? (
                <span key={option.id} aria-current="true" className="inline-flex min-h-10 items-center rounded-full border-2 border-leaf bg-leaf px-4 text-sm font-extrabold text-white">
                  Grade {label}
                </span>
              ) : (
                <Link key={option.id} href={`/products/${encodeURIComponent(option.id)}`} className="inline-flex min-h-10 items-center rounded-full border-2 border-line bg-white px-4 text-sm font-extrabold text-ink hover:border-leaf">
                  Grade {label}
                  <span className="ml-2 font-semibold text-ink-mute">{formatPrice(option.retail_price)}</span>
                </Link>
              );
            })}
          </div>
        </fieldset>
      )}
      {grades.length <= 1 && grade && <p className="mt-4 text-sm font-bold text-ink-soft">Grade {grade}</p>}
      {product.variant?.family && grades.length > 1 && (
        <Link href={`/products/family/${encodeURIComponent(product.variant.family.id)}`} className="mt-3 inline-block text-sm font-bold text-leaf-deep underline">
          Compare all {grades.length} {product.variant.family.name.toLocaleLowerCase('en')} options
        </Link>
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

      <fieldset className="mt-6">
        <legend className="text-sm font-extrabold text-ink">Package</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          {PACKAGE_IDS.map((id) => {
            const option = PACKAGES[id];
            const active = id === pkg;
            const optionPrice = basePrice === null ? null : packagedUnitPrice(basePrice, id, percentages);
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setPkg(id)}
                className={`flex flex-col rounded-2xl border-2 p-3 text-left transition ${active ? 'border-leaf bg-leaf-soft' : 'border-line bg-white hover:border-leaf'}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-ink">{option.label}</span>
                  {id === 'premium' && <span className="rounded-full bg-sun px-2 py-0.5 text-[10px] font-extrabold uppercase text-ink">All included</span>}
                </span>
                <span className="text-xs font-semibold text-ink-soft">{option.tagline}</span>
                <span className="mt-1 text-sm font-extrabold text-leaf-deep">
                  {optionPrice === null ? '' : `${formatPrice(optionPrice)} / ${product.unit}`}
                  {percentages[id] ? <span className="ml-1 text-xs font-bold text-ink-mute">+{percentages[id]}%</span> : null}
                </span>
                <ul className="mt-2 space-y-1">
                  {PACKAGE_FEATURES.map((feature) => {
                    const included = (option.features as readonly string[]).includes(feature.key);
                    return (
                      <li key={feature.key} className={`flex items-start gap-1.5 text-xs ${included ? 'font-semibold text-ink' : 'text-ink-mute line-through'}`}>
                        {included
                          ? <Check size={13} aria-hidden className="mt-0.5 shrink-0 text-leaf" />
                          : <X size={13} aria-hidden className="mt-0.5 shrink-0" />}
                        <span>{feature.label}<span className="sr-only">{included ? ' (included)' : ' (not included)'}</span></span>
                      </li>
                    );
                  })}
                </ul>
              </button>
            );
          })}
        </div>
      </fieldset>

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
            ? `Each order line starts from ${formatPrice(MIN_LINE_TOTAL_TZS)}.`
            : <>{formatQty(totalQty)} {product.unit} · <strong className="text-ink">{lineTotal === null ? 'priced at checkout' : formatPrice(lineTotal)}</strong></>}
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
