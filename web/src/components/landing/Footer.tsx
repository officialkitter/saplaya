'use client';

import { Smartphone } from 'lucide-react';
import { SiteFooter } from './SiteFooter';

export function Download() {
  return (
    <section id="download" className="px-5 pb-20">
      <div className="mx-auto max-w-7xl overflow-hidden rounded-[2.5rem] bg-sun px-8 py-14 sm:px-14">
        <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
          <div>
            <h2 className="max-w-lg font-display text-4xl font-extrabold leading-tight tracking-tight text-ink sm:text-5xl">
              Fresh food is one tap away.
            </h2>
            <p className="mt-3 max-w-md text-lg text-ink/75">Get Saplaya on your phone and order from farms near you.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            {['Google Play', 'App Store'].map((s) => (
              <span key={s} className="inline-flex h-16 items-center gap-3 rounded-2xl bg-ink px-6 text-white">
                <Smartphone size={26} />
                <span className="leading-tight">
                  <span className="block text-xs text-white/70">Coming soon on</span>
                  <span className="block text-lg font-extrabold">{s}</span>
                </span>
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Site footer for www pages; the Market app renders SiteFooter with variant "app". */
export function Footer() {
  return <SiteFooter variant="site" />;
}
