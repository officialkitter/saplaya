import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * Wide photo banner with the page title and breadcrumbs, as on the Market and product pages.
 * Uses a product photo when one is given, otherwise a calm green gradient.
 */
export function PageHero({ title, crumbs, image, children, titleAs: Title = 'h1' }: {
  title: string;
  /** Use "p" when the page has its own h1 (e.g. the product name), so there is exactly one h1. */
  titleAs?: 'h1' | 'p';
  crumbs: { href?: string; label: string }[];
  image?: string | null;
  children?: ReactNode;
}) {
  return (
    <section
      className="relative isolate overflow-hidden bg-leaf-deep"
      style={image ? { backgroundImage: `url("${image.replace(/"/g, '%22')}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
    >
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-br from-ink/70 via-ink/45 to-leaf-deep/60" />
      <div className="mx-auto flex min-h-[150px] max-w-[1400px] flex-col items-center justify-center px-4 py-10 text-center sm:min-h-[180px]">
        <Title className="font-display text-3xl font-extrabold tracking-tight text-white drop-shadow sm:text-5xl">{title}</Title>
        <nav aria-label="Breadcrumb" className="mt-3 text-sm font-semibold">
          <ol className="flex flex-wrap items-center justify-center gap-2">
            {crumbs.map((crumb, index) => (
              <li key={`${crumb.label}-${index}`} className="flex items-center gap-2">
                {index > 0 && <span aria-hidden className="text-white/60">/</span>}
                {crumb.href ? (
                  <Link href={crumb.href} className="text-sun hover:underline">{crumb.label}</Link>
                ) : (
                  <span aria-current="page" className="text-white">{crumb.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
        {children}
      </div>
    </section>
  );
}
