'use client';

import { Moon, PartyPopper, Star, TreePine, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { currentOccasion, tanzaniaDay, type Occasion, type OccasionTheme } from '@/lib/occasions';
import styles from './seasonal.module.css';

const LOOK: Record<OccasionTheme, { bar: string; ink: string; icon: typeof Star }> = {
  christmas: { bar: 'linear-gradient(90deg, #14451A, #1B5E20 45%, #7A1F1F)', ink: '#FFFFFF', icon: TreePine },
  new_year: { bar: 'linear-gradient(90deg, #15261A, #1B5E20)', ink: '#FFFFFF', icon: PartyPopper },
  // Tanzania's flag colours, as a thin stripe under a green bar.
  national: { bar: '#1B5E20', ink: '#FFFFFF', icon: Star },
  eid: { bar: 'linear-gradient(90deg, #0F3D2A, #1B5E20)', ink: '#FFFFFF', icon: Moon },
  celebration: { bar: '#1B5E20', ink: '#FFFFFF', icon: Star },
};

/** Stars and soft flakes, placed the same way on every visit so the page never jumps. */
function christmasFlakes(count: number) {
  return Array.from({ length: count }, (_, index) => {
    const seed = (index * 9301 + 49297) % 233280 / 233280;
    const star = index % 3 === 0;
    return {
      star,
      style: {
        '--x': `${Math.round((index / count) * 100 + seed * 6) % 100}%`,
        '--size': `${star ? 10 + Math.round(seed * 8) : 5 + Math.round(seed * 5)}px`,
        '--o': (star ? 0.75 : 0.55 + seed * 0.3).toFixed(2),
        '--d': `${11 + Math.round(seed * 9)}s`,
        '--delay': `${-Math.round(seed * 18)}s`,
        '--spin': `${star ? 200 + Math.round(seed * 160) : 0}deg`,
      } as CSSProperties,
    };
  });
}

function confettiPieces(count: number) {
  const colours = ['#FFD54F', '#2E7D32', '#FFFFFF', '#FFB300', '#66BB6A'];
  return Array.from({ length: count }, (_, index) => {
    const seed = (index * 7919 + 104729) % 1000 / 1000;
    return {
      '--x': `${Math.round(seed * 100)}%`,
      '--c': colours[index % colours.length],
      '--d': `${2.4 + seed * 1.6}s`,
      '--delay': `${(index % 10) * 0.06}s`,
      '--dx': `${Math.round((seed - 0.5) * 220)}px`,
      '--spin': `${360 + Math.round(seed * 540)}deg`,
    } as CSSProperties;
  });
}

/**
 * Celebrates the day: a greeting ribbon at the top, falling gold stars at Christmas and a short
 * confetti burst at the New Year. Never on staff pages, never over dialogs, and off for people
 * who ask their device for less motion.
 */
export function SeasonalLayer() {
  const pathname = usePathname() ?? '/';
  const staff = /^\/(admin|staff|farmer)(\/|$)/.test(pathname);
  const [occasion, setOccasion] = useState<Occasion | null>(null);
  const [hidden, setHidden] = useState(true);
  const [burst, setBurst] = useState(false);

  useEffect(() => {
    const day = tanzaniaDay();
    setOccasion(currentOccasion(day, []));
    const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
    if (!apiUrl) return;
    let live = true;
    fetch(`${apiUrl}/occasions`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => { if (live && body) setOccasion(currentOccasion(day, body.occasions)); })
      .catch(() => {});
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!occasion) return;
    let dismissed = false;
    try { dismissed = window.sessionStorage.getItem(`saplaya.occasion.${occasion.id}`) === 'closed'; } catch { /* private mode */ }
    setHidden(dismissed);
    if (occasion.theme === 'new_year') {
      let seen = false;
      try { seen = window.sessionStorage.getItem(`saplaya.confetti.${occasion.id}`) === '1'; window.sessionStorage.setItem(`saplaya.confetti.${occasion.id}`, '1'); } catch { /* private mode */ }
      if (!seen) {
        setBurst(true);
        const timer = window.setTimeout(() => setBurst(false), 4500);
        return () => window.clearTimeout(timer);
      }
    }
  }, [occasion]);

  const flakes = useMemo(() => christmasFlakes(18), []);
  const pieces = useMemo(() => confettiPieces(60), []);

  if (!occasion || staff) return null;
  const look = LOOK[occasion.theme];
  const Icon = look.icon;
  const close = () => {
    setHidden(true);
    try { window.sessionStorage.setItem(`saplaya.occasion.${occasion.id}`, 'closed'); } catch { /* private mode */ }
  };

  return (
    <>
      {!hidden && (
        <div role="note" aria-label={occasion.title} className={styles.ribbon} style={{ background: look.bar, color: look.ink }}>
          <div className="mx-auto flex min-h-10 max-w-7xl items-center gap-3 px-4 py-1.5 text-sm sm:px-6">
            <Icon size={18} aria-hidden className={`${styles.twinkle} shrink-0 text-[#FFD54F]`} />
            <p className="min-w-0 flex-1 truncate">
              <span className="font-serif text-[15px] font-bold">{occasion.title}</span>
              {occasion.message && <span className="hidden text-white/85 sm:inline">{'  ·  '}{occasion.message}</span>}
            </p>
            <button type="button" onClick={close} aria-label="Close greeting" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white">
              <X size={16} aria-hidden />
            </button>
          </div>
          {occasion.theme === 'national' && (
            <div aria-hidden className="flex h-1">
              <span className="flex-1 bg-[#1EB53A]" /><span className="w-3 bg-[#FCD116]" /><span className="w-6 bg-[#000000]" /><span className="w-3 bg-[#FCD116]" /><span className="flex-1 bg-[#00A3DD]" />
            </div>
          )}
        </div>
      )}
      {occasion.theme === 'christmas' && !hidden && (
        <div className={styles.sky} aria-hidden>
          {flakes.map((flake, index) => (
            <span key={index} className={styles.flake} style={flake.style}>
              <span>
                {flake.star ? (
                  <svg viewBox="0 0 24 24" width="100%" height="100%"><path fill="#FFD54F" d="M12 1.5l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.8-6.2 3.8 1.6-7L2 8.7l7.1-.6z" /></svg>
                ) : (
                  <svg viewBox="0 0 10 10" width="100%" height="100%"><circle cx="5" cy="5" r="4" fill="#FFFFFF" stroke="#C8E6C9" strokeWidth="1" /></svg>
                )}
              </span>
            </span>
          ))}
        </div>
      )}
      {burst && (
        <div className={styles.sky} aria-hidden>
          {pieces.map((style, index) => <span key={index} className={styles.confetti} style={style} />)}
        </div>
      )}
    </>
  );
}
