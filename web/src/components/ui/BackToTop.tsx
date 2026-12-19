'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowUp } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

/** Round "back to top" button, shown on every page once the visitor has scrolled down. */
export function BackToTop() {
  const reduce = useReducedMotion();
  const [show, setShow] = useState(false);
  const office = (usePathname() ?? '').startsWith('/e-office');

  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 500);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <AnimatePresence>
      {show && !office && (
        <motion.button
          type="button"
          key="back-to-top"
          aria-label="Back to top"
          title="Back to top"
          onClick={() => window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })}
          initial={{ opacity: 0, scale: 0.6, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.6, y: 12 }}
          whileHover={reduce ? undefined : { y: -4 }}
          whileTap={{ scale: 0.92 }}
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-40 grid h-12 w-12 place-items-center rounded-full bg-leaf text-white shadow-[0_10px_24px_-8px_rgba(46,125,50,0.8)] transition-colors hover:bg-leaf-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-leaf sm:right-6 xl:bottom-8"
        >
          <ArrowUp size={22} strokeWidth={2.6} aria-hidden />
        </motion.button>
      )}
    </AnimatePresence>
  );
}
