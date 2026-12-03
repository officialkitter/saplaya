import { HandCoins, Leaf, Sprout, Truck, UsersRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { BasketGraphic, CratesGraphic } from '@/components/ui/Graphics';
import { MarketLink } from '@/lib/market-base';
import { MARKET_LABEL, siteHref } from '@/lib/market-brand';
import { marketPublicMetadata } from '@/lib/market-seo';

export const metadata = marketPublicMetadata({
  title: 'About Saplaya',
  description: 'Saplaya brings fresh produce from Tanzanian farms to homes, shops and kitchens, with fair prices for farmers and clear delivery for buyers.',
  path: '/about',
});

const VALUES: { icon: ReactNode; title: string; body: string }[] = [
  { icon: <Sprout size={20} aria-hidden />, title: 'Fresh from the farm', body: 'Produce is listed by the farms that grow it, with harvest times shown so you know how fresh it is.' },
  { icon: <HandCoins size={20} aria-hidden />, title: 'Fair to farmers', body: 'Farmers set their stock and get paid for what they sell, with fewer middlemen between the field and your kitchen.' },
  { icon: <Truck size={20} aria-hidden />, title: 'Clear delivery', body: 'You see delivery windows and charges before you pay, then follow your order from packing to your door.' },
  { icon: <UsersRound size={20} aria-hidden />, title: 'For every kitchen', body: 'Buy a few tomatoes for dinner, or crates for a restaurant: retail and wholesale prices sit side by side.' },
];

export default function AboutPage() {
  return (
    <div className="pb-16">
      <section className="relative overflow-hidden bg-leaf-soft">
        <BasketGraphic className="pointer-events-none absolute -right-10 -top-6 h-48 w-48 opacity-40 sm:h-72 sm:w-72 sm:opacity-70" />
        <div className="relative mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-sm font-bold text-leaf-deep"><Leaf size={15} aria-hidden /> About Saplaya</p>
          <h1 className="mt-4 max-w-2xl font-display text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">From Tanzanian farms to your door.</h1>
          <p className="mt-4 max-w-2xl text-lg text-ink-soft">
            Saplaya is a young company delivering fresh, good-quality produce straight from local farms in Dodoma. We work directly with farmers so families,
            shops and kitchens get fair prices, and the people who grow the food get a fair share.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6" aria-labelledby="values-heading">
        <h2 id="values-heading" className="font-display text-2xl font-extrabold sm:text-3xl">What we care about</h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2">
          {VALUES.map((value) => (
            <li key={value.title} className="rounded-3xl border border-line bg-white p-5">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-leaf-soft text-leaf-deep">{value.icon}</span>
              <h3 className="mt-3 font-display text-lg font-extrabold">{value.title}</h3>
              <p className="mt-1 text-ink-soft">{value.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="relative overflow-hidden rounded-[2rem] bg-sun-soft p-6 sm:p-10">
          <CratesGraphic className="pointer-events-none absolute -bottom-6 -right-6 h-40 w-40 opacity-40 sm:h-56 sm:w-56 sm:opacity-80" />
          <h2 className="relative max-w-xl font-display text-2xl font-extrabold sm:text-3xl">Grow with us</h2>
          <p className="relative mt-2 max-w-xl text-ink-soft">Shop today’s harvest in the {MARKET_LABEL.en}, or if you grow produce, sell to buyers across the city through the Saplaya farmer portal.</p>
          <div className="relative mt-5 flex flex-wrap gap-3">
            <MarketLink href="/market" className="inline-flex min-h-12 items-center rounded-2xl bg-leaf px-5 font-bold text-white hover:bg-leaf-deep">Go to {MARKET_LABEL.en}</MarketLink>
            <a href={siteHref('/for-farmers')} className="inline-flex min-h-12 items-center rounded-2xl border-2 border-ink/10 bg-white px-5 font-bold text-ink hover:border-leaf">I’m a farmer</a>
            <MarketLink href="/contact" className="inline-flex min-h-12 items-center px-2 font-bold text-leaf-deep underline">Contact us</MarketLink>
          </div>
        </div>
      </section>
    </div>
  );
}
