import { Sprout } from 'lucide-react';

/** Placeholders shaped like product cards (photo area, name and price), never plain blank boxes. */
export function ProductSkeletons({ count, className, label }: { count: number; className?: string; label: string }) {
  return (
    <div className={className} role="status" aria-label={label}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} aria-hidden className="relative aspect-[4/5] overflow-hidden rounded-3xl bg-white shadow-soft ring-1 ring-black/5">
          <div className="absolute inset-x-6 bottom-20 top-10 grid place-items-center">
            <Sprout className="h-10 w-10 text-leaf/25 motion-safe:animate-pulse" />
          </div>
          <div className="absolute bottom-4 left-3 right-16 space-y-2">
            <div className="h-3.5 w-3/4 rounded-full bg-leaf-soft motion-safe:animate-pulse" />
            <div className="h-3 w-1/2 rounded-full bg-sun-soft motion-safe:animate-pulse" />
          </div>
          <div className="absolute bottom-3.5 right-3 h-10 w-10 rounded-full bg-leaf-soft motion-safe:animate-pulse" />
        </div>
      ))}
    </div>
  );
}
