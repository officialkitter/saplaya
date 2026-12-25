import { BarChart3, Eye, Lock, Wallet } from 'lucide-react';
import { VendorApplyForm } from './VendorApplyForm';

const CONTROL = [
  { icon: Wallet, title: 'You set the prices', text: 'List what your stall sells, set retail and wholesale prices, and update stock as it changes.' },
  { icon: Eye, title: 'You see your own orders', text: 'Orders for your stall arrive in your Vendor portal. Mark them packed and ready for the rider.' },
  { icon: BarChart3, title: 'You watch your sales', text: 'Sales today, this week and this month, your best sellers and what is running low.' },
  { icon: Lock, title: 'Customers stay private', text: 'You see a first name and a delivery area, just enough to pack and send the order.' },
];

const STEPS = ['Send the form', 'We call you within 2 working days', 'You get a Vendor portal sign-in link by email', 'List your goods and start selling'];

/** Market to door: market vendors sell to shoppers through Saplaya, and Saplaya delivers. */
export function Vendors() {
  return (
    <section id="vendors" className="relative overflow-hidden bg-leaf-deep py-12 text-white sm:py-16">
      <div className="field-lines absolute inset-0" aria-hidden />
      <div className="relative mx-auto grid max-w-7xl gap-12 px-5 lg:grid-cols-[1fr_0.9fr]">
        <div>
          <p className="inline-flex rounded-full bg-sun px-3 py-1 text-sm font-extrabold uppercase tracking-wide text-ink">Market to door</p>
          <h2 className="mt-4 max-w-xl font-display text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
            Your stall, open to every shopper in town.
          </h2>
          <p className="mt-4 max-w-xl text-lg text-white/80">
            Saplaya works two ways. Farm to door brings farmers’ harvest to the market. Market to door brings the market to shoppers’ doors, and market vendors sell through it. Shoppers order from your stall online; we collect and deliver.
          </p>

          <ul className="mt-10 grid gap-4 sm:grid-cols-2">
            {CONTROL.map((c) => {
              const Icon = c.icon;
              return (
                <li key={c.title} className="rounded-3xl bg-white/10 p-5 ring-1 ring-white/20 backdrop-blur-sm">
                  <span className="grid h-11 w-11 place-items-center rounded-2xl bg-sun text-ink"><Icon size={22} /></span>
                  <h3 className="mt-3 font-display text-lg font-extrabold">{c.title}</h3>
                  <p className="mt-1 text-[15px] text-white/75">{c.text}</p>
                </li>
              );
            })}
          </ul>

          <ol className="mt-10 space-y-3">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-4 text-lg font-semibold">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sun font-extrabold text-ink">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </div>
        <div className="lg:pt-4">
          <VendorApplyForm />
        </div>
      </div>
    </section>
  );
}
