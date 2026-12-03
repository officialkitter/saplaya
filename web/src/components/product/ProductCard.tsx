'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { Check, Heart, ListPlus, Plus, ShoppingBasket, Sprout, Store } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { SmartImage } from '@/components/ui/SmartImage';
import { cn } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { useStorefrontCart } from '@/lib/cart';
import { useLists } from '@/lib/lists';
import { listContainsProduct } from '@/lib/lists-model';
import { marketHref } from '@/lib/market-brand';
import { basketTarget, cardDescription } from '@/lib/product-card';
import type { StorefrontProduct } from '@/lib/storefront';
import { useDismiss } from '@/lib/use-dismiss';
import { volumePrice, volumeTheme, volumeTier } from '@/lib/volume';

const corner = 'grid h-11 w-11 place-items-center rounded-full bg-white/90 text-ink shadow-[0_4px_14px_-4px_rgba(21,38,26,0.45)] backdrop-blur-sm transition hover:bg-white hover:text-leaf-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-leaf disabled:cursor-not-allowed disabled:opacity-60';

function AddToListPopover({ product, onClose }: { product: StorefrontProduct; onClose: () => void }) {
  const { lists, addProduct, createList } = useLists();
  const [added, setAdded] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const add = (listId: string) => {
    addProduct(listId, product);
    setAdded(listId);
    window.setTimeout(onClose, 700);
  };
  return (
    <motion.div
      role="menu"
      aria-label={`Add ${product.name} to a list`}
      initial={{ opacity: 0, scale: 0.9, y: -4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.9, y: -4 }}
      className="absolute right-0 top-12 z-30 w-56 origin-top-right rounded-2xl border border-line bg-white p-1.5 text-left shadow-lift"
    >
      {lists.filter((list) => list.role !== 'viewer').map((list) => {
        const inList = listContainsProduct(list, product.id);
        return (
          <button key={list.id} type="button" role="menuitem" onClick={() => add(list.id)} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2.5 text-sm font-bold text-ink hover:bg-leaf-soft">
            {list.kind === 'wishlist' ? <Heart size={16} aria-hidden className={inList ? 'fill-red-500 text-red-500' : ''} /> : <ListPlus size={16} aria-hidden />}
            <span className="min-w-0 flex-1 truncate">{list.name}</span>
            {(added === list.id || inList) && <Check size={16} aria-hidden className="text-leaf" />}
          </button>
        );
      })}
      {naming ? (
        <form
          className="flex gap-1 p-1"
          onSubmit={(event) => { event.preventDefault(); if (name.trim()) add(createList(name).id); }}
        >
          <label className="sr-only" htmlFor={`new-list-${product.id}`}>New list name</label>
          <input id={`new-list-${product.id}`} autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder="List name" className="min-h-11 min-w-0 flex-1 rounded-xl border border-line px-2 text-sm" />
          <button type="submit" className="min-h-11 rounded-xl bg-leaf px-3 text-sm font-bold text-white">Add</button>
        </form>
      ) : (
        <button type="button" role="menuitem" onClick={() => setNaming(true)} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2.5 text-sm font-bold text-leaf-deep hover:bg-leaf-soft">
          <Plus size={16} aria-hidden /> New list
        </button>
      )}
    </motion.div>
  );
}

export function ProductCard({ product, fresh = false, onCategory, onAdded, sizes, priority = false, defaultOpen = false }: {
  product: StorefrontProduct;
  fresh?: boolean;
  onCategory?: (category: string) => void;
  onAdded?: (product: StorefrontProduct) => void;
  sizes?: string;
  priority?: boolean;
  defaultOpen?: boolean;
}) {
  const reduce = useReducedMotion();
  const market = useGlobalMarket();
  const { add, setQuantity, lines, preferredMode } = useStorefrontCart();
  const [open, setOpen] = useState(defaultOpen);
  const [preview, setPreview] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [bump, setBump] = useState<{ key: number; delta: number } | null>(null);
  const ref = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const close = useCallback(() => setOpen(false), []);
  const closeList = useCallback(() => setListOpen(false), []);
  useDismiss(ref, open, close);
  useDismiss(listRef, listOpen, closeList);

  const qty = lines.find((line) => line.product.id === product.id)?.qty ?? 0;
  const pricingQty = preferredMode === 'wholesale' ? Math.max(qty, product.wholesale_min_qty, 1) : qty || 1;
  const tier = volumeTier(product, pricingQty, preferredMode);
  const price = volumePrice(product, pricingQty, preferredMode);
  const theme = volumeTheme(tier);
  const target = basketTarget(product, qty, preferredMode);
  const canAdd = target > qty;

  const addToBasket = () => {
    if (!canAdd) return;
    if (qty === 0) add(product);
    if (target !== qty + 1 || qty > 0) setQuantity(product.id, target);
    setBump({ key: Date.now(), delta: Number((target - qty).toFixed(2)) });
    onAdded?.(product);
  };

  const showPanel = open || preview;

  return (
    <article
      ref={ref}
      className="group relative aspect-[4/5] overflow-hidden rounded-[1.5rem] bg-line shadow-soft transition-shadow hover:shadow-lift motion-reduce:transition-none"
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setPreview(true); }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') setPreview(false); }}
    >
      <h3 className="sr-only">{product.name}</h3>
      <button
        type="button"
        aria-label={`${open ? 'Hide' : 'Show'} details for ${product.name}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="absolute inset-0 block focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-[-4px] focus-visible:outline-leaf"
      >
        <SmartImage
          src={product.image_url ?? undefined}
          alt=""
          priority={priority}
          sizes={sizes ?? '(max-width: 399px) 100vw, (max-width: 1023px) 50vw, 33vw'}
          className="absolute inset-0 text-6xl"
          imgClassName="motion-safe:transition motion-safe:duration-700 motion-safe:group-hover:scale-105"
        />
      </button>

      <AnimatePresence>
        {showPanel && (
          <motion.div
            id={panelId}
            key="panel"
            initial={reduce ? { opacity: 0 } : { y: '100%', opacity: 0.6 }}
            animate={{ y: open ? 0 : '58%', opacity: open ? 1 : 0.92 }}
            exit={reduce ? { opacity: 0 } : { y: '100%', opacity: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 max-h-[78%] overflow-hidden rounded-t-[1.5rem] bg-white/95 px-4 pb-[4.25rem] pt-4 shadow-[0_-12px_30px_-18px_rgba(21,38,26,0.5)] backdrop-blur-md"
            aria-hidden={!open}
          >
            <p className="break-words font-display text-lg font-extrabold leading-6 text-ink">
              {open ? <Link href={`/products/${encodeURIComponent(product.id)}`} className="pointer-events-auto hover:text-leaf-deep hover:underline">{product.name}</Link> : product.name}
            </p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-1 font-extrabold" style={{ color: theme.accent }}>
              {price === null ? 'Price confirmed at checkout' : market.formatPrice(price)}
              <span className="text-sm font-medium text-ink-mute">per {product.unit}</span>
            </p>
            {preferredMode === 'wholesale' && (
              <p className="text-xs font-bold" style={{ color: theme.accent }}>
                {theme.label} price · min {Math.max(1, product.wholesale_min_qty)} {product.unit}
                {product.bulk_price !== null && <> · bulk from {Math.max(1, product.wholesale_min_qty) * 10}</>}
              </p>
            )}
            {fresh && <p className="mt-1 flex items-center gap-1 text-xs font-bold text-leaf-deep"><Sprout size={14} aria-hidden /> Harvested today</p>}
            <p className="mt-1.5 line-clamp-3 text-sm text-ink-soft">{cardDescription(product, fresh)}</p>
            {qty > 0 && <p className="mt-1 text-xs font-bold text-ink-soft">{qty} {product.unit} in your basket</p>}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Corner controls stay above the panel and usable while it is open. */}
      <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-2.5">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onCategory?.(product.category)}
            disabled={!onCategory}
            aria-label={onCategory ? `Show only ${product.category}` : `Category: ${product.category}`}
            className="pointer-events-auto max-w-[65%] truncate rounded-xl bg-sun px-3 py-1.5 text-xs font-extrabold text-ink shadow-[0_4px_14px_-4px_rgba(21,38,26,0.45)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-leaf disabled:cursor-default"
          >
            {product.category}
          </button>
          <div ref={listRef} className="pointer-events-auto relative">
            <button type="button" className={corner} aria-label={`Add ${product.name} to a list or wishlist`} aria-haspopup="menu" aria-expanded={listOpen} onClick={() => setListOpen((value) => !value)}>
              <Plus size={20} aria-hidden />
            </button>
            <AnimatePresence>{listOpen && <AddToListPopover product={product} onClose={closeList} />}</AnimatePresence>
          </div>
        </div>
        <div className="flex items-end justify-between gap-2">
          <a href={marketHref('/market', { product: product.id })} className={cn(corner, 'pointer-events-auto')} aria-label={`Open ${product.name} in the Market`}>
            <Store size={19} aria-hidden />
          </a>
          <div className="pointer-events-auto relative">
            <button
              type="button"
              className={cn(corner, qty > 0 && 'bg-leaf text-white hover:bg-leaf-deep hover:text-white')}
              aria-label={product.stock < 1 ? `${product.name} is currently unavailable` : canAdd ? `Add ${product.name} to basket` : `Maximum ${product.name} already in basket`}
              disabled={!canAdd}
              onClick={addToBasket}
            >
              <ShoppingBasket size={19} aria-hidden />
            </button>
            <AnimatePresence>
              {bump && (
                <motion.span
                  key={bump.key}
                  aria-hidden
                  initial={{ opacity: 1, y: 0 }}
                  animate={{ opacity: 0, y: reduce ? 0 : -34 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.8 }}
                  onAnimationComplete={() => setBump(null)}
                  className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-leaf px-2 py-0.5 text-xs font-extrabold text-white"
                >
                  +{bump.delta}
                </motion.span>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </article>
  );
}
