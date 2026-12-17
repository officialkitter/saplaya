'use client';

import Image from 'next/image';
import { Sprout } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/format';
import { generatedProductPhotoUrl } from '@/lib/images';
import { useLowData } from '@/lib/low-data';

/**
 * The product's own photo on white; when it is missing or fails, a clean white tile with the name.
 * Never a stock photo that could show a different product. Lighter on slow or data-saving connections.
 */
export function SmartImage({
  src, alt, label, className, imgClassName, sizes = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 320px', priority = false,
}: { src?: string; alt: string; /** Name written on the tile when there is no photo (defaults to alt). */ label?: string; className?: string; imgClassName?: string; sizes?: string; priority?: boolean }) {
  const [fallbackFailed, setFallbackFailed] = useState(!src);
  const [loaded, setLoaded] = useState(false);
  const lowData = useLowData();
  const generatedSrc = generatedProductPhotoUrl(label ?? alt, 800);
  const isAbsolutelyPositioned = className?.split(/\s+/).includes('absolute') ?? false;

  useEffect(() => {
    setFallbackFailed(!src);
    setLoaded(false);
  }, [src]);

  if (fallbackFailed || !src) {
    return (
      <div
        {...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true })}
        className={cn('grid place-items-center bg-white', className)}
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
    <div className={cn(isAbsolutelyPositioned ? 'overflow-hidden bg-white' : 'relative overflow-hidden bg-white', className)}>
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
        onLoad={() => setLoaded(true)}
        onError={() => setFallbackFailed(true)}
        className={cn('h-full w-full object-contain transition-opacity duration-200', loaded ? 'opacity-100' : 'opacity-0', imgClassName)}
      />
    </div>
  );
}
