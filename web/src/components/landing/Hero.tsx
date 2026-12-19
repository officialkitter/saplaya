'use client';

import { motion } from 'framer-motion';
import { Sprout } from 'lucide-react';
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
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-sun-deep/40 bg-sun-soft px-3.5 py-1.5 font-serif text-[15px] font-bold italic text-leaf-deep">
            You order, We deliver
          </p>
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

          <div className="mt-9">
            <p className="mb-3 text-lg font-bold">Try it. Slide to switch how you shop.</p>
            <ModeSlide value={preferredMode} onChange={setPreferredMode} />
            {preferredMode !== 'mixed' && mode !== preferredMode && <p className="mt-2 text-sm font-bold" style={{ color: theme.accent }}>{theme.label} unlocked by basket quantity</p>}
            <p className="mt-3 min-h-6 text-ink-soft">
              {preferredMode === 'mixed' ? 'Retail and wholesale side by side. Each item is priced by how much you take.' : wholesale ? 'See wholesale prices and minimum quantities.' : 'Shop individual items at retail prices.'}
            </p>
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <LinkButton href="#download" variant="sun" size="lg">Get the app</LinkButton>
            <LinkButton href="/for-farmers" variant="soft" size="lg" icon={<Sprout size={22} />}>Sell your harvest</LinkButton>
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
