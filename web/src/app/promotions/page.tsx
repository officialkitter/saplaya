import Link from 'next/link';
import { Logo } from '@/components/ui/Logo';
import { publicMetadata } from '@/lib/seo';

export const metadata = publicMetadata({
  title: 'Promotions, offers and promo codes | Saplaya',
  description: 'How Saplaya online prices, offers and promo codes work.',
  pathname: '/promotions',
});

const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: 'Online prices',
    body: [
      'Prices on the Saplaya website and app are online prices. They include the cost of taking, packing and arranging your order online, and are rounded to whole hundreds of shillings so every price is clear.',
      'Prices can change with the season and the market. The price shown in your basket at checkout is the price you pay; if it changes before you place the order, checkout shows the new price first.',
    ],
  },
  {
    title: 'Offers',
    body: [
      'From time to time some or all products are on offer for a set period. The offer price is shown with the usual price struck through. An offer ends at the time shown, and an order placed after that is charged the usual price.',
    ],
  },
  {
    title: 'Promo codes',
    body: [
      'A promo code is entered at checkout on the website or in the app. A code may take a percentage off your items, a fixed amount off, or the delivery charge. The discount is shown before you place the order and on your receipt.',
      'Each code has its own conditions, which may include a smallest basket, the most it can take off, start and end dates, a limit on the number of orders, a limit per customer, and first orders only. If a code cannot be used, checkout says why.',
      'One code can be used per order. Percentage discounts are rounded down to whole hundreds of shillings. A code has no cash value and cannot be exchanged.',
      'If an order with a code is cancelled, the use of the code is returned so it can be used again within its conditions.',
    ],
  },
  {
    title: 'Locations',
    body: [
      'To place an order we need the delivery location and the location of the device placing the order. See the privacy policy for how this information is used.',
    ],
  },
];

export default function PromotionsPage() {
  return (
    <main className="min-h-screen bg-milk px-5 py-10">
      <article className="mx-auto max-w-3xl rounded-[2rem] border border-line bg-white p-6 shadow-soft sm:p-10">
        <Link href="/" aria-label="Saplaya home"><Logo /></Link>
        <h1 className="mt-8 font-display text-4xl font-extrabold">Promotions, offers and promo codes</h1>
        <p className="mt-4 text-ink-soft">How online prices, offers and promo codes work when you shop with Saplaya.</p>
        <div className="mt-8 space-y-7 leading-relaxed text-ink-soft">
          {SECTIONS.map((section) => (
            <section key={section.title}>
              <h2 className="font-display text-xl font-extrabold text-ink">{section.title}</h2>
              {section.body.map((text) => <p key={text.slice(0, 32)} className="mt-2">{text}</p>)}
            </section>
          ))}
        </div>
        <p className="mt-10 text-sm text-ink-mute">
          Also read the <Link href="/privacy" className="font-bold text-leaf-deep hover:underline">privacy policy</Link>.
        </p>
      </article>
    </main>
  );
}
