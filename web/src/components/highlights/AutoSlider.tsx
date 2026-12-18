'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/format';
import styles from './highlights.module.css';

/**
 * A row of cards that moves on by itself, one card at a time, and loops back to the start.
 * It pauses while the pointer or keyboard focus is on it, while a finger is on it, when the
 * tab is hidden, and never moves for people who ask for reduced motion.
 */
export function AutoSlider({ label, interval = 4200, children, className }: { label: string; interval?: number; children: ReactNode; className?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [edges, setEdges] = useState({ start: true, end: false });
  const resumeTimer = useRef<number | null>(null);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const measure = useCallback(() => {
    const element = track.current;
    if (!element) return;
    setEdges({ start: element.scrollLeft <= 4, end: element.scrollLeft + element.clientWidth >= element.scrollWidth - 4 });
  }, []);

  const step = useCallback((direction: 1 | -1, loop = false) => {
    const element = track.current;
    if (!element) return;
    const card = element.firstElementChild as HTMLElement | null;
    const gap = parseFloat(getComputedStyle(element).columnGap || '16') || 16;
    const width = (card?.offsetWidth ?? 240) + gap;
    const atEnd = element.scrollLeft + element.clientWidth >= element.scrollWidth - 4;
    if (direction === 1 && atEnd && loop) element.scrollTo({ left: 0, behavior: 'smooth' });
    else element.scrollBy({ left: direction * width, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    if (paused || reduced) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') step(1, true);
    }, interval);
    return () => window.clearInterval(timer);
  }, [interval, paused, reduced, step]);

  useEffect(() => () => { if (resumeTimer.current) window.clearTimeout(resumeTimer.current); }, []);

  /** After a swipe or a tap on an arrow, wait a little before moving again. */
  const holdThenResume = () => {
    setPaused(true);
    if (resumeTimer.current) window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => setPaused(false), interval * 2);
  };

  const count = Children.count(children);
  return (
    <div
      className={cn('group/slider relative', className)}
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false); }}
      onTouchStart={holdThenResume}
    >
      <div ref={track} onScroll={measure} className={cn(styles.track, 'flex gap-4 overflow-x-auto px-1 pb-3 pt-1')}>
        {Children.map(children, (child, index) => (
          <div className={cn(styles.slide, 'w-[78%] max-w-[260px] shrink-0 sm:w-[240px]')} style={{ ['--i' as string]: Math.min(index, 8) }} role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${count}`}>
            {child}
          </div>
        ))}
      </div>
      {count > 1 && (
        <>
          <button type="button" aria-label="Previous" disabled={edges.start} onClick={() => { holdThenResume(); step(-1); }}
            className="absolute left-0 top-1/3 hidden h-11 w-11 -translate-x-1/3 place-items-center rounded-full border border-line bg-white/95 text-leaf-deep shadow-lg transition hover:bg-sun disabled:opacity-0 md:grid">
            <ChevronLeft size={20} aria-hidden />
          </button>
          <button type="button" aria-label="Next" disabled={edges.end && reduced} onClick={() => { holdThenResume(); step(1, true); }}
            className="absolute right-0 top-1/3 hidden h-11 w-11 translate-x-1/3 place-items-center rounded-full border border-line bg-white/95 text-leaf-deep shadow-lg transition hover:bg-sun disabled:opacity-0 md:grid">
            <ChevronRight size={20} aria-hidden />
          </button>
        </>
      )}
    </div>
  );
}
