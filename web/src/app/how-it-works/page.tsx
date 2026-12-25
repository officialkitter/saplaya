import Link from 'next/link';
import { Pipeline } from '@/components/landing/Pipeline';
import { PublicPage } from '@/components/landing/PublicPage';
import { NavIcon } from '@/components/ui/NavIcon';
import type { NavIconName } from '@/lib/nav-icon-paths';
import { marketHref } from '@/lib/market-brand';
import { publicMetadata } from '@/lib/seo';

export const metadata = publicMetadata({
  title: 'How It Works | Saplaya',
  description: 'Shop Farm to door or Market to door: order fresh produce from Tanzanian farms and market vendors, choose delivery and follow your order to your door.',
  pathname: '/how-it-works',
});

const WAYS: { icon: NavIconName; title: string; tagline: string; body: string; from: 'farm' | 'market'; cta: string }[] = [
  {
    icon: 'farm', title: 'Farm to door', tagline: 'We connect farmers to the market', from: 'farm', cta: 'Shop from the farms',
    body: 'Produce listed by the farms that grow it, with harvest times shown so you know how fresh it is. The farm packs your order and we bring it to you.',
  },
  {
    icon: 'vendor', title: 'Market to door', tagline: 'We connect you to the market', from: 'market', cta: 'Shop from the market',
    body: 'Vendors from markets near you sell their stall’s goods on Saplaya. You see who sells each item and where their stall is, and we bring everything home so you skip the trip.',
  },
];

const LEVELS = [
  { name: 'Retail', from: 'Any amount', note: 'Everyday prices for your kitchen.' },
  { name: 'Wholesale', from: 'From 100 units', note: 'Lower prices for shops, restaurants and big gatherings.' },
  { name: 'Bulk', from: 'From 1,000 units', note: 'For larger buyers, with more sellers able to fill the order.' },
  { name: 'Mega-bulk', from: 'From 10,000 units', note: 'The lowest prices, for the biggest orders.' },
];

export default function HowItWorksPage() {
  return (
    <PublicPage pathname="/how-it-works" title="How it works" description="You order, We deliver. Shop fresh food from farms or from market vendors in one basket, see your delivery options and follow your order to your door.">
      <section className="mx-auto max-w-7xl px-5 py-12" aria-labelledby="ways-heading">
        <h2 id="ways-heading" className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Two ways to shop</h2>
        <p className="mt-3 max-w-2xl text-lg text-ink-soft">Pick one in the Market with the Farm to door and Market to door switch, or choose Everything to see both together. One basket, one checkout, one delivery.</p>
        <div className="mt-8 grid gap-5 md:grid-cols-2">
          {WAYS.map((way) => (
            <article key={way.title} className="flex flex-col rounded-[2rem] border border-line bg-white p-6 sm:p-8">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-leaf-soft text-leaf-deep"><NavIcon name={way.icon} size={26} /></span>
              <p className="mt-4 text-xs font-bold uppercase tracking-[0.2em] text-leaf">{way.tagline}</p>
              <h3 className="mt-1 font-display text-2xl font-extrabold">{way.title}</h3>
              <p className="mt-2 flex-1 text-ink-soft">{way.body}</p>
              <a href={marketHref('/market', { from: way.from })} className="mt-5 inline-flex min-h-11 items-center font-bold text-leaf-deep underline decoration-leaf/30 underline-offset-4 hover:decoration-leaf">{way.cta}</a>
            </article>
          ))}
        </div>
      </section>

      <Pipeline />

      <section className="mx-auto max-w-7xl px-5 py-12" aria-labelledby="levels-heading">
        <h2 id="levels-heading" className="font-display text-2xl font-extrabold sm:text-3xl">Buy a little, or buy a lot</h2>
        <p className="mt-3 max-w-2xl text-lg text-ink-soft">The price of each item follows how much of it you take. Add more and the basket moves to the next price on its own.</p>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {LEVELS.map((level) => (
            <li key={level.name} className="rounded-3xl border border-line bg-white p-5">
              <p className="font-display text-lg font-extrabold">{level.name}</p>
              <p className="text-sm font-bold text-leaf-deep">{level.from}</p>
              <p className="mt-1 text-ink-soft">{level.note}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-12">
        <h2 className="font-display text-2xl font-extrabold">Delivery that fits your day</h2>
        <p className="mt-4 max-w-2xl text-lg text-ink-soft">
          Daily delivery windows are 07:00-10:00 and 15:00-18:00 local time. Available options depend on the farms and vendors serving your address.
          Review your delivery timeframe, distance-based fee and any extra charge before confirming your order. You can order as a guest or with an account.
        </p>
        <Link href={marketHref('/market')} className="mt-6 inline-block font-bold text-leaf-deep underline">Explore the Market</Link>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-16">
        <div className="rounded-[2rem] bg-sun-soft p-6 sm:p-10">
          <h2 className="font-display text-2xl font-extrabold sm:text-3xl">Sell on Saplaya</h2>
          <p className="mt-2 max-w-2xl text-ink-soft">Farmers list their harvest, and market vendors list their stall’s goods. You set your stock and prices, pack your orders, and we deliver them to buyers.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href="/for-farmers" className="inline-flex min-h-12 items-center rounded-2xl bg-leaf px-5 font-bold text-white hover:bg-leaf-deep">I’m a farmer</Link>
            <Link href="/for-vendors" className="inline-flex min-h-12 items-center rounded-2xl border-2 border-ink/10 bg-white px-5 font-bold text-ink hover:border-leaf">I sell at a market</Link>
          </div>
        </div>
      </section>
    </PublicPage>
  );
}
