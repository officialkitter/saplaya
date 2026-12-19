'use client';

import { motion, useReducedMotion } from 'framer-motion';
import Image from 'next/image';
import { cn } from '@/lib/format';
import type { OccasionTheme } from '@/lib/occasions';
import { useOccasion } from '@/lib/use-occasion';

/**
 * Holiday dress-up worn beside the logo, never drawn into it: the Saplaya logo itself is fixed.
 * Christmas: a Santa hat. New Year: a party hat. National days: the flag. Eid: a crescent. Other days: a rosette.
 */
function Accessory({ theme, size }: { theme: OccasionTheme; size: number }) {
  const reduce = useReducedMotion();
  const box = Math.round(size * 0.72);
  const sway = reduce ? undefined : { rotate: [16, 22, 16] };
  return (
    <motion.svg
      aria-hidden
      viewBox="0 0 64 64"
      width={box}
      height={box}
      className="pointer-events-none absolute z-10 drop-shadow-[0_1px_1px_rgba(0,0,0,0.25)]"
      style={{ top: -box * 0.52, right: -box * 0.34, originX: 0.3, originY: 0.9 }}
      initial={{ rotate: 18, scale: reduce ? 1 : 0 }}
      animate={{ scale: 1, ...(sway ?? { rotate: 18 }) }}
      transition={{ scale: { type: 'spring', damping: 10, stiffness: 160, delay: 0.4 }, rotate: { duration: 3.2, repeat: Infinity, ease: 'easeInOut' } }}
    >
      {theme === 'christmas' && (
        <>
          <path d="M8 50 C14 30 26 12 44 10 C50 10 56 16 54 26 C52 20 46 18 42 22 C36 30 36 42 38 50 Z" fill="#C62828" />
          <path d="M38 50 C36 42 36 30 42 22 C40 30 40 40 44 50 Z" fill="#8E1B1B" opacity="0.5" />
          <rect x="4" y="46" width="42" height="11" rx="5.5" fill="#FFFFFF" />
          <circle cx="54" cy="28" r="6.5" fill="#FFFFFF" />
        </>
      )}
      {theme === 'new_year' && (
        <>
          <path d="M14 54 L32 8 L50 54 Z" fill="#2E7D32" />
          <path d="M20 39 L44 39 L46.5 45.5 L17.5 45.5 Z M25.5 25 L38.5 25 L40.5 30.5 L23.5 30.5 Z" fill="#FFD54F" />
          <rect x="10" y="52" width="44" height="6" rx="3" fill="#FFD54F" />
          <circle cx="32" cy="8" r="5" fill="#FFB300" />
        </>
      )}
      {theme === 'national' && (
        <>
          <rect x="10" y="6" width="3.5" height="54" rx="1.75" fill="#5D4037" />
          <clipPath id="saplaya-flag"><path d="M13.5 8 H56 V38 H13.5 Z" /></clipPath>
          <g clipPath="url(#saplaya-flag)">
            <path d="M13.5 8 H56 V38 H13.5 Z" fill="#1EB53A" />
            <path d="M13.5 38 L56 8 V38 Z" fill="#00A3DD" />
            <path d="M13.5 32 L48 8 H56 V12 L21 38 H13.5 Z" fill="#FCD116" />
            <path d="M13.5 35 L52 8 H56 V9.5 L17 38 H13.5 Z" fill="#000000" />
          </g>
        </>
      )}
      {theme === 'eid' && (
        <>
          <path d="M40 8 A24 24 0 1 0 56 44 A19 19 0 1 1 40 8 Z" fill="#FFD54F" />
          <path d="M48 18 l2 5 5 .4 -3.8 3.3 1.2 5 -4.4-2.7 -4.4 2.7 1.2-5 -3.8-3.3 5-.4 Z" fill="#FFB300" />
        </>
      )}
      {theme === 'celebration' && (
        <>
          <path d="M22 34 L14 58 L23 52 L28 60 L32 38 Z M42 34 L50 58 L41 52 L36 60 L32 38 Z" fill="#2E7D32" />
          <circle cx="32" cy="24" r="17" fill="#FFD54F" />
          <circle cx="32" cy="24" r="11" fill="none" stroke="#FFB300" strokeWidth="3" />
        </>
      )}
    </motion.svg>
  );
}

export function LogoMark({ size = 40, grow = false, dressed = true }: { size?: number; grow?: boolean; dressed?: boolean }) {
  const occasion = useOccasion();
  return (
    <span className="relative block shrink-0" style={{ width: size, height: size }}>
      <motion.span
        initial={grow ? { scale: 0, rotate: -20 } : false}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: 'spring', damping: 8, stiffness: 140, delay: 0.1 }}
        className="relative block h-full w-full overflow-hidden rounded-[26%]"
      >
        <Image src="/saplaya-brand.png" alt="" width={size} height={size} priority className="h-full w-full object-contain" />
      </motion.span>
      {dressed && occasion && <Accessory theme={occasion.theme} size={size} />}
    </span>
  );
}

export function Logo({ className, dark = false, grow = false, dressed = true }: { className?: string; dark?: boolean; grow?: boolean; dressed?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark grow={grow} dressed={dressed} />
      <span className={cn('font-display text-2xl font-extrabold tracking-tight', dark ? 'text-white' : 'text-leaf')}>
        Sapla<span className="text-sun-deep">ya</span>
      </span>
    </span>
  );
}
