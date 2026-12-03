import { Clock, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import type { ReactNode } from 'react';
import { ContactForm } from '@/components/web-app/ContactForm';
import { CONTACT, telHref, whatsappHref } from '@/lib/contact-config';
import { marketPublicMetadata } from '@/lib/market-seo';
import { siteHref } from '@/lib/market-brand';
import { MarketLink } from '@/lib/market-base';

export const metadata = marketPublicMetadata({
  title: 'Contact Saplaya',
  description: 'Questions about an order, delivery, wholesale buying or selling your harvest? Send the Saplaya team a message.',
  path: '/contact',
});

function Detail({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-leaf-soft text-leaf-deep">{icon}</span>
      <div className="min-w-0">
        <p className="text-sm font-bold text-ink-mute">{label}</p>
        <div className="break-words font-semibold text-ink">{children}</div>
      </div>
    </li>
  );
}

export default function ContactPage() {
  const tel = telHref();
  const whatsapp = whatsappHref();
  const place = CONTACT.address || CONTACT.city;
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Get in touch</h1>
      <p className="mt-2 max-w-2xl text-lg text-ink-soft">Need help with an order, delivery or bulk buying? Send us a message and the Saplaya team will get back to you.</p>
      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <ContactForm source="app" />
        <aside className="space-y-6">
          <ul className="space-y-4 rounded-3xl border border-line bg-white p-5">
            {CONTACT.email && (
              <Detail icon={<Mail size={18} aria-hidden />} label="Email">
                <a href={`mailto:${CONTACT.email}`} className="text-leaf-deep underline">{CONTACT.email}</a>
              </Detail>
            )}
            {tel && <Detail icon={<Phone size={18} aria-hidden />} label="Phone"><a href={tel} className="text-leaf-deep underline">{CONTACT.phoneDisplay}</a></Detail>}
            {whatsapp && (
              <Detail icon={<MessageCircle size={18} aria-hidden />} label="WhatsApp">
                <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="text-leaf-deep underline">Chat with us</a>
              </Detail>
            )}
            <Detail icon={<MapPin size={18} aria-hidden />} label="Where we are">
              {CONTACT.mapUrl ? <a href={CONTACT.mapUrl} target="_blank" rel="noopener noreferrer" className="text-leaf-deep underline">{place}</a> : place}
            </Detail>
            {CONTACT.hours && <Detail icon={<Clock size={18} aria-hidden />} label="Hours">{CONTACT.hours}</Detail>}
          </ul>
          <div className="rounded-3xl bg-leaf-soft p-5">
            <p className="font-display text-lg font-extrabold text-leaf-deep">Quick answers</p>
            <p className="mt-1 text-sm text-ink-soft">Delivery times, payments and returns are covered in our help pages.</p>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold">
              <a href={siteHref('/faq')} className="inline-flex min-h-11 items-center text-leaf-deep underline">FAQ</a>
              <a href={siteHref('/help')} className="inline-flex min-h-11 items-center text-leaf-deep underline">Help centre</a>
              <a href={siteHref('/for-farmers')} className="inline-flex min-h-11 items-center text-leaf-deep underline">For farmers</a>
            </div>
          </div>
          <p className="text-sm text-ink-soft">Tracking an order? <MarketLink href="/orders" className="font-bold text-leaf-deep underline">See your orders</MarketLink>.</p>
        </aside>
      </div>
    </div>
  );
}
