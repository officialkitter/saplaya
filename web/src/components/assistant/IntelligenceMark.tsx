import { useId } from 'react';
import { cn } from '@/lib/format';

/**
 * The Saplaya assistant mark: a deep green disc with a fine gold ring, the Saplaya sprout, and
 * "AI" in gold where the logo has its dot. Keep public/saplaya-intelligence.svg in step.
 */
export function IntelligenceMark({ size = 32, active = false, className }: { size?: number; active?: boolean; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <span className={cn('relative inline-block shrink-0 rounded-full', className)} style={{ width: size, height: size }}>
      {active && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-[#D4AF37]/40" />}
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden className="relative block">
        <defs>
          <radialGradient id={`disc-${id}`} cx="38%" cy="32%" r="75%">
            <stop offset="0%" stopColor="#2E7D32" />
            <stop offset="100%" stopColor="#123F16" />
          </radialGradient>
        </defs>
        <circle cx="50" cy="50" r="47" fill={`url(#disc-${id})`} stroke="#D4AF37" strokeWidth="3" />
        <circle cx="50" cy="50" r="41.5" fill="none" stroke="#D4AF37" strokeOpacity="0.45" strokeWidth="0.9" />
        <g fill="none" stroke="#FFFFFF" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M45 29 V71" />
          <path d="M45.6 45.5 C46.2 36 52.5 30.2 61 29.8 C60.5 38.4 54 44.7 45.6 45.5 Z" />
          <path d="M44.4 56.5 C44 48.2 38.6 41.9 30 41 C30.5 49.2 36 55.7 44.4 56.5 Z" />
        </g>
        <text x="66.5" y="71" textAnchor="middle" fontSize="14.5" fontWeight="700" fill="#D4AF37" fontFamily="Georgia, 'Times New Roman', serif" letterSpacing="1">AI</text>
      </svg>
    </span>
  );
}
