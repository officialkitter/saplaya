import type { Metadata } from 'next';
import { publicMetadata } from './seo';

export const MARKET_ORIGIN = 'https://app.saplaya.org';

/** Indexable Market pages: canonical on app.saplaya.org, overriding the layout's noindex. */
export function marketPublicMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  const base = publicMetadata({ title, description, pathname: path });
  const url = `${MARKET_ORIGIN}${path}`;
  return {
    ...base,
    title: { absolute: title },
    alternates: { canonical: url },
    openGraph: { ...base.openGraph, url },
    robots: { index: true, follow: true },
  };
}
