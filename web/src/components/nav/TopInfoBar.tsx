'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { Mail, MapPin, Phone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CONTACT, telHref } from '@/lib/contact-config';

const LINKS = [
  { href: '/privacy', label: 'Privacy Policy' },
  { href: '/help', label: 'Help' },
  { href: '/faq', label: 'Questions' },
];

/**
 * Green contact strip above the navigation. It slides away while scrolling down and comes back
 * when scrolling up or near the top, so it never covers the page.
 */
export function TopInfoBar({ siteOrigin = '' }: { siteOrigin?: string }) {
  const reduce = useReducedMotion();
  const [visible, setVisible] = useState(true);
  const lastY = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      if (y < 80) setVisible(true);
      else if (y > lastY.current + 6) setVisible(false);
      else if (y < lastY.current - 6) setVisible(true);
      lastY.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const tel = telHref();
  return (
    <AnimatePresence initial={false}>
      {visible && (
        <motion.div
          key="top-info"
          initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
          animate={reduce ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
          exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="hidden overflow-hidden md:block"
        >
          <div className="mx-auto max-w-[1600px] px-4 pt-2 sm:px-6">
            <div className="flex items-center justify-between gap-4 rounded-full bg-leaf px-6 py-2 text-[13px] font-semibold tracking-wide text-white shadow-[0_6px_18px_-10px_rgba(46,125,50,0.9)]">
              <ul className="flex min-w-0 items-center gap-5">
                <li className="flex items-center gap-1.5"><MapPin size={14} aria-hidden className="text-sun" />{CONTACT.city}</li>
                <li className="flex min-w-0 items-center gap-1.5">
                  <Mail size={14} aria-hidden className="shrink-0 text-sun" />
                  <a href={`mailto:${CONTACT.email}`} className="truncate hover:underline">{CONTACT.email}</a>
                </li>
                {tel && (
                  <li className="flex items-center gap-1.5">
                    <Phone size={14} aria-hidden className="text-sun" />
                    <a href={tel} className="whitespace-nowrap hover:underline">{CONTACT.phoneDisplay}</a>
                  </li>
                )}
              </ul>
              <nav aria-label="Policies and help" className="hidden lg:block">
                <ul className="flex items-center gap-2">
                  {LINKS.map((link, index) => (
                    <li key={link.href} className="flex items-center gap-2">
                      {index > 0 && <span aria-hidden className="text-white/60">/</span>}
                      <Link href={`${siteOrigin}${link.href}`} className="whitespace-nowrap hover:underline">{link.label}</Link>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
