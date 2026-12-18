'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Check, CreditCard, Globe, Home, LayoutGrid, Lock, Monitor, MousePointer2, Package, Pause, Play, Search,
  ShoppingBasket, Smartphone, Store, Truck, type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LogoMark } from '@/components/ui/Logo';
import { SmartImage } from '@/components/ui/SmartImage';
import type { StorefrontProduct } from '@/lib/storefront';
import { cn } from '@/lib/format';

/** The three ways to order, played one after another. */
type Device = 'web' | 'desktop' | 'app';
const DEVICES: { id: Device; label: string; icon: LucideIcon }[] = [
  { id: 'web', label: 'Phone browser', icon: Smartphone },
  { id: 'desktop', label: 'Computer or tablet', icon: Monitor },
  { id: 'app', label: 'Saplaya app', icon: Store },
];

/** What happens in each scene, and for how long (milliseconds). */
const STEPS = [
  { id: 'browse', ms: 1900, caption: 'Browse fresh produce near you' },
  { id: 'add', ms: 1500, caption: 'Add what you need to the basket' },
  { id: 'basket', ms: 1900, caption: 'Check the basket and continue' },
  { id: 'pay', ms: 1700, caption: 'Pay by mobile money, card or cash' },
  { id: 'done', ms: 2200, caption: 'Your order is on its way' },
] as const;
type Step = (typeof STEPS)[number]['id'];
const SCENE_MS = STEPS.reduce((sum, step) => sum + step.ms, 0);
const after = (step: Step, from: Step) => STEPS.findIndex((s) => s.id === step) >= STEPS.findIndex((s) => s.id === from);

/** Stand-ins while real listings load, so the film never shows empty tiles. */
const SAMPLE = ['Tomatoes', 'Onions', 'Carrots', 'Avocado', 'Mangoes', 'Rice', 'Cabbage', 'Bananas'];

type Tile = { id: string; name: string; image: string | null; price: number | null; unit: string; product?: StorefrontProduct };

function tilesFrom(products: StorefrontProduct[], count: number): Tile[] {
  const real = products.slice(0, count).map((product) => ({
    id: product.id, name: product.name, image: product.image_url, price: product.retail_price, unit: product.unit, product,
  }));
  const fill = SAMPLE.slice(0, Math.max(0, count - real.length)).map((name) => ({ id: name, name, image: null, price: null, unit: 'kg' }));
  return [...real, ...fill];
}

/** A finger tap (phones) or a mouse pointer (computers) on the element it sits in. */
function Pointer({ show, mouse }: { show: boolean; mouse: boolean }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute -bottom-2 -right-2 z-30"
          initial={{ opacity: 0, x: 26, y: 26 }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
        >
          {mouse ? (
            <MousePointer2 size={22} className="fill-white text-ink drop-shadow" />
          ) : (
            <span className="relative block h-6 w-6">
              <motion.span className="absolute inset-0 rounded-full bg-ink/25" animate={{ scale: [1, 1.9], opacity: [0.6, 0] }} transition={{ duration: 0.9, repeat: Infinity }} />
              <span className="absolute inset-1 rounded-full border-2 border-white bg-ink/60" />
            </span>
          )}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

function Price({ value, formatPrice, className }: { value: number | null; formatPrice: (n: number) => string; className?: string }) {
  return <span className={className}>{value === null ? 'Fresh today' : formatPrice(value)}</span>;
}

/** The shop as it appears inside each device. */
function Screen({ device, step, tiles, formatPrice }: { device: Device; step: Step; tiles: Tile[]; formatPrice: (n: number) => string }) {
  const wide = device === 'desktop';
  const picked = tiles[0];
  const inBasket = after(step, 'add') ? 1 : 0;
  const total = picked.price;
  const mouse = wide;

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-milk text-ink">
      {/* Top of the shop */}
      <div className={cn('flex items-center gap-2 border-b border-line bg-white', wide ? 'px-4 py-2.5' : 'px-3 py-2.5')}>
        <LogoMark size={wide ? 26 : 24} />
        <span className="font-display text-[13px] font-extrabold text-leaf-deep">Saplaya</span>
        {wide && (
          <span className="ml-3 flex gap-3 text-[11px] font-bold text-ink-soft">
            <span>Home</span><span>Highlights</span><span className="text-leaf-deep">Market</span><span>Orders</span>
          </span>
        )}
        <span className="relative ml-auto grid h-7 w-7 place-items-center rounded-full bg-leaf-soft text-leaf-deep">
          <ShoppingBasket size={14} />
          <AnimatePresence>
            {inBasket > 0 && (
              <motion.span key="badge" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }} className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-sun text-[9px] font-extrabold text-ink">
                {inBasket}
              </motion.span>
            )}
          </AnimatePresence>
        </span>
      </div>

      <div className={cn('flex min-h-0 flex-1', wide && 'gap-3 p-3')}>
        {wide && (
          <div className="w-28 shrink-0 space-y-1 rounded-xl bg-white p-2 text-[10px] font-bold text-ink-soft">
            {['All products', 'Vegetables', 'Fruit', 'Grains', 'Legumes', 'Spices'].map((name, index) => (
              <p key={name} className={cn('rounded-lg px-2 py-1.5', index === 0 && 'bg-leaf-soft text-leaf-deep')}>{name}</p>
            ))}
          </div>
        )}
        <div className={cn('min-w-0 flex-1', !wide && 'p-3')}>
          <div className="flex h-8 items-center gap-2 rounded-full border border-line bg-white px-3 text-[11px] text-ink-mute">
            <Search size={12} /> Search fresh produce
          </div>
          <div className={cn('mt-2.5 grid gap-2', wide ? 'grid-cols-4' : 'grid-cols-2')}>
            {tiles.map((tile, index) => (
              <motion.div
                key={tile.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08 * index, duration: 0.35 }}
                className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-black/5"
              >
                <SmartImage
                  src={tile.image ?? undefined}
                  alt=""
                  label={tile.name}
                  sizes="120px"
                  className="aspect-square w-full"
                  frame={tile.product?.image_frame}
                  frameMode={tile.product?.image_fit === 'fill' ? 'cover' : 'contain'}
                  imgClassName={tile.product?.image_fit === 'fill' ? '!object-cover' : 'p-1.5'}
                />
                <div className="flex items-end justify-between gap-1 p-1.5">
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-extrabold">{tile.name}</p>
                    <Price value={tile.price} formatPrice={formatPrice} className="block truncate text-[9px] font-bold text-leaf-deep" />
                  </div>
                  <span className="relative shrink-0">
                    <motion.span
                      className={cn('grid h-6 w-6 place-items-center rounded-full text-white', index === 0 && inBasket ? 'bg-leaf-deep' : 'bg-leaf')}
                      animate={index === 0 && step === 'add' ? { scale: [1, 0.82, 1.08, 1] } : { scale: 1 }}
                      transition={{ duration: 0.5, delay: 0.45 }}
                    >
                      {index === 0 && inBasket ? <Check size={12} /> : <ShoppingBasket size={11} />}
                    </motion.span>
                    {index === 0 && <Pointer show={step === 'add'} mouse={mouse} />}
                  </span>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      {/* App tab bar */}
      {device === 'app' && (
        <div className="grid grid-cols-4 border-t border-line bg-white px-2 py-1.5 text-[9px] font-bold text-ink-mute">
          {[{ icon: Home, label: 'Home' }, { icon: LayoutGrid, label: 'Highlights' }, { icon: Store, label: 'Shop', active: true }, { icon: Package, label: 'Orders' }].map(({ icon: Icon, label, active }) => (
            <span key={label} className={cn('flex flex-col items-center gap-0.5', active && 'text-leaf-deep')}><Icon size={14} />{label}</span>
          ))}
        </div>
      )}

      {/* Basket */}
      <AnimatePresence>
        {(step === 'basket' || step === 'pay') && (
          <motion.div
            key="basket"
            className={cn('absolute z-20 bg-white shadow-2xl', wide ? 'inset-y-0 right-0 w-56 border-l border-line' : 'inset-x-0 bottom-0 rounded-t-2xl border-t border-line')}
            initial={wide ? { x: '100%' } : { y: '100%' }}
            animate={wide ? { x: 0 } : { y: 0 }}
            exit={wide ? { x: '100%' } : { y: '100%' }}
            transition={{ type: 'spring', stiffness: 260, damping: 30 }}
          >
            <div className="p-3">
              {!wide && <span className="mx-auto mb-2 block h-1 w-10 rounded-full bg-line" />}
              <p className="text-[12px] font-extrabold">Your basket</p>
              <div className="mt-2 flex items-center gap-2 rounded-xl bg-milk p-2">
                <SmartImage src={picked.image ?? undefined} alt="" label={picked.name} sizes="40px" className="h-9 w-9 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11px] font-bold">{picked.name}</p>
                  <p className="text-[10px] text-ink-mute">1 {picked.unit}</p>
                </div>
                <Price value={picked.price} formatPrice={formatPrice} className="text-[11px] font-extrabold" />
              </div>
              <div className="mt-2 flex justify-between text-[11px]">
                <span className="text-ink-soft">Delivery</span><span className="font-bold">Chosen at checkout</span>
              </div>
              <div className="mt-1 flex justify-between text-[12px] font-extrabold">
                <span>Total</span><Price value={total} formatPrice={formatPrice} />
              </div>
              <span className="relative mt-3 block">
                <motion.span className="block rounded-full bg-leaf py-2 text-center text-[11px] font-extrabold text-white" animate={step === 'basket' ? { scale: [1, 1, 0.95, 1] } : { scale: 1 }} transition={{ duration: 1.6, times: [0, 0.6, 0.75, 1] }}>
                  Checkout
                </motion.span>
                <Pointer show={step === 'basket'} mouse={mouse} />
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Payment */}
      <AnimatePresence>
        {step === 'pay' && (
          <motion.div key="pay" className="absolute inset-0 z-30 grid place-items-center bg-ink/30 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div className="w-full max-w-[15rem] rounded-2xl bg-white p-3 shadow-2xl" initial={{ y: 24, scale: 0.96 }} animate={{ y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 26 }}>
              <p className="flex items-center gap-1.5 text-[12px] font-extrabold"><Lock size={12} className="text-leaf" /> Pay securely</p>
              <div className="mt-2 space-y-1.5 text-[11px] font-bold">
                <p className="flex items-center gap-2 rounded-xl border-2 border-leaf bg-leaf-soft px-2 py-1.5 text-leaf-deep"><Smartphone size={13} /> Mobile money <Check size={12} className="ml-auto" /></p>
                <p className="flex items-center gap-2 rounded-xl border border-line px-2 py-1.5 text-ink-soft"><CreditCard size={13} /> Visa or Mastercard</p>
                <p className="flex items-center gap-2 rounded-xl border border-line px-2 py-1.5 text-ink-soft"><Truck size={13} /> Cash on delivery</p>
              </div>
              <span className="relative mt-2.5 block">
                <span className="block rounded-full bg-sun py-2 text-center text-[11px] font-extrabold text-ink">
                  Pay {total === null ? '' : formatPrice(total)}
                </span>
                <Pointer show mouse={mouse} />
              </span>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Order placed */}
      <AnimatePresence>
        {step === 'done' && (
          <motion.div key="done" className="absolute inset-0 z-40 grid place-items-center bg-white p-4 text-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div>
              <motion.span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-leaf text-white" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 320, damping: 14, delay: 0.1 }}>
                <Check size={28} strokeWidth={3} />
              </motion.span>
              <p className="mt-3 font-display text-[15px] font-extrabold">Order placed</p>
              <p className="mt-1 text-[11px] text-ink-soft">We’ll let you know when the rider is on the way.</p>
              <div className="relative mx-auto mt-4 h-7 w-40 overflow-hidden rounded-full bg-leaf-soft">
                <motion.span className="absolute top-1/2 -translate-y-1/2 text-leaf-deep" initial={{ left: '-12%' }} animate={{ left: '82%' }} transition={{ duration: 1.8, ease: 'easeInOut' }}>
                  <Truck size={18} />
                </motion.span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Device frames around the shop. All drawn at a fixed size, then scaled to fit. */
function Frame({ device, children }: { device: Device; children: React.ReactNode }) {
  if (device === 'desktop') {
    return (
      <div className="flex flex-col items-center">
        <div className="w-[520px] rounded-[1.3rem] border-[9px] border-ink bg-ink shadow-lift">
          <div className="flex items-center gap-1.5 rounded-t-lg bg-[#EDF2EA] px-3 py-1.5">
            <span className="h-2 w-2 rounded-full bg-[#E57373]" /><span className="h-2 w-2 rounded-full bg-sun-deep" /><span className="h-2 w-2 rounded-full bg-sprout" />
            <span className="ml-3 flex flex-1 items-center gap-1.5 rounded-full bg-white px-3 py-0.5 text-[10px] text-ink-mute"><Lock size={9} /> saplaya.org/m/market</span>
          </div>
          <div className="h-[310px] overflow-hidden rounded-b-lg">{children}</div>
        </div>
        <div className="h-3 w-[580px] rounded-b-2xl bg-gradient-to-b from-[#C9D3C6] to-[#9AA897]" />
      </div>
    );
  }
  return (
    <div className="relative h-[560px] w-[280px] rounded-[2.6rem] border-[9px] border-ink bg-ink shadow-lift">
      <span className="absolute left-1/2 top-1.5 z-50 h-4 w-20 -translate-x-1/2 rounded-full bg-ink" />
      <div className="flex h-full flex-col overflow-hidden rounded-[2rem] bg-white">
        <div className="flex h-7 shrink-0 items-end justify-between px-6 pb-0.5 text-[10px] font-bold text-ink">
          <span>9:41</span><span className="tracking-tighter">••• ▮</span>
        </div>
        {device === 'web' && (
          <div className="mx-2.5 mb-1.5 flex items-center gap-1.5 rounded-full bg-[#EDF2EA] px-3 py-1 text-[10px] text-ink-mute">
            <Globe size={10} /> saplaya.org/m/market
          </div>
        )}
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

const STAGE_W = 600;
const STAGE_H = 580;

/**
 * A short looping film of an order placed three ways: in a phone browser, on a computer or
 * tablet, and in the Saplaya app. Real products when they are loaded; pauses on hover or focus.
 */
export function OrderFilm({ products, formatPrice }: { products: StorefrontProduct[]; formatPrice: (n: number) => string }) {
  const reduce = useReducedMotion();
  const [deviceIndex, setDeviceIndex] = useState(0);
  const [stepIndex, setStepIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [scale, setScale] = useState(1);
  const boxRef = useRef<HTMLDivElement>(null);
  const device = DEVICES[deviceIndex].id;
  const step = STEPS[stepIndex];
  const still = Boolean(reduce) || paused || hovered;

  // Fit the fixed-size stage to the space available.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const fit = () => setScale(Math.min(1, box.clientWidth / STAGE_W));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (still) return undefined;
    const timer = window.setTimeout(() => {
      if (stepIndex < STEPS.length - 1) setStepIndex(stepIndex + 1);
      else { setStepIndex(0); setDeviceIndex((deviceIndex + 1) % DEVICES.length); }
    }, step.ms);
    return () => window.clearTimeout(timer);
  }, [deviceIndex, step.ms, stepIndex, still]);

  const choose = useCallback((index: number) => { setDeviceIndex(index); setStepIndex(0); }, []);
  const tiles = tilesFrom(products, device === 'desktop' ? 8 : 4);
  // With reduced motion the film shows a still of each way to order; the tabs switch between them.
  const shownStep: Step = reduce ? 'browse' : step.id;
  const elapsed = STEPS.slice(0, stepIndex).reduce((sum, s) => sum + s.ms, 0);

  return (
    <figure
      className="relative"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      aria-label="How to order on Saplaya: in a phone browser, on a computer or tablet, or in the app"
    >
      <div role="tablist" aria-label="Ways to order" className="relative z-10 mx-auto flex max-w-md gap-1.5 rounded-2xl bg-white/90 p-1.5 shadow-soft ring-1 ring-black/5 backdrop-blur">
        {DEVICES.map(({ id, label, icon: Icon }, index) => {
          const active = index === deviceIndex;
          const progress = !active ? (index < deviceIndex ? 1 : 0) : elapsed / SCENE_MS;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => choose(index)}
              className={cn('relative flex min-h-11 flex-1 items-center justify-center gap-1.5 overflow-hidden rounded-xl px-2 text-[12px] font-extrabold transition sm:text-[13px]', active ? 'bg-leaf text-white' : 'text-ink-soft hover:bg-leaf-soft hover:text-leaf-deep')}
            >
              <Icon size={15} aria-hidden className="shrink-0" />
              <span className="truncate">{label}</span>
              {active && !reduce && (
                <motion.span
                  key={`${deviceIndex}-${stepIndex}-${still}`}
                  aria-hidden
                  className="absolute bottom-0 left-0 h-[3px] bg-sun"
                  initial={{ width: `${progress * 100}%` }}
                  animate={{ width: still ? `${progress * 100}%` : `${((elapsed + step.ms) / SCENE_MS) * 100}%` }}
                  transition={{ duration: still ? 0 : step.ms / 1000, ease: 'linear' }}
                />
              )}
            </button>
          );
        })}
      </div>

      <div ref={boxRef} className="relative mt-4 w-full" style={{ height: STAGE_H * scale }}>
        <div className="absolute left-1/2 top-0 origin-top" style={{ width: STAGE_W, height: STAGE_H, transform: `translateX(-50%) scale(${scale})` }}>
          <AnimatePresence mode="wait">
            <motion.div
              key={device}
              className="flex h-full w-full items-center justify-center"
              initial={reduce ? false : { opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduce ? undefined : { opacity: 0, y: -16, scale: 0.97 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
            >
              <Frame device={device}>
                <Screen device={device} step={shownStep} tiles={tiles} formatPrice={formatPrice} />
              </Frame>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <figcaption className="mt-3 flex items-center justify-center gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-sun text-[12px] font-extrabold text-ink" aria-hidden>{reduce ? 1 : stepIndex + 1}</span>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={reduce ? 'still' : step.id} className="min-w-0 text-[15px] font-bold text-ink" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>
            {reduce ? STEPS[0].caption : step.caption}
          </motion.span>
        </AnimatePresence>
        {!reduce && (
          <button type="button" onClick={() => setPaused((value) => !value)} aria-label={paused ? 'Play the film' : 'Pause the film'} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-white text-ink-soft transition hover:border-leaf hover:text-leaf-deep">
            {paused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}
          </button>
        )}
      </figcaption>
    </figure>
  );
}
