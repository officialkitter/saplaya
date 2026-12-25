'use client';

import { motion } from 'framer-motion';
import { ClipboardList, DoorOpen, ShoppingBag, Truck } from 'lucide-react';

const STEPS = [
  { icon: ClipboardList, color: '#FFB300', title: 'Confirm your basket', text: 'Stock, prices and delivery charges from the farms and market vendors in your basket are checked before checkout.' },
  { icon: ShoppingBag, color: '#0288D1', title: 'The seller packs it', text: 'Each farm or market vendor in your order gets the details and packs its part.' },
  { icon: Truck, color: '#7B1FA2', title: 'Choose delivery speed', text: 'Review the delivery timeframe and any extra charge before confirming your order.' },
  { icon: DoorOpen, color: '#2E7D32', title: 'Track your order', text: 'Follow order status updates from your customer account.' },
];

/** The same four stages, in the same colours, that customers see in the app. */
export function Pipeline() {
  return (
    <section id="how" className="bg-white/70 py-12 sm:py-16">
      <div className="mx-auto max-w-7xl px-5">
        <h2 className="max-w-2xl font-display text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
          From the farm or the market, to your door.
        </h2>
        <p className="mt-4 max-w-xl text-lg text-ink-soft">
          Nearby sellers come first when they have enough stock. If needed, the search widens to farther farms and vendors and refreshes the distance-based quote.
        </p>

        <motion.ol
          initial="off"
          whileInView="on"
          viewport={{ once: true, margin: '-120px' }}
          className="mt-10 grid gap-8 md:grid-cols-4 md:gap-0"
        >
          {STEPS.map((s, i) => {
            const Icon = s.icon;
            const delay = i * 0.55;
            return (
              <li key={s.title} className="relative flex gap-5 md:block md:px-4 md:text-center">
                {i < STEPS.length - 1 && (
                  <motion.span
                    aria-hidden
                    variants={{ off: { scaleX: 0 }, on: { scaleX: 1, transition: { delay: delay + 0.3, duration: 0.5 } } }}
                    style={{ backgroundColor: STEPS[i + 1].color, transformOrigin: 'left' }}
                    className="absolute left-[calc(50%+44px)] right-[calc(-50%+44px)] top-[38px] hidden h-1.5 rounded-full md:block"
                  />
                )}
                <motion.span
                  variants={{
                    off: { backgroundColor: '#FFFFFF', borderColor: '#E3EBE0', color: '#6B7A6C', boxShadow: '0 0 0 0 rgba(0,0,0,0)' },
                    on: { backgroundColor: s.color, borderColor: s.color, color: '#FFFFFF', boxShadow: `0 0 34px 6px ${s.color}66`, transition: { delay, duration: 0.5 } },
                  }}
                  className="relative z-10 grid h-[78px] w-[78px] shrink-0 place-items-center rounded-full border-[3px] md:mx-auto"
                >
                  <Icon size={34} />
                </motion.span>
                <div className="md:mt-5">
                  <h3 className="font-display text-xl font-extrabold">{s.title}</h3>
                  <p className="mt-1.5 text-ink-soft">{s.text}</p>
                </div>
              </li>
            );
          })}
        </motion.ol>
      </div>
    </section>
  );
}
