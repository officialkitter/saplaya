'use client';

import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/format';
import s from './eoffice.module.css';

export const ease = [0.22, 1, 0.36, 1] as const;

export function Title({ kicker, children, aside }: { kicker?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3">
      <div>
        {kicker && <p className="text-[12px] font-bold uppercase tracking-[0.2em] text-[#1B5E20]">{kicker}</p>}
        <h1 className={cn(s.serif, 'text-[34px] font-bold leading-[1.02] text-[#13201A]')}>{children}</h1>
        <motion.div className={cn(s.goldRule, 'mt-2 w-24')} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.7, ease, delay: 0.1 }} />
      </div>
      {aside}
    </div>
  );
}

export function Card({ children, className, ...rest }: { children: ReactNode; className?: string } & React.ComponentProps<typeof motion.div>) {
  return <motion.div className={cn(s.card, 'p-4', className)} {...rest}>{children}</motion.div>;
}

type Tone = 'green' | 'sun' | 'ghost' | 'danger';
export function Btn({ tone = 'green', className, children, busy, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; busy?: boolean }) {
  const tones: Record<Tone, string> = {
    green: 'bg-[#2E7D32] text-white hover:bg-[#1B5E20] disabled:bg-[#2E7D32]/40',
    sun: 'bg-[#FFD54F] text-[#13201A] hover:bg-[#FFC928] disabled:opacity-50',
    ghost: 'border-[1.5px] border-[#13201A]/20 bg-white text-[#13201A] hover:border-[#2E7D32] disabled:opacity-50',
    danger: 'border-[1.5px] border-[#B3261E]/40 bg-white text-[#B3261E] hover:bg-[#FCEEEE] disabled:opacity-50',
  };
  return (
    <button
      type="button"
      className={cn('relative inline-flex min-h-[52px] items-center justify-center gap-2 rounded-[14px] px-5 text-[16px] font-bold transition active:scale-[0.98] disabled:cursor-not-allowed', tones[tone], className)}
      disabled={busy || rest.disabled}
      {...rest}
    >
      {busy ? <span className="h-5 w-5 animate-spin rounded-full border-[2.5px] border-current border-r-transparent" aria-hidden /> : children}
    </button>
  );
}

export function Field({ label, hint, missing, children }: { label: string; hint?: string; missing?: boolean; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-2 text-[14px] font-bold text-[#13201A]">
        {label}
        {missing && <span className="rounded-full bg-[#FFD54F] px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-[#13201A]">Check</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-[#3D4A42]">{hint}</span>}
    </label>
  );
}

export const inputClass = (missing?: boolean) => cn(s.input, missing && s.missing);

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="relative flex rounded-[14px] border-[1.5px] border-[#13201A]/15 bg-white p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className="relative min-h-[44px] flex-1 rounded-[10px] px-3 text-[15px] font-bold"
        >
          {value === option.value && <motion.span layoutId={`seg-${label}`} className="absolute inset-0 rounded-[10px] bg-[#2E7D32]" transition={{ type: 'spring', damping: 26, stiffness: 320 }} />}
          <span className={cn('relative', value === option.value ? 'text-white' : 'text-[#13201A]')}>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Chip({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'green' | 'sun' | 'red' | 'ink' }) {
  const tones = {
    plain: 'bg-[#F1EEE3] text-[#13201A]',
    green: 'bg-[#E3F1E4] text-[#1B5E20]',
    sun: 'bg-[#FFD54F] text-[#13201A]',
    red: 'bg-[#FCE4E2] text-[#9B1C14]',
    ink: 'bg-[#13201A] text-white',
  };
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-extrabold', tones[tone])}>{children}</span>;
}

/** A number that rolls to its new value, like a mechanical counter. */
export function Rolling({ value, format = (v: number) => Math.round(v).toLocaleString('en-US'), className }: { value: number; format?: (v: number) => string; className?: string }) {
  const reduce = useReducedMotion();
  const motionValue = useMotionValue(value);
  const text = useTransform(motionValue, (v) => format(v));
  useEffect(() => {
    if (reduce) { motionValue.set(value); return; }
    const controls = animate(motionValue, value, { duration: 0.9, ease });
    return () => controls.stop();
  }, [value, reduce, motionValue]);
  return <motion.span className={className}>{text}</motion.span>;
}

/**
 * Modal sheet. Rendered into <body> so it always lines up with the window, even when a parent is
 * animated (a transformed parent would otherwise trap "position: fixed"). The header stays put while
 * the body scrolls, the page behind does not scroll, and focus moves in and back out.
 */
export function Sheet({ open, onClose, title, children, wide = false }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const [mounted, setMounted] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab' || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    const focus = window.setTimeout(() => panel.current?.focus(), 30);
    return () => {
      window.clearTimeout(focus);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [open, onClose]);
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className={cn(s.layer, 'fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div aria-hidden className="absolute inset-0 bg-[#13201A]/45 backdrop-blur-[2px]" onClick={onClose} />
          <motion.div
            ref={panel}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={cn(s.card, 'relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-b-none outline-none sm:max-h-[min(86dvh,860px)] sm:rounded-[22px]', wide ? 'max-w-3xl' : 'max-w-xl')}
            initial={{ y: 60, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 60, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#13201A]/10 px-5 pb-3 pt-4 sm:px-6">
              <h2 className={cn(s.serif, 'min-w-0 truncate text-[26px] font-bold leading-tight')}>{title}</h2>
              <button type="button" onClick={onClose} aria-label="Close" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#13201A]/15 bg-white transition hover:bg-[#13201A]/[0.05]"><X size={20} /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pb-6">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function Notice({ tone = 'plain', children }: { tone?: 'plain' | 'sun' | 'red' | 'green'; children: ReactNode }) {
  const tones = {
    plain: 'border-[#13201A]/15 bg-white',
    sun: 'border-[#FFB300] bg-[#FFF6D6]',
    red: 'border-[#B3261E]/40 bg-[#FCEEEE] text-[#7A1A14]',
    green: 'border-[#2E7D32]/40 bg-[#EAF5EB] text-[#1B5E20]',
  };
  return (
    <motion.div role={tone === 'red' ? 'alert' : 'status'} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className={cn('rounded-[14px] border-[1.5px] px-4 py-3 text-[15px] font-semibold', tones[tone])}>
      {children}
    </motion.div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="py-10 text-center">
      <p className={cn(s.serif, 'text-[26px] font-bold')}>{title}</p>
      {children && <div className="mx-auto mt-2 max-w-sm text-[15px] text-[#3D4A42]">{children}</div>}
    </div>
  );
}

/** Staggered entrance for lists. */
export const listItem = {
  hidden: { opacity: 0, y: 14 },
  show: (index: number) => ({ opacity: 1, y: 0, transition: { delay: Math.min(index, 12) * 0.04, duration: 0.45, ease } }),
};
