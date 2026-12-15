import { cn } from '@/lib/format';

/**
 * The Saplaya Intelligence mark: the Saplaya sprout tile, with the logo's dot replaced by an
 * "AI" badge and a small spark at the leaf tip.
 */
export function IntelligenceMark({ size = 32, active = false, className }: { size?: number; active?: boolean; className?: string }) {
  return (
    <span className={cn('relative inline-block shrink-0', className)} style={{ width: size, height: size }}>
      {active && <span aria-hidden className="absolute inset-0 animate-ping rounded-[26%] bg-sun/50" />}
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden className="relative block">
        <rect x="6" y="6" width="88" height="88" rx="24" fill="#2E7D32" stroke="#FFD54F" strokeWidth="3" />
        <g fill="none" stroke="#FFFFFF" strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M48 30 V75" />
          <path d="M48.6 47.5 C49.2 37 56 30.8 65.5 30.3 C65 39.8 58 46.6 48.6 47.5 Z" />
          <path d="M47.4 59.5 C47 50.5 41 43.6 31.5 42.6 C32 51.6 38 58.6 47.4 59.5 Z" />
        </g>
        <path d="M77 13.5 Q78.2 19.3 84 20.5 Q78.2 21.7 77 27.5 Q75.8 21.7 70 20.5 Q75.8 19.3 77 13.5 Z" fill="#FFD54F" />
        <rect x="58.5" y="62" width="30" height="21" rx="10.5" fill="#FFB300" stroke="#F7FAF5" strokeWidth="3" />
        <text x="73.5" y="77.4" textAnchor="middle" fontSize="13.5" fontWeight="900" fill="#15261A" fontFamily="ui-rounded, 'SF Pro Rounded', system-ui, sans-serif" letterSpacing="0.4">AI</text>
      </svg>
    </span>
  );
}
