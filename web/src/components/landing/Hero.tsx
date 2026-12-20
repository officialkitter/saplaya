'use client';

import { motion } from 'framer-motion';
import { ArrowRight, Smartphone } from 'lucide-react';
import Link from 'next/link';
import { marketHref } from '@/lib/market-brand';
import { LinkButton } from '@/components/ui/Button';
import { ModeSlide } from './ModeSlide';
import { OrderFilm } from './OrderFilm';
import { useStorefrontProducts, type StorefrontPageData } from '@/lib/storefront';
import { useGlobalMarket } from '@/lib/global-market';
import { useStorefrontCart } from '@/lib/cart';
import { volumeTheme } from '@/lib/volume';

export function Hero({ initialData, initialError = false }: { initialData?: StorefrontPageData; initialError?: boolean }) {
  const { preferredMode, setPreferredMode, mode } = useStorefrontCart();
  const wholesale = preferredMode === 'wholesale';
  const theme = volumeTheme(mode);
  const market = useGlobalMarket();
  const { products } = useStorefrontProducts(8, market.location, {}, initialData, initialError);
  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] items-center gap-12 px-5 pb-20 pt-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:pb-28 lg:pt-20">
        <div>
          <h1 className="font-display text-[2.9rem] font-extrabold leading-[0.96] tracking-tight text-ink sm:text-6xl lg:text-[5.2rem]">
            Global Fresh Produce in a Digital Platform
          </h1>
          <p className="mt-6 max-w-xl text-xl leading-relaxed text-ink-soft">
            Fresh produce supplies and deliveries from different farms in various quantities.{' '}
            {market.location
              ? market.placeNameStatus === 'ready'
                ? `Discover stocked farms near ${market.placeName}. Buy a little for your kitchen or a lot for your shop.`
                : 'Discover stocked farms near you. Buy a little for your kitchen or a lot for your shop.'
              : 'Allow location access to prioritize nearby stocked farms, or browse without it. Buy a little for your kitchen or a lot for your shop.'}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a
              href={marketHref('/market', { mode: preferredMode })}
              className="group inline-flex min-h-[60px] items-center gap-3 rounded-full py-2 pl-7 pr-2 text-lg font-extrabold shadow-[0_14px_30px_-12px_rgba(27,94,32,0.65)] transition hover:-translate-y-0.5"
              style={{ backgroundColor: theme.button, color: theme.buttonText }}
            >
              Explore the market
              <span className="grid h-11 w-11 place-items-center rounded-full bg-white/20 transition group-hover:translate-x-0.5 group-hover:bg-white/30">
                <ArrowRight size={21} aria-hidden />
              </span>
            </a>
            <LinkButton href="#download" variant="soft" size="lg" icon={<Smartphone size={20} />}>Get the app</LinkButton>
          </div>
          <p className="mt-5 text-[15px] text-ink-soft">
            Grow produce?{' '}
            <Link href="/for-farmers" className="font-bold text-leaf-deep underline decoration-leaf/30 underline-offset-4 hover:decoration-leaf">Sell your harvest on Saplaya</Link>
          </p>
          <div className="mt-10 border-t border-line pt-7">
            <p className="mb-3 text-lg font-bold">Try it. Slide to switch how you shop.</p>
            <ModeSlide value={preferredMode} onChange={setPreferredMode} />
            {preferredMode !== 'mixed' && mode !== preferredMode && <p className="mt-2 text-sm font-bold" style={{ color: theme.accent }}>{theme.label} unlocked by basket quantity</p>}
            <p className="mt-3 min-h-6 text-ink-soft">
              {preferredMode === 'mixed' ? 'Retail and wholesale side by side. Each item is priced by how much you take.' : wholesale ? 'See wholesale prices and minimum quantities.' : 'Shop individual items at retail prices.'}
            </p>
          </div>

        </div>

        <div className="relative">
          <div className="absolute inset-x-4 bottom-10 top-16 rounded-[3rem] field-lines opacity-90" style={{ backgroundColor: theme.button }} aria-hidden />
          <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', damping: 18, stiffness: 90, delay: 0.15 }} className="relative">
            {/* Shows how to order in a phone browser, on a computer or tablet, and in the app. */}
            <OrderFilm products={products} formatPrice={market.formatPrice} />
          </motion.div>

        </div>
      </div>
    </section>
  );
}
