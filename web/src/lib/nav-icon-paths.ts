/**
 * Saplaya navigation icons: one consistent line set drawn on a 24px grid with a 1.75 stroke,
 * round joins and no fills except small accents. The mobile app keeps an identical copy in
 * mobile/src/lib/nav-icon-paths.ts so both look the same; change both together.
 */
export type NavIconName =
  | 'home' | 'market' | 'highlights' | 'track' | 'orders' | 'list' | 'account' | 'cart'
  | 'farm' | 'vendor' | 'more' | 'pantry';

export type NavIconShape = {
  /** Stroked outlines. */
  paths: string[];
  /** Small solid accents (dots, the Highlights star). */
  fills?: string[];
  /** Stroked circles: [cx, cy, r]. */
  circles?: [number, number, number][];
};

/** A five-point star centred on (cx, cy), used as the Highlights mark inside its tag. */
function star(cx: number, cy: number, outer: number, inner: number) {
  const points: string[] = [];
  for (let index = 0; index < 10; index += 1) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = (Math.PI / 5) * index - Math.PI / 2;
    points.push(`${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cy + radius * Math.sin(angle)).toFixed(2)}`);
  }
  return `M${points.join('L')}Z`;
}

export const NAV_ICONS: Record<NavIconName, NavIconShape> = {
  home: {
    paths: ['M3.5 10.2 12 3.5l8.5 6.7', 'M5.5 8.8V19.5a1 1 0 0 0 1 1H10v-5.5h4v5.5h3.5a1 1 0 0 0 1-1V8.8'],
  },
  market: {
    paths: [
      'M4.6 3.5h14.8L21 8.6a2.6 2.6 0 0 1-4.5 1.8 2.9 2.9 0 0 1-4.5 0 2.9 2.9 0 0 1-4.5 0A2.6 2.6 0 0 1 3 8.6Z',
      'M5 11.6v7.9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7.9',
      'M10 20.5v-4.8h4v4.8',
    ],
  },
  // A price tag holding a star: today's picks and offers. Drawn fresh, not a medal or ribbon.
  // A price tag hanging free on a loose cord threaded through its hole; the app swings it gently.
  highlights: {
    paths: [
      'M12 6.4l5.6 4.3v8.9a1.6 1.6 0 0 1-1.6 1.6H8a1.6 1.6 0 0 1-1.6-1.6v-8.9Z',
      'M12 9.9c-1.4-2.3-.4-4.1.5-5.5.7-1.1.3-2.1-.6-2.8',
    ],
    fills: [star(12, 16.6, 2.8, 1.15)],
    circles: [[12, 11.1, 1.2]],
  },
  // Cooking oil and pantry goods: a bottle with a drop on its label.
  pantry: {
    paths: [
      'M10 2.6h4V5h-4Z',
      'M10.2 5v1.4c0 .7-.3 1.2-.9 1.7C8 9.1 7.2 10.5 7.2 12v7.4a2 2 0 0 0 2 2h5.6a2 2 0 0 0 2-2V12c0-1.5-.8-2.9-2.1-3.9-.6-.5-.9-1-.9-1.7V5',
    ],
    fills: ['M12 12.3c1.3 1.6 2 2.7 2 3.6a2 2 0 0 1-4 0c0-.9.7-2 2-3.6Z'],
  },
  track: {
    paths: ['M2.5 6.5a1 1 0 0 1 1-1h9.5a1 1 0 0 1 1 1v10H2.5Z', 'M14 9.5h3.6l3.9 3.9v3.1H14', 'M9 16.5h6'],
    circles: [[6.5, 17.6, 1.9], [17.4, 17.6, 1.9]],
  },
  orders: {
    paths: ['M12 3 20.5 7.5v9L12 21l-8.5-4.5v-9Z', 'M3.5 7.5 12 12l8.5-4.5', 'M12 12v9', 'M7.8 5.2l8.5 4.6'],
  },
  list: {
    paths: ['M9 4.5h6', 'M8 3.5h8a1 1 0 0 1 1 1V6H7V4.5a1 1 0 0 1 1-1Z', 'M7 5H5.5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1H17', 'm8 11.5 1.5 1.5 2.5-2.5', 'M14 12h3', 'm8 16.5 1.5 1.5 2.5-2.5', 'M14 17h3'],
  },
  account: {
    paths: ['M4.5 20.5a7.5 7.5 0 0 1 15 0'],
    circles: [[12, 8, 4]],
  },
  cart: {
    paths: ['M2.5 3.5h2.2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h9.1a1.5 1.5 0 0 0 1.5-1.1l1.6-7.3H5.6'],
    circles: [[9.5, 19.5, 1.4], [17, 19.5, 1.4]],
  },
  farm: {
    paths: ['M3 20.5h18', 'M5 20.5V11l5-3.5 5 3.5v9.5', 'M9 20.5v-4.5h2v4.5', 'M15 20.5V6.5a2.5 2.5 0 0 1 5 0v14'],
  },
  vendor: {
    paths: [
      'M3.5 9.5 5 4.5h14l1.5 5',
      'M3.5 9.5h17v1a2.8 2.8 0 0 1-5.6 0 2.9 2.9 0 0 1-5.8 0 2.8 2.8 0 0 1-5.6 0Z',
      'M5 13.2v7.3h14v-7.3',
      'M8.5 20.5v-3.5h7v3.5',
    ],
  },
  more: {
    paths: [],
    fills: ['M5 12a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0Z', 'M10.4 12a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0Z', 'M15.8 12a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0Z'],
  },
};
