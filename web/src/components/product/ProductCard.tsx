'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { ArrowRight, Check, Heart, ListPlus, Minus, Plus, ShoppingBasket, Sprout } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { SmartImage } from '@/components/ui/SmartImage';
import { useGlobalMarket } from '@/lib/global-market';
import { useStorefrontCart } from '@/lib/cart';
import { useLists } from '@/lib/lists';
import { listContainsProduct } from '@/lib/lists-model';
import { basketTarget, cardDescription } from '@/lib/product-card';
import { optionLabel, productGrade } from '@/lib/product-variants';
import { optionSwatches } from '@/lib/option-swatch';
import type { StorefrontProduct } from '@/lib/storefront';
import { sellerLine } from '@/lib/storefront-contract';
import { useDismiss } from '@/lib/use-dismiss';
import { volumePrice, volumeTheme, volumeTier } from '@/lib/volume';

const POPOVER_WIDTH = 208;
const EDGE = 12;

/**
 * The save-to-list card. It is drawn above the page (not inside the photo card), so the card's
 * own icons, shade and info panel never cover it, and it is kept inside the screen on phones.
 */
function AddToListPopover({ product, onClose, anchorRef, panelRef }: {
  product: StorefrontProduct;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  panelRef: RefObject<HTMLDivElement>;
}) {
  const { lists, addProduct, createList } = useLists();
  const [place, setPlace] = useState<{ top: number; left: number; width: number; above: boolean } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const anchor = anchorRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const width = Math.min(POPOVER_WIDTH, window.innerWidth - EDGE * 2);
      const left = Math.min(Math.max(anchor.right - width, EDGE), window.innerWidth - width - EDGE);
      const height = panelRef.current?.offsetHeight ?? 160;
      // Keep clear of the phone tab bar at the bottom and the header at the top.
      const bar = document.querySelector<HTMLElement>('[data-bottom-bar]');
      const floor = Math.min(window.innerHeight, bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().top : window.innerHeight) - EDGE;
      const above = anchor.bottom + 8 + height > floor && anchor.top - 8 - height > EDGE;
      setPlace({ top: above ? anchor.top - 8 - height : anchor.bottom + 8, left, width, above });
    };
    measure();
    const frame = window.requestAnimationFrame(measure);
    // Scrolling the page would leave the card behind, so close; scrolling inside the card is fine.
    const close = (event: Event) => {
      if (event.target instanceof Node && panelRef.current?.contains(event.target)) return;
      onClose();
    };
    window.addEventListener('scroll', close, { passive: true, capture: true });
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', close, { capture: true });
      window.removeEventListener('resize', measure);
    };
  }, [anchorRef, panelRef, onClose]);
  const [added, setAdded] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const add = (listId: string) => {
    addProduct(listId, product);
    setAdded(listId);
    window.setTimeout(onClose, 700);
  };
  if (typeof document === 'undefined') return null;
  return createPortal(
    <motion.div
      ref={panelRef}
      role="menu"
      aria-label={`Add ${product.name} to a list`}
      initial={{ opacity: 0, scale: 0.95, y: place?.above ? 4 : -4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.15 }}
      style={{ top: place?.top ?? -9999, left: place?.left ?? 0, width: place?.width ?? POPOVER_WIDTH, visibility: place ? 'visible' : 'hidden' }}
      className={`fixed z-[70] max-h-[min(18rem,calc(100dvh-1.5rem))] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white p-1 text-left shadow-[0_12px_32px_rgba(0,0,0,0.18)] ${place?.above ? 'origin-bottom-right' : 'origin-top-right'}`}
    >
      <p className="truncate px-2.5 pb-1 pt-1.5 text-[11px] font-extrabold uppercase tracking-wide text-ink-mute">Save {product.name}</p>
      {lists.filter((list) => list.role !== 'viewer').map((list) => {
        const inList = listContainsProduct(list, product.id);
        return (
          <button key={list.id} type="button" role="menuitem" onClick={() => add(list.id)} className="flex min-h-10 w-full items-center gap-2 rounded-xl px-2.5 text-[13px] font-bold text-ink hover:bg-leaf-soft">
            {list.kind === 'wishlist' ? <Heart size={15} aria-hidden className={inList ? 'shrink-0 fill-red-500 text-red-500' : 'shrink-0'} /> : <ListPlus size={15} aria-hidden className="shrink-0" />}
            <span className="min-w-0 flex-1 truncate text-left">{list.name}</span>
            {(added === list.id || inList) && <Check size={15} aria-hidden className="shrink-0 text-leaf" />}
          </button>
        );
      })}
      {naming ? (
        <form className="flex gap-1 p-1" onSubmit={(event) => { event.preventDefault(); if (name.trim()) add(createList(name).id); }}>
          <label className="sr-only" htmlFor={`new-list-${product.id}`}>New list name</label>
          <input id={`new-list-${product.id}`} autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder="List name" className="min-h-10 min-w-0 flex-1 rounded-xl border border-line px-2 text-base sm:text-sm" />
          <button type="submit" className="min-h-10 rounded-xl bg-leaf px-3 text-[13px] font-bold text-white">Add</button>
        </form>
      ) : (
        <button type="button" role="menuitem" onClick={() => setNaming(true)} className="flex min-h-10 w-full items-center gap-2 rounded-xl px-2.5 text-[13px] font-bold text-leaf-deep hover:bg-leaf-soft">
          <Plus size={15} aria-hidden /> New list
        </button>
      )}
    </motion.div>,
    document.body,
  );
}

/** Round photo icons: frosted, soft shadow, readable on any photo. */
const iconButton = 'relative grid h-10 w-10 place-items-center rounded-full shadow-[0_4px_14px_rgba(0,0,0,0.28)] ring-1 ring-black/10 sm:h-11 sm:w-11 transition duration-200 motion-safe:hover:scale-110 motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-leaf';

/**
 * The options of one product as small chips ("Grade A", a colour dot with "Red"). Choosing one switches
 * the whole card to it: photo, price, stock and what goes into the basket.
 */
/** The photo slides in from the side of the option chosen; the old one leaves the other way. */
const SLIDE = {
  enter: (direction: number) => ({ opacity: 0, x: direction ? `${direction * 35}%` : 0 }),
  center: { opacity: 1, x: 0 },
  exit: (direction: number) => ({ opacity: 0, x: direction ? `${direction * -35}%` : 0 }),
};
const FADE = { enter: { opacity: 0 }, center: { opacity: 1 }, exit: { opacity: 0 } };

/** How many options show before a "+N" chip; tapping it shows the rest. */
const VISIBLE_OPTIONS = 4;

function OptionChips({ options, current, onPick, name, className = '' }: {
  options: StorefrontProduct[];
  current: StorefrontProduct;
  onPick: (option: StorefrontProduct) => void;
  name: string;
  className?: string;
}) {
  const [all, setAll] = useState(false);
  const { swatches, byColor, heading } = optionSwatches(options);
  const activeIndex = swatches.findIndex((swatch) => swatch.id === current.id);
  // Keep the chosen option visible even when it sits past the first few.
  const visible = all || swatches.length <= VISIBLE_OPTIONS + 1
    ? swatches
    : [...swatches.slice(0, VISIBLE_OPTIONS), ...(activeIndex >= VISIBLE_OPTIONS ? [swatches[activeIndex]] : [])];
  const hidden = swatches.length - visible.length;
  const stop = (event: React.MouseEvent) => { event.preventDefault(); event.stopPropagation(); };
  return (
    <div role="radiogroup" aria-label={`${name}: choose ${heading.toLowerCase()}`} className={`flex min-w-0 flex-wrap items-center gap-1 ${className}`}>
      {visible.map((swatch) => {
        const active = swatch.id === current.id;
        const option = options.find((item) => item.id === swatch.id)!;
        const dotOnly = byColor && !swatch.short;
        return (
          <button
            key={swatch.id}
            type="button"
            role="radio"
            aria-checked={active}
            title={`${swatch.full}${swatch.soldOut ? ' (sold out)' : ''}`}
            aria-label={`${swatch.full}${swatch.soldOut ? ', sold out' : ''}`}
            onClick={(event) => { stop(event); onPick(option); }}
            className={`relative inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full text-[11px] font-extrabold shadow-sm transition duration-200 motion-safe:hover:scale-110 ${dotOnly ? 'w-7' : 'min-w-7 px-2'} ${active ? 'bg-leaf text-white ring-2 ring-sun ring-offset-1 ring-offset-white/0' : 'bg-white/95 text-ink ring-1 ring-black/10 hover:ring-leaf'} ${swatch.soldOut ? 'opacity-50' : ''}`}
          >
            {swatch.color && <span aria-hidden className={`${dotOnly ? 'h-4 w-4' : 'h-2.5 w-2.5'} rounded-full ring-1 ring-black/20`} style={{ background: swatch.color }} />}
            {swatch.short && <span className="max-w-[4.5rem] truncate">{swatch.short}</span>}
            {swatch.soldOut && <span aria-hidden className="absolute inset-x-1 top-1/2 h-px -rotate-12 bg-current" />}
          </button>
        );
      })}
      {hidden > 0 && (
        <button
          type="button"
          onClick={(event) => { stop(event); setAll(true); }}
          aria-label={`Show ${hidden} more ${heading.toLowerCase()} options`}
          className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-sun px-2 text-[11px] font-extrabold text-ink shadow-sm ring-1 ring-black/10 transition motion-safe:hover:scale-110"
        >
          +{hidden}
        </button>
      )}
    </div>
  );
}

function formatQty(qty: number) {
  return Number.isInteger(qty) ? String(qty) : qty.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * Photo card. At rest it is only the full photo and three icons: the category (top-left),
 * save to a list (top-right) and add to basket (bottom-right). Hovering (or tapping the photo
 * on a phone) slides up the name, price and a short description; the icons stay on top and
 * usable the whole time.
 */
export function ProductCard({ product: lead, fresh = false, onCategory, onAdded, sizes, priority = false, variants }: {
  product: StorefrontProduct;
  fresh?: boolean;
  onCategory?: (category: string) => void;
  onAdded?: (product: StorefrontProduct) => void;
  sizes?: string;
  priority?: boolean;
  /** @deprecated The card no longer opens by default; kept so older call sites still compile. */
  defaultOpen?: boolean;
  /** Other grades of the same product, merged into this card. */
  variants?: StorefrontProduct[];
}) {
  const reduce = useReducedMotion();
  const market = useGlobalMarket();
  // Every option of this product; the card starts on the lead, or on one in stock when the lead is sold out.
  const options = [lead, ...(variants ?? [])];
  const [activeId, setActiveId] = useState(() => (lead.stock < 1 ? options.find((option) => option.stock > 0)?.id : undefined) ?? lead.id);
  const product = options.find((option) => option.id === activeId) ?? lead;
  const switchable = options.length > 1;
  // Which way the photo slides when the option changes: forward (1) or back (-1).
  const [direction, setDirection] = useState(0);
  const pick = (option: StorefrontProduct) => {
    const from = options.findIndex((item) => item.id === activeId);
    const to = options.findIndex((item) => item.id === option.id);
    setDirection(to >= from ? 1 : -1);
    setActiveId(option.id);
  };
  const step = (delta: number) => {
    const from = options.findIndex((item) => item.id === activeId);
    const next = options[(from + delta + options.length) % options.length];
    setDirection(delta);
    setActiveId(next.id);
  };
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const { add, setQuantity, lines, preferredMode } = useStorefrontCart();
  const { lists } = useLists();
  const saved = lists.some((list) => listContainsProduct(list, product.id));
  const [listOpen, setListOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const [hoverable, setHoverable] = useState(true);
  const [bump, setBump] = useState<{ key: number; delta: number } | null>(null);
  const cardRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const closeList = useCallback(() => setListOpen(false), []);
  const closeCard = useCallback(() => setOpen(false), []);
  const listPanelRef = useRef<HTMLDivElement>(null);
  useDismiss(listRef, listOpen, closeList, listPanelRef);
  useDismiss(cardRef, open, closeCard);

  useEffect(() => {
    const query = window.matchMedia('(hover: hover) and (pointer: fine)');
    const sync = () => setHoverable(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  const href = `/products/${encodeURIComponent(product.id)}`;
  const qty = lines.find((line) => line.product.id === product.id)?.qty ?? 0;
  const pricingQty = preferredMode === 'wholesale' ? Math.max(qty, product.wholesale_min_qty, 1) : qty || 1;
  const tier = volumeTier(product, pricingQty, preferredMode);
  const price = volumePrice(product, pricingQty, preferredMode);
  const theme = volumeTheme(tier);
  const target = basketTarget(product, qty, preferredMode);
  const canAdd = target > qty;
  const soldOut = product.stock < 1;
  /** Photos with their own background cover the card instead of floating as a small box on white. */
  const fill = product.image_fit === 'fill' && Boolean(product.image_url);
  const grades = options.map((item) => productGrade(item)).filter((value): value is string => Boolean(value));
  const minimum = Math.max(1, product.wholesale_min_qty);

  const increase = () => {
    if (!canAdd) return;
    if (qty === 0) add(product);
    if (target !== qty + 1 || qty > 0) setQuantity(product.id, target);
    setBump({ key: Date.now(), delta: Number((target - qty).toFixed(2)) });
    onAdded?.(product);
  };
  const decrease = () => {
    const next = preferredMode === 'wholesale' && qty - 1 < minimum ? 0 : qty - 1;
    setQuantity(product.id, Number(Math.max(0, next).toFixed(2)));
  };

  // Phones: the first tap on the photo shows the details, the "View details" link opens the page.
  // Mouse: details show on hover, so a click on the photo goes straight to the product page.
  const onPhoto = (event: React.MouseEvent) => {
    if (hoverable) return;
    event.preventDefault();
    setOpen((value) => !value);
  };

  const shown = open ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0';

  return (
    <article
      ref={cardRef}
      onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}
      // Phones: swipe the photo sideways to see the next option.
      onTouchStart={switchable ? (event) => { swipe.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; } : undefined}
      onTouchEnd={switchable ? (event) => {
        const start = swipe.current;
        swipe.current = null;
        if (!start) return;
        const dx = event.changedTouches[0].clientX - start.x;
        const dy = event.changedTouches[0].clientY - start.y;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
      } : undefined}
      className="group relative isolate aspect-[4/5] overflow-clip rounded-3xl bg-white shadow-soft ring-1 ring-black/5 transition duration-500 hover:shadow-lift motion-safe:hover:-translate-y-1"
    >
      {/* The whole card is the photo. */}
      <Link
        href={href}
        onClick={onPhoto}
        aria-label={`${product.name}${price === null ? '' : `, ${market.formatPrice(price)} per ${product.unit}`}`}
        aria-expanded={hoverable ? undefined : open}
        className="absolute inset-0 block focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-leaf"
      >
        {/* Cut-out photos: the whole product on white, never cropped. Photos with their own background fill the card. */}
        <AnimatePresence initial={false} custom={direction}>
          <motion.span
            key={product.id}
            custom={direction}
            variants={reduce ? FADE : SLIDE}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className={fill ? 'absolute inset-0' : 'absolute inset-x-3 bottom-14 top-12 sm:inset-x-5 sm:bottom-16 sm:top-14'}
          >
            <SmartImage
              src={product.image_url ?? undefined}
              alt=""
              label={product.name}
              priority={priority}
              sizes={sizes ?? '(max-width: 639px) 50vw, (max-width: 1279px) 33vw, 25vw'}
              className="absolute inset-0 h-full w-full"
              frame={product.image_frame}
              frameMode={fill ? 'cover' : 'contain'}
              imgClassName={`${fill ? '!object-cover [filter:saturate(1.08)_contrast(1.04)]' : '!object-contain'} motion-safe:transition motion-safe:duration-500 motion-safe:group-hover:scale-105 ${soldOut ? 'grayscale' : ''}`}
            />
          </motion.span>
        </AnimatePresence>
        {fill && (
          <>
            {/* Soft shade at the top and bottom so the labels and buttons stay easy to read on any photo. */}
            <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/25 to-transparent" />
            <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/30 to-transparent" />
          </>
        )}
      </Link>

      {/* Icon 1, top-left: category. */}
      <button
        type="button"
        onClick={() => onCategory?.(product.category)}
        disabled={!onCategory}
        aria-label={onCategory ? `Show only ${product.category}` : `Category: ${product.category}`}
        className="absolute left-2.5 top-2.5 z-20 max-w-[calc(100%-4.25rem)] truncate rounded-full sm:left-3 sm:top-3 sm:max-w-[calc(100%-5rem)] bg-sun/95 px-3 py-1.5 text-xs font-extrabold text-ink shadow-lg backdrop-blur-md transition motion-safe:hover:scale-105 disabled:cursor-default disabled:hover:scale-100"
      >
        {product.category}
      </button>

      {/* Icon 2, top-right: save to a list or the wishlist. */}
      <div ref={listRef} className="absolute right-2.5 top-2.5 z-30 sm:right-3 sm:top-3">
        <button
          type="button"
          className={`${iconButton} bg-white ${saved ? 'text-red-500' : 'text-leaf-deep hover:text-leaf'}`}
          aria-label={saved ? `${product.name} is saved. Add to another list` : `Save ${product.name} to a list or wishlist`}
          aria-haspopup="menu"
          aria-expanded={listOpen}
          onClick={() => setListOpen((value) => !value)}
        >
          <Heart size={19} strokeWidth={2.4} aria-hidden className={saved ? 'fill-red-500' : undefined} />
        </button>
        <AnimatePresence>{listOpen && <AddToListPopover product={product} onClose={closeList} anchorRef={listRef} panelRef={listPanelRef} />}</AnimatePresence>
      </div>

      {/* Icon 3, bottom-right: add to basket (replaces the old button). */}
      <div className="absolute bottom-2.5 right-2.5 z-30 flex items-center gap-1.5 sm:bottom-3 sm:right-3">
        {qty > 0 && (
          <button
            type="button"
            onClick={decrease}
            aria-label={`One less ${product.unit} of ${product.name}`}
            className={`${iconButton} h-11 w-11 bg-white text-leaf-deep hover:bg-leaf-soft sm:h-12 sm:w-12`}
          >
            <Minus size={20} aria-hidden />
          </button>
        )}
        <div className="relative">
        <button
          type="button"
          onClick={increase}
          disabled={!canAdd}
          aria-label={soldOut ? `${product.name} is out of stock` : qty > 0 ? `Add more ${product.name}, ${formatQty(qty)} ${product.unit} in basket` : `Add ${product.name} to basket`}
          className={`${iconButton} h-11 w-11 sm:h-12 sm:w-12 ${qty > 0 ? 'bg-white text-leaf-deep ring-2 ring-leaf hover:bg-leaf-soft' : 'bg-leaf text-white hover:bg-leaf-deep'} disabled:cursor-not-allowed disabled:bg-white/80 disabled:text-ink-mute disabled:hover:scale-100`}
        >
          <ShoppingBasket size={21} aria-hidden />
          {qty > 0 && (
            <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-sun px-1 text-[10px] font-extrabold leading-none text-ink ring-2 ring-white">
              {formatQty(qty)}
            </span>
          )}
        </button>
        <AnimatePresence>
          {bump && (
            <motion.span
              key={bump.key}
              aria-hidden
              initial={{ opacity: 1, y: 0 }}
              animate={{ opacity: 0, y: reduce ? 0 : -36 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.8 }}
              onAnimationComplete={() => setBump(null)}
              className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 rounded-full bg-leaf px-2 py-0.5 text-xs font-extrabold text-white shadow"
            >
              +{bump.delta}
            </motion.span>
          )}
        </AnimatePresence>
        </div>
      </div>

      {switchable && (
        <OptionChips
          options={options}
          current={product}
          onPick={pick}
          name={product.name}
          className={`absolute bottom-3 left-2.5 ${qty > 0 ? 'right-[6.75rem] sm:right-[7.5rem]' : 'right-16 sm:right-[4.5rem]'} z-20 transition duration-200 sm:bottom-4 sm:left-3 ${open ? 'pointer-events-none opacity-0' : ''} group-has-[:focus-visible]:pointer-events-none group-has-[:focus-visible]:opacity-0 [@media(hover:hover)]:group-hover:pointer-events-none [@media(hover:hover)]:group-hover:opacity-0`}
        />
      )}

      {/* Details: slide up on hover / tap / keyboard focus; leave room for the basket icon. */}
      <div
        className={`absolute inset-x-2 bottom-2 z-20 rounded-2xl bg-white/95 p-2.5 pb-16 shadow-lift sm:p-3 sm:pb-16 backdrop-blur-md transition duration-300 ease-out motion-reduce:transition-none ${shown} max-h-[calc(100%-1rem)] overflow-y-auto overscroll-contain [scrollbar-width:none] group-has-[:focus-visible]:translate-y-0 group-has-[:focus-visible]:opacity-100 [@media(hover:hover)]:group-hover:translate-y-0 [@media(hover:hover)]:group-hover:opacity-100`}
      >
        <h3 className="line-clamp-2 break-words font-display text-[15px] font-extrabold leading-snug text-ink [overflow-wrap:anywhere] sm:text-base">
          <Link href={href} tabIndex={-1} className="hover:text-leaf-deep">{product.name}</Link>
        </h3>
        {switchable
          ? <OptionChips options={options} current={product} onPick={pick} name={product.name} className="mt-1 pb-0.5" />
          : optionLabel(product) ? <p className="line-clamp-1 text-xs font-bold text-ink-soft">{optionLabel(product)}</p> : null}
        {sellerLine(product.seller) && <p className="line-clamp-1 text-xs font-semibold text-ink-mute">{sellerLine(product.seller)}</p>}
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1 font-display text-base font-extrabold" style={{ color: theme.accent }}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={`${product.id}-${price}`} initial={reduce ? false : { y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} transition={{ duration: 0.22 }}>
              {price === null ? 'Price at checkout' : market.formatPrice(price)}
            </motion.span>
          </AnimatePresence>
          <span className="font-sans text-xs font-semibold text-ink-mute">/ {product.unit}</span>
          {tier === 'retail' && product.price_before_offer && price !== null && product.price_before_offer > price && (
            <s className="font-sans text-xs font-bold text-red-600/80" aria-label={`was ${market.formatPrice(product.price_before_offer)}`}>{market.formatPrice(product.price_before_offer)}</s>
          )}
          {preferredMode === 'wholesale' && price !== null && price < product.retail_price && (
            <s className="font-sans text-xs font-bold text-red-600/80">{market.formatPrice(product.retail_price)}</s>
          )}
          {preferredMode === 'mixed' && tier === 'retail' && product.wholesale_price > 0 && product.wholesale_price < product.retail_price && (
            <span className="font-sans text-xs font-bold text-[#8F6B00]">Wholesale {market.formatPrice(product.wholesale_price)}</span>
          )}
        </p>
        <p className="mt-1 line-clamp-2 text-xs text-ink-soft">
          {fresh && <Sprout size={12} aria-hidden className="mr-1 inline text-leaf-deep" />}
          {grades.length > 1 ? `Grades ${[...new Set(grades)].sort().join(', ')}. ` : ''}
          {cardDescription(product, fresh)}
          {` Wholesale from ${minimum} ${product.unit}.`}
        </p>
        <div className="mt-2 flex items-center gap-2">
          {qty > 0 && <span aria-live="polite" className="rounded-full bg-leaf-soft px-2.5 py-1 text-xs font-extrabold text-leaf-deep">{formatQty(qty)} {product.unit} in basket</span>}
          <Link href={href} className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-extrabold text-leaf-deep hover:underline">
            View details <ArrowRight size={13} aria-hidden />
          </Link>
        </div>
      </div>
    </article>
  );
}
