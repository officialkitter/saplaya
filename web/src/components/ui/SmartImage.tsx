'use client';

import Image from 'next/image';
import { Sprout } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/format';
import { generatedProductPhotoUrl } from '@/lib/images';
import { useLowData } from '@/lib/low-data';
import type { PhotoFrame } from '@/lib/storefront-contract';

/** Filled photos lose a hair at each edge, so stray borders and scan lines never show. */
export function trimmedFrame<T extends { x: number; y: number; w: number; h: number }>(frame: T, mode: 'cover' | 'contain'): T {
  if (mode !== 'cover') return frame;
  return { ...frame, x: frame.x + frame.w * 0.02, y: frame.y + frame.h * 0.02, w: frame.w * 0.96, h: frame.h * 0.96 };
}

/**
 * Places the photo so its picture box (inside any white padding) covers or fits the tile.
 * Uses container units, so it follows the tile's own size on every screen.
 */
export function framedStyle(box: PhotoFrame, mode: 'cover' | 'contain'): React.CSSProperties {
  const frame = trimmedFrame(box, mode);
  const across = `calc(100cqw / ${frame.w})`;
  const down = `calc(100cqh * ${frame.ratio} / ${frame.h})`;
  const width = `${mode === 'cover' ? 'max' : 'min'}(${across}, ${down})`;
  return {
    width,
    height: `calc(${width} / ${frame.ratio})`,
    maxWidth: 'none',
    left: `calc(50cqw - ${width} * ${frame.x + frame.w / 2})`,
    top: `calc(50cqh - ${width} * ${(frame.y + frame.h / 2) / frame.ratio})`,
    right: 'auto',
    bottom: 'auto',
  };
}

/**
 * The product's own photo on white; when it is missing or fails, a clean white tile with the name.
 * Never a stock photo that could show a different product. Lighter on slow or data-saving connections.
 */
export function SmartImage({
  src, alt, label, className, imgClassName, sizes = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 320px', priority = false, frame, frameMode = 'contain',
}: {
  src?: string; alt: string; /** Name written on the tile when there is no photo (defaults to alt). */ label?: string; className?: string; imgClassName?: string; sizes?: string; priority?: boolean;
  /** Zoom to this box of the photo: 'cover' fills the tile with it, 'contain' fits it whole. */
  frame?: PhotoFrame | null; frameMode?: 'cover' | 'contain';
}) {
  // Remember which photo loaded or failed rather than a flag reset after render: a cached photo can
  // finish loading before an effect runs, and resetting then left the card blank for good.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const fallbackFailed = !src || failedSrc === src;
  const loaded = Boolean(src) && loadedSrc === src;
  const imageRef = useRef<HTMLImageElement | null>(null);
  const lowData = useLowData();
  const generatedSrc = generatedProductPhotoUrl(label ?? alt, 800);
  const isAbsolutelyPositioned = className?.split(/\s+/).includes('absolute') ?? false;

  // A photo already complete (from the cache, or before the page woke up) still counts as loaded.
  useEffect(() => {
    const image = imageRef.current;
    if (src && image?.complete && image.naturalWidth > 0) setLoadedSrc(src);
  }, [src]);

  if (fallbackFailed || !src) {
    return (
      <div
        {...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true })}
        // Positioned and clipped like the photo below: the filled fallback must never spill over the page.
        className={cn(isAbsolutelyPositioned ? 'grid place-items-center overflow-hidden bg-white' : 'relative grid place-items-center overflow-hidden bg-white', className)}
      >
        <Image
          src={generatedSrc}
          alt={alt}
          fill
          sizes={sizes}
          unoptimized
          className="h-full w-full object-contain"
        />
      </div>
    );
  }
  return (
    <div className={cn(isAbsolutelyPositioned ? 'overflow-hidden bg-white' : 'relative overflow-hidden bg-white', className)} style={frame ? { containerType: 'size' } : undefined}>
      {!loaded && (
        <div aria-hidden className="absolute inset-0 grid place-items-center bg-white">
          <Sprout aria-hidden className="h-[40%] max-h-12 w-[40%] max-w-12 text-leaf/40" />
        </div>
      )}
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        quality={lowData ? 45 : 65}
        referrerPolicy="no-referrer"
        ref={imageRef}
        onLoad={() => setLoadedSrc(src)}
        onError={() => setFailedSrc(src)}
        style={frame ? framedStyle(frame, frameMode) : undefined}
        className={cn('h-full w-full object-contain transition-opacity duration-200', loaded ? 'opacity-100' : 'opacity-0', imgClassName)}
      />
    </div>
  );
}
