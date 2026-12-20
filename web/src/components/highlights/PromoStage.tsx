'use client';

import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { cn } from '@/lib/format';
import { ACCENTS, DEFAULT_SLIDE_MS, type HeroCta, type HeroSlide } from '@/lib/hero-deck';
import styles from './promo.module.css';

type Connection = { saveData?: boolean; effectiveType?: string; addEventListener?: (type: 'change', listener: () => void) => void; removeEventListener?: (type: 'change', listener: () => void) => void };

/**
 * Whether this visitor should get video. No for Data Saver, slow networks (3G or worse),
 * reduced motion and browsers without WebM. Starts false so the server render and the
 * first paint are the photo; video only comes in after the page has loaded.
 */
function useVideoAllowed() {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: Connection }).connection;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const data = window.matchMedia('(prefers-reduced-data: reduce)');
    const canPlay = document.createElement('video').canPlayType('video/webm; codecs="vp9"') !== '';
    const check = () => setAllowed(
      canPlay
      && !motion.matches
      && !data.matches
      && !connection?.saveData
      && !['slow-2g', '2g', '3g'].includes(connection?.effectiveType ?? ''),
    );
    let idle = 0;
    const start = () => { idle = window.setTimeout(check, 600); };
    if (document.readyState === 'complete') start(); else window.addEventListener('load', start, { once: true });
    connection?.addEventListener?.('change', check);
    motion.addEventListener('change', check);
    return () => {
      window.clearTimeout(idle);
      window.removeEventListener('load', start);
      connection?.removeEventListener?.('change', check);
      motion.removeEventListener('change', check);
    };
  }, []);
  return allowed;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return reduced;
}

function Cta({ cta, tabIndex }: { cta: HeroCta; tabIndex?: number }) {
  const className = cn(styles.cta, cta.variant === 'primary' ? styles.primary : styles.glass);
  const inner = (
    <>
      {cta.label}
      <ArrowRight size={17} aria-hidden />
    </>
  );
  return cta.href.startsWith('#')
    ? <a href={cta.href} tabIndex={tabIndex} className={className}>{inner}</a>
    : <Link href={cta.href} tabIndex={tabIndex} className={className}>{inner}</Link>;
}

/** Full-bleed promo deck for the Highlights page. */
export function PromoStage({ slides, label = 'Saplaya highlights' }: { slides: HeroSlide[]; label?: string }) {
  const [active, setActive] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [held, setHeld] = useState(false);
  const [focused, setFocused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);
  const [videoReady, setVideoReady] = useState<Record<string, boolean>>({});
  const reduced = useReducedMotion();
  const videoAllowed = useVideoAllowed();
  const stageRef = useRef<HTMLElement>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const swipe = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const count = slides.length;
  const index = count ? Math.min(active, count - 1) : 0;
  const slide = slides[index];
  const paused = userPaused || hovered || held || focused || !onScreen || !pageVisible || reduced;

  const go = useCallback((next: number) => setActive(((next % count) + count) % count), [count]);

  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { threshold: 0.25 });
    observer.observe(node);
    const visibility = () => setPageVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', visibility);
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', visibility); };
  }, []);

  // Only the active slide's video plays, and only while the stage is on screen.
  useEffect(() => {
    for (const [id, video] of Object.entries(videoRefs.current)) {
      if (!video) continue;
      if (id === slide?.id && onScreen && pageVisible) void video.play().catch(() => {});
      else video.pause();
    }
  }, [slide?.id, onScreen, pageVisible, videoAllowed]);

  if (!slide) return null;
  const look = ACCENTS[slide.accent];
  const duration = slide.durationMs ?? DEFAULT_SLIDE_MS;
  const words = slide.headline.split(/(\s+)/).filter((part) => part.length);
  const highlight = new Set((slide.highlight ?? []).map((word) => word.toLowerCase()));
  const credit = videoAllowed && slide.media.video?.credit && videoReady[slide.id] ? slide.media.video.credit : null;

  return (
    <section
      ref={stageRef}
      aria-roledescription="carousel"
      aria-label={label}
      tabIndex={0}
      className={styles.stage}
      style={{ ['--accent' as string]: look.accent, ['--accent-ink' as string]: look.ink, ['--glow' as string]: look.glow, ['--scrim' as string]: `rgb(${look.scrim})` } as CSSProperties}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget && (event.target as HTMLElement).closest('a,button') === null) return;
        if (event.key === 'ArrowRight') { event.preventDefault(); go(index + 1); }
        else if (event.key === 'ArrowLeft') { event.preventDefault(); go(index - 1); }
        else if (event.key === 'Home') { event.preventDefault(); go(0); }
        else if (event.key === 'End') { event.preventDefault(); go(count - 1); }
      }}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHovered(true); }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') setHovered(false); setHeld(false); swipe.current = null; }}
      onPointerDown={(event) => {
        if (event.pointerType !== 'mouse') setHeld(true);
        swipe.current = { x: event.clientX, y: event.clientY, moved: false };
      }}
      onPointerUp={(event) => {
        setHeld(false);
        const start = swipe.current;
        swipe.current = null;
        if (!start) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          suppressClick.current = true;
          go(index + (dx < 0 ? 1 : -1));
        }
      }}
      onPointerCancel={() => { setHeld(false); swipe.current = null; }}
      onClickCapture={(event) => { if (suppressClick.current) { suppressClick.current = false; event.preventDefault(); event.stopPropagation(); } }}
      onFocus={(event) => { if (event.target !== event.currentTarget) setFocused(true); }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}
    >
      {slides.map((item, position) => {
        const isActive = position === index;
        const near = isActive || position === (index + 1) % count;
        return (
          <div key={item.id} className={styles.layer} data-active={isActive} data-kb={position % 2 ? '2' : '1'} aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element -- fixed-size stage; plain img keeps Ken Burns cheap */}
            <img
              src={item.media.image}
              alt=""
              className={styles.kb}
              style={{ objectPosition: item.media.focus ?? 'center', ['--kb' as string]: `${(item.durationMs ?? DEFAULT_SLIDE_MS) + 4000}ms` }}
              loading={position === 0 ? 'eager' : near ? 'eager' : 'lazy'}
              fetchPriority={position === 0 ? 'high' : 'low'}
              decoding="async"
              draggable={false}
            />
            {videoAllowed && item.media.video && near && (
              <video
                ref={(node) => { videoRefs.current[item.id] = node; }}
                muted
                loop
                playsInline
                autoPlay={isActive}
                preload={isActive ? 'auto' : 'metadata'}
                poster={item.media.image}
                data-ready={Boolean(videoReady[item.id])}
                onPlaying={() => setVideoReady((value) => (value[item.id] ? value : { ...value, [item.id]: true }))}
                style={{ objectPosition: item.media.focus ?? 'center' }}
                disablePictureInPicture
                tabIndex={-1}
              >
                {item.media.video.sources.map((source) => (
                  <source key={source.src} src={source.src} type={source.type} media={source.minWidth ? `(min-width: ${source.minWidth}px)` : undefined} />
                ))}
              </video>
            )}
          </div>
        );
      })}
      <div className={styles.scrim} aria-hidden />
      <div className={styles.glow} aria-hidden />
      <div className={styles.vignette} aria-hidden />
      <div className={styles.frame} aria-hidden />
      {credit && <p className={styles.credit}>{credit}</p>}

      <div className={styles.content}>
        <div key={slide.id} className={styles.panel} role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${count}: ${slide.eyebrow || slide.headline}`} aria-live={paused ? 'polite' : 'off'}>
          {slide.eyebrow && <p className={cn(styles.eyebrow, styles.rise)}>{slide.eyebrow}</p>}
          <h2 className={styles.headline} aria-label={slide.headline}>
            {words.map((word, position) => /^\s+$/.test(word)
              ? <span key={position}> </span>
              : <span key={position} aria-hidden className={styles.word} data-hl={highlight.has(word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ''))} style={{ ['--i' as string]: position / 2 } as CSSProperties}>{word}</span>)}
          </h2>
          {slide.body && <p className={cn(styles.body, styles.rise)} style={{ ['--d' as string]: '380ms' } as CSSProperties}>{slide.body}</p>}
          {slide.ctas.length > 0 && (
            <div className={cn(styles.rise, 'mt-7 flex flex-wrap gap-3')} style={{ ['--d' as string]: '520ms' } as CSSProperties}>
              {slide.ctas.map((cta) => <Cta key={cta.href + cta.label} cta={cta} />)}
            </div>
          )}
        </div>
        {slide.showcase?.length ? (
          <ul key={`shelf-${slide.id}`} className={cn(styles.shelf, 'justify-end')} aria-label="On offer">
            {slide.showcase.slice(0, 3).map((item, position) => (
              <li key={item.id} className={cn(styles.card, styles.frost)} style={{ ['--i' as string]: position } as CSSProperties}>
                <Link href={item.href} className="block" tabIndex={0}>
                  <div className="relative aspect-square bg-white/90">
                    {item.image
                      // eslint-disable-next-line @next/next/no-img-element -- small product photos from the catalog CDN
                      ? <img src={item.image} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-contain p-3" />
                      : null}
                  </div>
                  <div className="px-3.5 py-3">
                    <p className="truncate text-sm font-bold">{item.name}</p>
                    {item.price && <p className="text-sm font-extrabold" style={{ color: 'var(--accent)' }}>{item.price}<span className="font-semibold text-white/70"> / {item.unit}</span></p>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {count > 1 && (
        <div className={styles.bar}>
          <div className={cn(styles.barInner, styles.glassBar)}>
            <button type="button" className={cn(styles.control, 'hidden sm:grid')} onClick={() => go(index - 1)} aria-label="Previous slide"><ChevronLeft size={20} aria-hidden /></button>
            {slides.map((item, position) => (
              <button key={item.id} type="button" className={styles.seg} aria-current={position === index} aria-label={`Slide ${position + 1}: ${item.eyebrow || item.headline}`} onClick={() => go(position)}>
                <span className={styles.label}>{item.eyebrow || item.headline}</span>
                <span className={styles.track}>
                  <span
                    key={position === index ? `run-${index}-${item.id}` : item.id}
                    className={styles.fill}
                    data-state={position < index ? 'done' : position === index ? (reduced ? 'done' : 'run') : 'idle'}
                    data-paused={paused}
                    style={{ ['--d' as string]: `${duration}ms` } as CSSProperties}
                    onAnimationEnd={position === index ? () => go(index + 1) : undefined}
                  />
                </span>
              </button>
            ))}
            <button type="button" className={cn(styles.control, 'hidden sm:grid')} onClick={() => go(index + 1)} aria-label="Next slide"><ChevronRight size={20} aria-hidden /></button>
            {!reduced && (
              <button type="button" className={styles.control} onClick={() => setUserPaused((value) => !value)} aria-label={userPaused ? 'Play slides' : 'Pause slides'} aria-pressed={userPaused}>
                {userPaused ? <Play size={18} aria-hidden /> : <Pause size={18} aria-hidden />}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
