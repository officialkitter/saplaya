/** Retail mode graphic: one woven basket with produce. */
export function BasketGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 180" className={className} fill="none" aria-hidden="true">
      <path d="M52 78c4-48 92-48 96 0" stroke="#B07A3E" strokeWidth="9" strokeLinecap="round" />
      <circle cx="78" cy="78" r="17" fill="#E53935" />
      <circle cx="108" cy="70" r="16" fill="#FFB300" />
      <circle cx="132" cy="84" r="13" fill="#4CAF50" />
      <path d="M118 52c8-12 22-12 26-4-9 1-17 3-26 4z" fill="#2E7D32" />
      <path d="M26 88h148l-14 76a12 12 0 0 1-12 10H52a12 12 0 0 1-12-10L26 88z" fill="#C98F4B" />
      <path d="M26 88h148l-3 17H29l-3-17z" fill="#B07A3E" />
      {[0, 1, 2, 3, 4].map((i) => (
        <path key={i} d={`M${46 + i * 27} 108l-6 58`} stroke="#8A5A26" strokeWidth="3" strokeLinecap="round" opacity="0.55" />
      ))}
      <path d="M36 128h128M42 150h116" stroke="#8A5A26" strokeWidth="3" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
}

/** Wholesale mode graphic: stacked wooden crates. */
export function CratesGraphic({ className }: { className?: string }) {
  const Crate = ({ x, y }: { x: number; y: number }) => (
    <g transform={`translate(${x} ${y})`}>
      <rect width="84" height="46" rx="5" fill="#C98F4B" stroke="#8A5A26" strokeWidth="3" />
      <path d="M0 15h84M0 31h84" stroke="#8A5A26" strokeWidth="3" />
      <rect x="9" y="-2" width="7" height="50" fill="#8A5A26" opacity="0.5" />
      <rect x="68" y="-2" width="7" height="50" fill="#8A5A26" opacity="0.5" />
    </g>
  );
  return (
    <svg viewBox="0 0 200 180" className={className} fill="none" aria-hidden="true">
      <circle cx="62" cy="58" r="13" fill="#E53935" />
      <circle cx="84" cy="54" r="12" fill="#E53935" />
      <circle cx="136" cy="62" r="13" fill="#FFB300" />
      <circle cx="154" cy="58" r="11" fill="#FFB300" />
      <Crate x={58} y={64} />
      <Crate x={12} y={112} />
      <Crate x={104} y={112} />
    </svg>
  );
}

/** 404: an empty basket and a magnifying glass looking for the page. */
export function LostBasketGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 180" className={className} fill="none" aria-hidden="true">
      <ellipse cx="112" cy="166" rx="86" ry="8" fill="#E3EBE0" />
      <path d="M54 84c4-44 84-44 88 0" stroke="#B07A3E" strokeWidth="8" strokeLinecap="round" />
      <path d="M30 92h132l-12 66a11 11 0 0 1-11 9H53a11 11 0 0 1-11-9L30 92z" fill="#C98F4B" />
      <path d="M30 92h132l-3 15H33l-3-15z" fill="#B07A3E" />
      <path d="M50 116l-5 44M76 116l-3 44M102 116v44M128 116l3 44M152 116l-5 44" stroke="#8A5A26" strokeWidth="3" strokeLinecap="round" opacity="0.5" />
      <circle cx="176" cy="64" r="30" fill="#FFF8E1" stroke="#15261A" strokeWidth="7" />
      <path d="M198 86l26 26" stroke="#15261A" strokeWidth="10" strokeLinecap="round" />
      <path d="M167 55c0-10 18-10 18 0 0 7-9 7-9 14" stroke="#15261A" strokeWidth="5" strokeLinecap="round" />
      <circle cx="176" cy="78" r="3.5" fill="#15261A" />
      <circle cx="40" cy="40" r="8" fill="#4CAF50" opacity="0.5" />
      <circle cx="220" cy="150" r="6" fill="#FFB300" opacity="0.6" />
    </svg>
  );
}

/** 401/403: a crate closed with a padlock. */
export function LockedCrateGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 180" className={className} fill="none" aria-hidden="true">
      <ellipse cx="120" cy="166" rx="90" ry="8" fill="#E3EBE0" />
      <rect x="40" y="70" width="160" height="90" rx="8" fill="#C98F4B" stroke="#8A5A26" strokeWidth="4" />
      <path d="M40 100h160M40 130h160" stroke="#8A5A26" strokeWidth="4" />
      <rect x="56" y="66" width="12" height="98" fill="#8A5A26" opacity="0.45" />
      <rect x="172" y="66" width="12" height="98" fill="#8A5A26" opacity="0.45" />
      <circle cx="86" cy="58" r="14" fill="#E53935" />
      <circle cx="152" cy="60" r="12" fill="#FFB300" />
      <path d="M104 92V78a16 16 0 0 1 32 0v14" stroke="#15261A" strokeWidth="8" strokeLinecap="round" />
      <rect x="94" y="90" width="52" height="42" rx="9" fill="#2E7D32" />
      <circle cx="120" cy="107" r="6" fill="#FFF8E1" />
      <path d="M120 111v10" stroke="#FFF8E1" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

/** 500: a tipped-over basket with spilled produce. */
export function SpilledBasketGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 180" className={className} fill="none" aria-hidden="true">
      <ellipse cx="120" cy="166" rx="100" ry="8" fill="#E3EBE0" />
      <g transform="rotate(-24 90 120)">
        <path d="M44 96c4-40 76-40 80 0" stroke="#B07A3E" strokeWidth="8" strokeLinecap="round" />
        <path d="M22 102h124l-11 60a10 10 0 0 1-10 8H43a10 10 0 0 1-10-8L22 102z" fill="#C98F4B" />
        <path d="M22 102h124l-3 14H25l-3-14z" fill="#B07A3E" />
        <path d="M44 124l-4 38M70 124l-2 38M96 124v38M122 124l3 38" stroke="#8A5A26" strokeWidth="3" strokeLinecap="round" opacity="0.5" />
      </g>
      <circle cx="150" cy="150" r="15" fill="#E53935" />
      <circle cx="184" cy="154" r="12" fill="#FFB300" />
      <circle cx="210" cy="146" r="10" fill="#4CAF50" />
      <path d="M150 135c4-8 12-9 16-5-6 1-11 3-16 5z" fill="#2E7D32" />
      <path d="M176 40l6 14M196 34l-2 15M212 52l-12 8" stroke="#FFB300" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
