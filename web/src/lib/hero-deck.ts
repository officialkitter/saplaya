/**
 * The Highlights hero ("promo deck"): a typed, CMS-ready description of every slide.
 *
 * Staff can later send the same shape from the API (see `parseHeroDeck`) to swap banners,
 * videos and announcements without a release. Anything malformed is dropped, so a bad entry
 * can never break the page; when nothing valid arrives, the built-in deck is used.
 */

export type HeroAccent = 'avocado' | 'gold' | 'terracotta';
export type HeroSlideKind = 'value' | 'harvest' | 'campaign' | 'combo' | 'announcement';

export type HeroVideo = {
  /** WebM sources, smallest first. `minWidth` picks the larger file on wide screens. */
  sources: { src: string; type: 'video/webm' | 'video/mp4'; minWidth?: number }[];
  /** Required credit for openly licensed footage. */
  credit?: string;
};

export type HeroMedia = {
  /** Always present: shown before the video loads, on slow networks, with Data Saver and as the Ken Burns layer. */
  image: string;
  alt: string;
  /** CSS object-position, e.g. "60% 40%". */
  focus?: string;
  video?: HeroVideo;
};

export type HeroCta = {
  label: string;
  /** Swahili label shown first, e.g. "Agiza Sasa". */
  labelSw?: string;
  href: string;
  variant: 'primary' | 'glass';
};

export type HeroShowcaseItem = { id: string; name: string; image: string | null; price: string | null; unit: string; href: string };

export type HeroSlide = {
  id: string;
  kind: HeroSlideKind;
  accent: HeroAccent;
  eyebrow: string;
  headline: string;
  /** Words in the headline to set in the accent colour. */
  highlight?: string[];
  body: string;
  media: HeroMedia;
  ctas: HeroCta[];
  /** Up to three products shown on a frosted shelf. */
  showcase?: HeroShowcaseItem[];
  /** Optional schedule (ISO dates). Outside it the slide is skipped. */
  startsAt?: string;
  endsAt?: string;
  /** How long the slide stays, in ms. */
  durationMs?: number;
};

/** Accent palette: Saplaya green and yellow first, then a market terracotta. */
export const ACCENTS: Record<HeroAccent, { accent: string; ink: string; glow: string; scrim: string }> = {
  avocado: { accent: '#7CB342', ink: '#0F2A10', glow: 'rgba(124, 179, 66, 0.55)', scrim: '9, 32, 12' },
  gold: { accent: '#FFD54F', ink: '#2A2000', glow: 'rgba(255, 213, 79, 0.5)', scrim: '34, 26, 4' },
  terracotta: { accent: '#E2725B', ink: '#2B0E07', glow: 'rgba(226, 114, 91, 0.5)', scrim: '38, 14, 8' },
};

export const DEFAULT_SLIDE_MS = 7000;

/** The market clip: "Tomato at Bakin Dogo Market" by Inyor4mr, CC BY-SA 4.0, via Wikimedia Commons. */
export const MARKET_VIDEO: HeroVideo = {
  sources: [
    { src: '/hero/market-720.webm', type: 'video/webm', minWidth: 900 },
    { src: '/hero/market-480.webm', type: 'video/webm' },
  ],
  credit: 'Video: Inyor4mr, CC BY-SA 4.0',
};
export const MARKET_POSTER = '/hero/market-poster.jpg';

const KINDS = new Set<HeroSlideKind>(['value', 'harvest', 'campaign', 'combo', 'announcement']);
const ACCENT_NAMES = new Set<HeroAccent>(['avocado', 'gold', 'terracotta']);

const str = (value: unknown, max = 240) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
/** Only same-site paths or https URLs. */
const safeUrl = (value: unknown) => {
  const text = str(value, 600);
  if (!text) return null;
  return text.startsWith('/') && !text.startsWith('//') ? text : /^https:\/\//.test(text) ? text : null;
};

/** True when the slide's schedule includes `now`. */
export function isLive(slide: Pick<HeroSlide, 'startsAt' | 'endsAt'>, now = Date.now()) {
  const start = slide.startsAt ? Date.parse(slide.startsAt) : NaN;
  const end = slide.endsAt ? Date.parse(slide.endsAt) : NaN;
  return !(Number.isFinite(start) && now < start) && !(Number.isFinite(end) && now > end);
}

/** Validates a deck from the API. Returns only well-formed, currently scheduled slides. */
export function parseHeroDeck(raw: unknown, now = Date.now()): HeroSlide[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry): HeroSlide[] => {
    if (!entry || typeof entry !== 'object') return [];
    const value = entry as Record<string, unknown>;
    const media = (value.media ?? {}) as Record<string, unknown>;
    const id = str(value.id, 60);
    const headline = str(value.headline, 90);
    const image = safeUrl(media.image);
    if (!id || !headline || !image) return [];
    const video = media.video as { sources?: unknown; credit?: unknown } | undefined;
    const sources = Array.isArray(video?.sources)
      ? video.sources.flatMap((source) => {
        const item = source as Record<string, unknown>;
        const src = safeUrl(item?.src);
        const type = item?.type === 'video/mp4' ? 'video/mp4' : item?.type === 'video/webm' ? 'video/webm' : null;
        return src && type ? [{ src, type, ...(typeof item.minWidth === 'number' ? { minWidth: item.minWidth } : {}) } as HeroVideo['sources'][number]] : [];
      })
      : [];
    const ctas = (Array.isArray(value.ctas) ? value.ctas : []).slice(0, 2).flatMap((cta): HeroCta[] => {
      const item = cta as Record<string, unknown>;
      const label = str(item?.label, 40);
      const href = safeUrl(item?.href) ?? (typeof item?.href === 'string' && /^#[\w-]+$/.test(item.href) ? item.href : null);
      return label && href ? [{ label, href, labelSw: str(item.labelSw, 40) ?? undefined, variant: item.variant === 'glass' ? 'glass' : 'primary' }] : [];
    });
    const slide: HeroSlide = {
      id,
      kind: KINDS.has(value.kind as HeroSlideKind) ? (value.kind as HeroSlideKind) : 'announcement',
      accent: ACCENT_NAMES.has(value.accent as HeroAccent) ? (value.accent as HeroAccent) : 'avocado',
      eyebrow: str(value.eyebrow, 60) ?? '',
      headline,
      highlight: Array.isArray(value.highlight) ? value.highlight.filter((word): word is string => typeof word === 'string').slice(0, 4) : undefined,
      body: str(value.body, 220) ?? '',
      media: {
        image,
        alt: str(media.alt, 160) ?? '',
        focus: str(media.focus, 20) ?? undefined,
        video: sources.length ? { sources, credit: str(video?.credit, 120) ?? undefined } : undefined,
      },
      ctas,
      startsAt: str(value.startsAt, 40) ?? undefined,
      endsAt: str(value.endsAt, 40) ?? undefined,
      durationMs: typeof value.durationMs === 'number' && value.durationMs >= 3000 && value.durationMs <= 20000 ? value.durationMs : undefined,
    };
    return isLive(slide, now) ? [slide] : [];
  });
}
