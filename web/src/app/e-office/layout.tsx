import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'eOffice',
  description: 'Saplaya staff office: order intake, market buying, packing and the ledger.',
  manifest: '/e-office/manifest.webmanifest',
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: 'eOffice', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#1B5E20',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function EOfficeLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* Classic serif for headings, only on the eOffice. */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&display=swap" precedence="default" />
      {children}
    </>
  );
}
