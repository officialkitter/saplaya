import { Star } from 'lucide-react';

/** Read-only star rating (0–5, halves rounded to the nearest whole star). */
export function Stars({ value, size = 16, label }: { value: number; size?: number; label?: string }) {
  const rounded = Math.round(Math.max(0, Math.min(5, value)));
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={label ?? `Rated ${value.toFixed(1)} out of 5`}>
      {[1, 2, 3, 4, 5].map((index) => (
        <Star key={index} size={size} aria-hidden className={index <= rounded ? 'fill-sun text-sun' : 'fill-line text-line'} />
      ))}
    </span>
  );
}
