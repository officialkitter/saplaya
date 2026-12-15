import { cn } from '@/lib/format';

/**
 * The Saplaya assistant mark, in the platform colours only (green, yellow, white): a green disc
 * with a yellow ring, the white Saplaya sprout, and "AI" in yellow where the logo has its dot.
 * Keep public/saplaya-intelligence.svg in step.
 */
export function IntelligenceMark({ size = 32, active = false, className }: { size?: number; active?: boolean; className?: string }) {
  return (
    <span className={cn('relative inline-block shrink-0 rounded-full', className)} style={{ width: size, height: size }}>
      {active && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-sun/60" />}
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden className="relative block">
        <circle cx="50" cy="50" r="47" fill="#2E7D32" stroke="#FFD54F" strokeWidth="3.5" />
        <circle cx="50" cy="50" r="41" fill="none" stroke="#FFD54F" strokeOpacity="0.55" strokeWidth="1" />
        <g fill="none" stroke="#FFFFFF" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M45 29 V71" />
          <path d="M45.6 45.5 C46.2 36 52.5 30.2 61 29.8 C60.5 38.4 54 44.7 45.6 45.5 Z" />
          <path d="M44.4 56.5 C44 48.2 38.6 41.9 30 41 C30.5 49.2 36 55.7 44.4 56.5 Z" />
        </g>
        <text x="66.5" y="71" textAnchor="middle" fontSize="14.5" fontWeight="700" fill="#FFD54F" fontFamily="Georgia, 'Times New Roman', serif" letterSpacing="1">AI</text>
      </svg>
    </span>
  );
}
