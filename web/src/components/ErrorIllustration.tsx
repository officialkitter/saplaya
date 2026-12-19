import type { ReactNode } from 'react';
import type { ErrorKind } from '@/components/error-layout';

/**
 * Hand-drawn scenes for the error pages. One market vendor, a few strokes, the brand's green and
 * yellow. Each scene tells the error as a small human moment instead of a warning sign.
 */

const INK = '#13201A';
const LEAF = '#2E7D32';
const LEAF_DEEP = '#1B5E20';
const SOFT = '#E8F5E9';
const SUN = '#FFD54F';
const SUN_DEEP = '#F9A825';
const SKIN = '#9A6243';
const TOMATO = '#E5533D';
const PAPER = '#FFFDF6';

const stroke = { stroke: INK, strokeWidth: 3, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };

type Arm = [number, number, number, number]; // elbow x,y then hand x,y, relative to the shoulder

/** The vendor. (x, y) is where the feet meet the ground. */
function Vendor({ x, y = 188, left, right, look = 0, sit = false, children }: { x: number; y?: number; left: Arm; right: Arm; look?: number; sit?: boolean; children?: ReactNode }) {
  const hip = sit ? y - 30 : y - 40;
  const shoulder = hip - 40;
  const head = shoulder - 20;
  const sl = { x: x - 15, y: shoulder + 6 };
  const sr = { x: x + 15, y: shoulder + 6 };
  return (
    <g className="ep-vendor">
      {/* legs */}
      {sit ? (
        <>
          <path d={`M${x - 8} ${hip} q 14 2 22 4 l 0 26`} {...stroke} />
          <path d={`M${x + 6} ${hip} q 14 2 22 4 l 2 26`} {...stroke} />
        </>
      ) : (
        <>
          <path d={`M${x - 7} ${hip} l -3 40`} {...stroke} />
          <path d={`M${x + 7} ${hip} l 3 40`} {...stroke} />
        </>
      )}
      {/* body: a green market coat with a yellow apron */}
      <path d={`M${x - 17} ${hip + 2} C ${x - 19} ${shoulder + 18}, ${x - 16} ${shoulder}, ${x} ${shoulder - 1} C ${x + 16} ${shoulder}, ${x + 19} ${shoulder + 18}, ${x + 17} ${hip + 2} Z`} fill={LEAF} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
      <path d={`M${x - 9} ${shoulder + 14} h 18 v ${hip - shoulder - 12} h -18 Z`} fill={SUN} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
      {/* arms */}
      <path d={`M${sl.x} ${sl.y} Q ${sl.x + left[0]} ${sl.y + left[1]} ${sl.x + left[2]} ${sl.y + left[3]}`} {...stroke} />
      <path d={`M${sr.x} ${sr.y} Q ${sr.x + right[0]} ${sr.y + right[1]} ${sr.x + right[2]} ${sr.y + right[3]}`} {...stroke} />
      <circle cx={sl.x + left[2]} cy={sl.y + left[3]} r={3.6} fill={SKIN} stroke={INK} strokeWidth={2} />
      <circle cx={sr.x + right[2]} cy={sr.y + right[3]} r={3.6} fill={SKIN} stroke={INK} strokeWidth={2} />
      {/* head with a head wrap */}
      <circle cx={x} cy={head} r={14} fill={SKIN} stroke={INK} strokeWidth={3} />
      <path d={`M${x - 14} ${head - 3} C ${x - 14} ${head - 20}, ${x + 14} ${head - 20}, ${x + 14} ${head - 3} C ${x + 6} ${head - 8}, ${x - 6} ${head - 8}, ${x - 14} ${head - 3} Z`} fill={SUN_DEEP} stroke={INK} strokeWidth={2.6} strokeLinejoin="round" />
      <circle cx={x - 4.5 + look} cy={head + 2} r={1.7} fill={INK} />
      <circle cx={x + 4.5 + look} cy={head + 2} r={1.7} fill={INK} />
      <path d={`M${x - 4 + look} ${head + 7.5} q 4 3 8 0`} stroke={INK} strokeWidth={2} strokeLinecap="round" fill="none" />
      {children}
    </g>
  );
}

function Ground({ from = 34, to = 286, y = 188 }: { from?: number; to?: number; y?: number }) {
  return (
    <g>
      <ellipse cx={(from + to) / 2} cy={y + 6} rx={(to - from) / 2} ry={9} fill={SOFT} />
      <path d={`M${from} ${y} H ${to}`} {...stroke} strokeWidth={2.4} />
      <path d={`M${from + 18} ${y} l -3 -7 M${from + 24} ${y} l 1 -8 M${to - 30} ${y} l -2 -7 M${to - 24} ${y} l 2 -8`} stroke={LEAF} strokeWidth={2.2} strokeLinecap="round" />
    </g>
  );
}

function Crate({ x, y = 188, w = 70, h = 40, children }: { x: number; y?: number; w?: number; h?: number; children?: ReactNode }) {
  return (
    <g>
      {children}
      <rect x={x} y={y - h} width={w} height={h} rx={5} fill="#D7A86E" stroke={INK} strokeWidth={3} />
      <path d={`M${x + 4} ${y - h / 2} H ${x + w - 4} M${x + w / 3} ${y - h + 4} V ${y - 4} M${x + (2 * w) / 3} ${y - h + 4} V ${y - 4}`} stroke={INK} strokeWidth={2} strokeLinecap="round" opacity={0.35} />
    </g>
  );
}

function Tomato({ x, y, r = 9, className }: { x: number; y: number; r?: number; className?: string }) {
  return (
    <g className={className}>
      <circle cx={x} cy={y} r={r} fill={TOMATO} stroke={INK} strokeWidth={2.4} />
      <path d={`M${x - 4} ${y - r + 1} l 4 3 l 4 -3`} stroke={LEAF} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </g>
  );
}

function Leaf({ x, y, rotate = 0, className }: { x: number; y: number; rotate?: number; className?: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate})`} className={className}>
      <path d="M0 0 C 6 -10, 18 -10, 22 0 C 16 8, 6 8, 0 0 Z" fill={LEAF} stroke={INK} strokeWidth={2} strokeLinejoin="round" />
      <path d="M2 0 H 18" stroke={SOFT} strokeWidth={1.6} strokeLinecap="round" />
    </g>
  );
}

function Bubble({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <g className="ep-float">
      <path d={`M${x - 22} ${y - 18} h 44 a 10 10 0 0 1 10 10 v 12 a 10 10 0 0 1 -10 10 h -26 l -9 9 l 1 -9 h -10 a 10 10 0 0 1 -10 -10 v -12 a 10 10 0 0 1 10 -10 Z`} fill={PAPER} stroke={INK} strokeWidth={2.6} strokeLinejoin="round" />
      <text x={x} y={y + 8} textAnchor="middle" fontFamily="Bricolage Grotesque, Figtree, system-ui, sans-serif" fontWeight={800} fontSize={20} fill={LEAF_DEEP}>{children}</text>
    </g>
  );
}

function Scene({ kind }: { kind: ErrorKind }) {
  switch (kind) {
    case 'not-found':
      return (
        <>
          <Ground />
          <Crate x={168} w={82} h={44} />
          <Leaf x={238} y={118} rotate={-24} className="ep-drift" />
          <Vendor x={112} left={[-6, 22, 2, 42]} right={[30, -6, 44, 2]} look={2}>
            {/* magnifying glass */}
            <g className="ep-scan">
              <circle cx={176} cy={104} r={15} fill={PAPER} fillOpacity={0.7} stroke={INK} strokeWidth={3} />
              <path d="M165 115 L 155 126" {...stroke} strokeWidth={4} />
            </g>
          </Vendor>
          <Bubble x={112} y={34}>?</Bubble>
        </>
      );
    case 'unauthorized':
      return (
        <>
          <Ground />
          <g>
            <rect x={176} y={70} width={74} height={118} rx={8} fill={PAPER} stroke={INK} strokeWidth={3} />
            <rect x={186} y={80} width={54} height={44} rx={4} fill={SOFT} stroke={INK} strokeWidth={2} />
            <circle cx={238} cy={140} r={4} fill={INK} />
            {/* padlock */}
            <g className="ep-swing">
              <path d="M205 142 v -10 a 8 8 0 0 1 16 0 v 10" {...stroke} strokeWidth={3} />
              <rect x={199} y={142} width={28} height={22} rx={5} fill={SUN} stroke={INK} strokeWidth={3} />
              <circle cx={213} cy={152} r={2.6} fill={INK} />
            </g>
          </g>
          <Vendor x={116} left={[-6, 22, 0, 42]} right={[22, 4, 40, -6]} look={2}>
            <g className="ep-float">
              <circle cx={162} cy={98} r={6} fill="none" stroke={SUN_DEEP} strokeWidth={3.4} />
              <path d="M168 98 h 13 m -5 0 v 6 m -5 -6 v 4" stroke={SUN_DEEP} strokeWidth={3.4} strokeLinecap="round" />
            </g>
          </Vendor>
        </>
      );
    case 'forbidden':
      return (
        <>
          <Ground />
          <g>
            <path d="M168 188 V 86 M262 188 V 86" {...stroke} strokeWidth={3.4} />
            {[180, 194, 208, 222, 236, 250].map((bar) => <path key={bar} d={`M${bar} 188 V 100`} stroke={INK} strokeWidth={2.4} strokeLinecap="round" />)}
            <path d="M168 100 H 262 M168 150 H 262" {...stroke} strokeWidth={3} />
            <g className="ep-swing">
              <path d="M196 100 l 0 -12 M234 100 l 0 -12" stroke={INK} strokeWidth={2} />
              <rect x={186} y={66} width={58} height={24} rx={5} fill={SUN} stroke={INK} strokeWidth={2.6} />
              <text x={215} y={83} textAnchor="middle" fontFamily="Figtree, system-ui, sans-serif" fontWeight={800} fontSize={11} fill={INK}>STAFF</text>
            </g>
          </g>
          <Vendor x={110} left={[-6, 22, 0, 42]} right={[16, -18, 22, -38]} look={-1} />
        </>
      );
    case 'server':
      return (
        <>
          <Ground />
          {/* tipped basket */}
          <g transform="rotate(-24 222 160)">
            <path d="M190 140 h 64 l -8 40 h -48 Z" fill="#D7A86E" stroke={INK} strokeWidth={3} strokeLinejoin="round" />
            <path d="M196 152 h 52 M199 166 h 46" stroke={INK} strokeWidth={2} opacity={0.35} strokeLinecap="round" />
            <path d="M200 140 q 22 -30 44 0" {...stroke} />
          </g>
          <Tomato x={170} y={176} className="ep-roll" />
          <Tomato x={146} y={70} r={8} className="ep-fall" />
          <Tomato x={186} y={56} r={7} className="ep-fall ep-late" />
          <Vendor x={98} left={[-4, -22, 10, -40]} right={[22, -18, 40, -34]} look={3} />
        </>
      );
    case 'unavailable':
      return (
        <>
          <Ground />
          {/* market stall */}
          <path d="M150 188 V 84 M276 188 V 84" {...stroke} strokeWidth={3.4} />
          <path d="M142 84 H 284 L 276 64 H 150 Z" fill={LEAF} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
          <path d="M142 84 q 12 14 24 0 q 12 14 24 0 q 12 14 24 0 q 12 14 24 0 q 12 14 24 0 q 12 14 24 0" fill={SUN} stroke={INK} strokeWidth={2.6} strokeLinejoin="round" />
          <rect x={160} y={140} width={106} height={14} rx={4} fill="#D7A86E" stroke={INK} strokeWidth={2.6} />
          <g className="ep-swing">
            <path d="M196 110 l 6 -10 l 6 10" stroke={INK} strokeWidth={2} fill="none" />
            <rect x={170} y={110} width={68} height={22} rx={4} fill={PAPER} stroke={INK} strokeWidth={2.4} />
            <text x={204} y={125} textAnchor="middle" fontFamily="Figtree, system-ui, sans-serif" fontWeight={800} fontSize={9.5} letterSpacing={0.4} fill={LEAF_DEEP}>BACK SOON</text>
          </g>
          <Vendor x={96} left={[-6, 22, 0, 42]} right={[20, -10, 36, -26]} look={2}>
            <g className="ep-tool">
              <path d="M146 86 l 14 -14" stroke={INK} strokeWidth={4} strokeLinecap="round" />
              <path d="M156 66 a 7 7 0 1 0 10 10 l -4 -1 l -1 -4 Z" fill={SUN_DEEP} stroke={INK} strokeWidth={2.2} strokeLinejoin="round" />
            </g>
          </Vendor>
        </>
      );
    case 'timeout':
      return (
        <>
          <Ground />
          <Crate x={76} w={58} h={30} />
          {/* hourglass */}
          <g className="ep-turn">
            <path d="M190 70 H 246 M190 186 H 246" {...stroke} strokeWidth={4} />
            <path d="M196 72 C 196 110, 240 110, 240 72 M196 184 C 196 146, 240 146, 240 184" fill={PAPER} stroke={INK} strokeWidth={3} />
            <path d="M200 76 C 204 96, 232 96, 236 76 Z" fill={SUN} />
            <path d="M202 182 C 208 166, 228 166, 234 182 Z" fill={SUN} />
            <path d="M218 112 V 166" stroke={SUN_DEEP} strokeWidth={2} strokeDasharray="2 5" strokeLinecap="round" className="ep-sand" />
          </g>
          <Vendor x={104} y={188} sit left={[-10, 18, 4, 30]} right={[16, 12, 30, 4]} look={3} />
          <Bubble x={92} y={30}>…</Bubble>
        </>
      );
    case 'rate-limit':
      return (
        <>
          <Ground />
          <Crate x={176} w={76} h={32} />
          <Crate x={182} y={156} w={64} h={30} />
          <Crate x={188} y={126} w={52} h={28} />
          <Tomato x={214} y={90} r={9} className="ep-wobble" />
          <Vendor x={112} left={[-6, 22, 0, 42]} right={[22, -14, 38, -30]} look={2} />
        </>
      );
    case 'bad-request':
      return (
        <>
          <Ground />
          <Vendor x={118} left={[10, 8, 34, -2]} right={[14, 8, 40, -4]} look={3}>
            <g className="ep-float">
              <path d="M140 60 l 44 -4 l 4 54 l -44 6 Z" fill={PAPER} stroke={INK} strokeWidth={2.6} strokeLinejoin="round" />
              <path d="M150 72 l 24 -2 M151 84 l 18 -2 M152 96 l 26 -3" stroke={INK} strokeWidth={2} strokeLinecap="round" opacity={0.45} />
              <path d="M170 92 l 10 -1" stroke={TOMATO} strokeWidth={2.4} strokeLinecap="round" />
            </g>
          </Vendor>
          <Bubble x={226} y={52}>?</Bubble>
        </>
      );
    case 'payment':
      return (
        <>
          <Ground />
          <g className="ep-float">
            <path d="M186 64 h 62 v 98 l -8 -6 l -8 6 l -8 -6 l -8 6 l -8 -6 l -8 6 l -8 -6 l -8 6 Z" fill={PAPER} stroke={INK} strokeWidth={2.6} strokeLinejoin="round" />
            <path d="M196 82 h 34 M196 96 h 24 M196 110 h 30" stroke={INK} strokeWidth={2} strokeLinecap="round" opacity={0.45} />
            <path d="M196 132 h 42" stroke={LEAF} strokeWidth={3} strokeLinecap="round" />
          </g>
          <circle cx={162} cy={170} r={11} fill={SUN} stroke={INK} strokeWidth={2.6} className="ep-roll" />
          <Vendor x={104} left={[-6, 22, 0, 42]} right={[22, -4, 42, -12]} look={2} />
        </>
      );
    default:
      return (
        <>
          <Ground />
          <Vendor x={160} left={[-6, 22, 0, 42]} right={[6, 22, 0, 42]} />
        </>
      );
  }
}

export function ErrorIllustration({ kind, className }: { kind: ErrorKind; className?: string }) {
  return (
    <svg viewBox="0 0 320 210" role="img" aria-hidden className={className}>
      <style>{`
        .ep-float { animation: ep-float 4.5s ease-in-out infinite; transform-box: fill-box; }
        .ep-swing { animation: ep-swing 3.6s ease-in-out infinite; transform-box: fill-box; transform-origin: 50% 0; }
        .ep-scan { animation: ep-scan 3.2s ease-in-out infinite; transform-box: fill-box; transform-origin: 80% 90%; }
        .ep-drift { animation: ep-drift 6s ease-in-out infinite; transform-box: fill-box; }
        .ep-fall { animation: ep-fall 2.6s cubic-bezier(.45,0,.55,1) infinite; transform-box: fill-box; }
        .ep-late { animation-delay: 1.1s; }
        .ep-roll { animation: ep-roll 3.4s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
        .ep-tool { animation: ep-tool 1.6s ease-in-out infinite; transform-box: fill-box; transform-origin: 0% 100%; }
        .ep-turn { animation: ep-turn 7s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
        .ep-sand { animation: ep-sand 1.2s linear infinite; }
        .ep-wobble { animation: ep-wobble 2.4s ease-in-out infinite; transform-box: fill-box; transform-origin: 50% 100%; }
        @keyframes ep-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
        @keyframes ep-swing { 0%, 100% { transform: rotate(-4deg); } 50% { transform: rotate(4deg); } }
        @keyframes ep-scan { 0%, 100% { transform: rotate(0deg); } 50% { transform: rotate(-10deg) translateX(-4px); } }
        @keyframes ep-drift { 0%, 100% { transform: translate(0, 0) rotate(0deg); } 50% { transform: translate(-8px, 6px) rotate(-12deg); } }
        @keyframes ep-fall { 0% { transform: translateY(-6px); opacity: 0; } 15% { opacity: 1; } 70% { transform: translateY(26px); opacity: 1; } 100% { transform: translateY(30px); opacity: 0; } }
        @keyframes ep-roll { 0%, 100% { transform: translateX(0) rotate(0deg); } 50% { transform: translateX(-10px) rotate(-60deg); } }
        @keyframes ep-tool { 0%, 100% { transform: rotate(0deg); } 50% { transform: rotate(-16deg); } }
        @keyframes ep-turn { 0%, 80% { transform: rotate(0deg); } 92%, 100% { transform: rotate(180deg); } }
        @keyframes ep-sand { to { stroke-dashoffset: -7; } }
        @keyframes ep-wobble { 0%, 100% { transform: rotate(-6deg); } 50% { transform: rotate(6deg); } }
        @media (prefers-reduced-motion: reduce) { .ep-float, .ep-swing, .ep-scan, .ep-drift, .ep-fall, .ep-roll, .ep-tool, .ep-turn, .ep-sand, .ep-wobble { animation: none; } }
      `}</style>
      <Scene kind={kind} />
    </svg>
  );
}
