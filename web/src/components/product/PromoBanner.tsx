import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

/** Side banner promoting one category, built from a real product photo (no stock imagery). */
export function PromoBanner({ image, title, subtitle, href }: { image?: string | null; title: string; subtitle: string; href: string }) {
  return (
    <Link
      href={href}
      className="group relative isolate block min-h-[300px] overflow-hidden rounded-2xl bg-leaf-soft shadow-soft"
      style={image ? { backgroundImage: `url("${image.replace(/"/g, '%22')}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
    >
      <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-white/0 via-white/40 to-white/90 transition group-hover:via-white/30" />
      <span className="absolute inset-y-0 right-0 flex w-3/5 flex-col justify-center p-5 text-right">
        <span className="font-display text-3xl font-extrabold leading-tight text-[#F59E0B] drop-shadow-sm">{title}</span>
        <span className="mt-2 text-sm font-bold text-ink">{subtitle}</span>
        <span className="mt-4 inline-flex items-center justify-end gap-1 text-sm font-extrabold text-leaf-deep">
          Shop now <ArrowRight size={16} aria-hidden className="transition group-hover:translate-x-1" />
        </span>
      </span>
    </Link>
  );
}
