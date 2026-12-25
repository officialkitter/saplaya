'use client';

import Link from 'next/link';
import { ChevronDown, Facebook, Instagram, Linkedin, Mail, Smartphone, Twitter } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Logo } from '@/components/ui/Logo';
import { CONTACT } from '@/lib/contact-config';
import { useCustomerSession } from '@/lib/customer-session';
import { cn } from '@/lib/format';
import { useGlobalMarket } from '@/lib/global-market';
import { MARKET_LABEL, marketHref, siteHref } from '@/lib/market-brand';
import { useMarketPath } from '@/lib/market-base';
import { configuredSocialLinks, type SocialNetwork } from '@/lib/social-links';

const SOCIAL_ICON: Record<SocialNetwork, ReactNode> = {
  instagram: <Instagram size={19} aria-hidden />,
  facebook: <Facebook size={19} aria-hidden />,
  linkedin: <Linkedin size={19} aria-hidden />,
  x: <Twitter size={19} aria-hidden />,
};

type FooterLink = { label: string; href?: string; onClick?: () => void; external?: boolean };

function FooterColumn({ title, links }: { title: string; links: FooterLink[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="border-b border-white/10 lg:border-0">
      <h2 className="font-display text-base font-extrabold text-white">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-12 w-full items-center justify-between text-left lg:hidden"
        >
          {title}
          <ChevronDown size={18} aria-hidden className={cn('transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
        </button>
        <span className="hidden lg:block">{title}</span>
      </h2>
      <div
        id={id}
        className={cn(
          'grid transition-[grid-template-rows] duration-300 motion-reduce:transition-none lg:visible lg:grid-rows-[1fr]',
          open ? 'visible grid-rows-[1fr]' : 'invisible grid-rows-[0fr]',
        )}
      >
        <ul className="space-y-1 overflow-hidden pb-3 lg:mt-3 lg:pb-0">
          {links.map((link) => (
            <li key={link.label}>
              {link.onClick ? (
                <button type="button" onClick={link.onClick} className="inline-flex min-h-11 items-center text-left text-[15px] text-white/75 hover:text-white lg:min-h-9">{link.label}</button>
              ) : link.external ? (
                <a href={link.href} className="inline-flex min-h-11 items-center text-[15px] text-white/75 hover:text-white lg:min-h-9">{link.label}</a>
              ) : (
                <Link href={link.href ?? '/'} className="inline-flex min-h-11 items-center text-[15px] text-white/75 hover:text-white lg:min-h-9">{link.label}</Link>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Newsletter({ source }: { source: 'www' | 'app' }) {
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const inputId = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
    if (!apiUrl) {
      setState('error');
      setMessage('Sign-up is not available right now.');
      return;
    }
    setState('sending');
    try {
      const response = await fetch(`${apiUrl}/newsletter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, source, website, locale: navigator.language?.slice(0, 12) }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'We could not sign you up. Please try again.');
      setState('done');
      setMessage('You’re on the list. Fresh news is on its way.');
      setEmail('');
    } catch (cause) {
      setState('error');
      setMessage(cause instanceof Error ? cause.message : 'We could not sign you up. Please try again.');
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="relative w-full max-w-md">
      <label htmlFor={inputId} className="block font-display text-lg font-extrabold text-ink">Harvest news in your inbox</label>
      <p className="text-sm text-ink/70">What’s fresh, seasonal offers and new farms. No spam; unsubscribe any time.</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <span className="relative flex-1">
          <Mail size={18} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-mute" />
          <input
            id={inputId}
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => { setEmail(event.target.value); if (state !== 'sending') setState('idle'); }}
            placeholder="you@example.com"
            className="h-12 w-full rounded-2xl border-2 border-ink/10 bg-white pl-11 pr-4 text-[16px] text-ink focus:border-leaf focus:outline-none focus:ring-4 focus:ring-leaf/20"
          />
        </span>
        <button type="submit" disabled={state === 'sending'} className="h-12 rounded-2xl bg-ink px-5 font-bold text-white hover:bg-leaf-deep disabled:opacity-60">
          {state === 'sending' ? 'Signing up…' : 'Subscribe'}
        </button>
      </div>
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
      </div>
      <p role={state === 'error' ? 'alert' : 'status'} className={cn('mt-2 min-h-5 text-sm font-semibold', state === 'error' ? 'text-red-800' : 'text-leaf-deep')}>
        {state === 'done' || state === 'error' ? message : ''}
      </p>
    </form>
  );
}

/**
 * Large site footer used on www (variant "site") and inside the Market app (variant "app",
 * where it sits above the mobile tab bar).
 */
export function SiteFooter({ variant = 'site' }: { variant?: 'site' | 'app' }) {
  const { location, placeName, placeNameStatus, marketAccent } = useGlobalMarket();
  const { status, openAuth } = useCustomerSession();
  const marketPath = useMarketPath();
  const inApp = variant === 'app';
  const market = (path: string) => (inApp ? marketPath(path) : marketHref(path));
  const site = (path: string) => (inApp ? siteHref(path) : path);
  const siteLink = (label: string, path: string): FooterLink => ({ label, href: site(path), external: inApp && site(path).startsWith('http') });
  const signedIn = status === 'signed_in' || status === 'needs_registration';
  const socials = configuredSocialLinks();
  const year = new Date().getFullYear();

  const columns: { title: string; links: FooterLink[] }[] = [
    {
      title: 'About',
      links: [
        { label: 'About us', href: market('/about') },
        siteLink('How it works', '/how-it-works'),
        { label: 'Contact', href: market('/contact') },
      ],
    },
    {
      title: 'Shop',
      links: [
        { label: MARKET_LABEL.en, href: market('/market') },
        { label: 'Wholesale prices', href: inApp ? marketPath('/market?mode=wholesale') : marketHref('/market', { mode: 'wholesale' }) },
        { label: 'Basket', href: '/checkout' },
      ],
    },
    {
      title: 'Account',
      links: [
        signedIn ? { label: 'My account', href: market('/account') } : { label: 'Register / Log in', onClick: () => openAuth() },
        { label: 'My List', href: market('/list') },
        { label: 'Orders', href: market('/orders') },
        { label: 'Notification settings', href: market('/notifications/settings') },
      ],
    },
    {
      title: 'Partners',
      links: [
        siteLink('For farmers', '/for-farmers'),
        siteLink('For market vendors', '/for-vendors'),
        { label: 'Farmer portal', href: '/farmers/login' },
        { label: 'Vendor portal', href: '/vendors/login' },
        { label: 'Employee login', href: '/staff/login' },
        { label: 'eOffice', href: '/e-office' },
      ],
    },
    {
      title: 'Help',
      links: [
        siteLink('Questions (FAQ)', '/faq'),
        siteLink('Help centre', '/help'),
        siteLink('Privacy policy', '/privacy'),
        siteLink('Promotions and offers', '/promotions'),
        siteLink('Delete your account', '/account/delete'),
        ...(CONTACT.email ? [{ label: CONTACT.email, href: `mailto:${CONTACT.email}`, external: true }] : []),
      ],
    },
  ];

  return (
    <footer className={cn('mt-auto', inApp && 'mt-12')}>
      <div className="bg-sun">
        <div className="mx-auto flex max-w-7xl flex-col gap-8 px-5 py-10 lg:flex-row lg:items-center lg:justify-between">
          <Newsletter source={inApp ? 'app' : 'www'} />
          <div>
            <p className="font-display text-lg font-extrabold text-ink">Get the Saplaya app</p>
            <div className="mt-3 flex flex-wrap gap-3">
              {['Google Play', 'App Store'].map((store) => (
                <span key={store} className="inline-flex h-14 items-center gap-3 rounded-2xl bg-ink px-5 text-white" aria-label={`${store}: coming soon`}>
                  <Smartphone size={22} aria-hidden />
                  <span className="leading-tight" aria-hidden>
                    <span className="block text-xs text-white/70">Coming soon on</span>
                    <span className="block font-extrabold">{store}</span>
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-ink text-white">
        <div className="mx-auto max-w-7xl px-5 pb-8 pt-10">
          <div className="grid gap-8 lg:grid-cols-[1.3fr_5fr]">
            <div className="space-y-4">
              <div className="inline-block rounded-2xl bg-white px-3 py-2"><Logo /></div>
              <p className="font-serif text-xl font-bold italic text-sun">You order, We deliver.</p>
              <p className="max-w-xs text-[15px] text-white/75">Fresh produce from Tanzanian farms, delivered to homes, shops and kitchens.</p>
              <p className="inline-block max-w-full rounded-full px-3 py-1 text-sm font-bold text-white" style={{ backgroundColor: marketAccent }}>
                {location
                  ? <>{placeNameStatus === 'ready' ? placeName : placeNameStatus === 'loading' ? 'Finding location…' : 'Location name unavailable'}</>
                  : 'Global marketplace'}
              </p>
              {socials.length > 0 && (
                <ul className="flex gap-2" aria-label="Saplaya on social media">
                  {socials.map((social) => (
                    <li key={social.network}>
                      <a href={social.href} target="_blank" rel="noopener noreferrer" aria-label={social.label} className="grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20">
                        {SOCIAL_ICON[social.network]}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <nav aria-label="Footer" className="grid lg:grid-cols-5 lg:gap-6">
              {columns.map((column) => <FooterColumn key={column.title} title={column.title} links={column.links} />)}
            </nav>
          </div>
          <div className="mt-10 flex flex-col gap-2 border-t border-white/10 pt-6 text-sm text-white/60 sm:flex-row sm:items-center sm:justify-between">
            <p>&copy; {year} Saplaya. All rights reserved.</p>
            <p>Location access is optional and only used to show nearby farms first.</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
