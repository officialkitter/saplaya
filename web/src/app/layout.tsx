import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from '@/components/Providers';
import { BackToTop } from '@/components/ui/BackToTop';
import { AssistantWidget } from '@/components/assistant/AssistantWidget';
import { SeasonalLayer } from '@/components/seasonal/SeasonalLayer';
import { BRAND_IMAGE, MARKETPLACE_DESCRIPTION } from '@/lib/seo';
import { RIBBON_BOOT_SCRIPT } from '@/lib/occasions';

const googleSiteVerification = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION;

export const metadata: Metadata = {
  metadataBase: new URL('https://www.saplaya.org'),
  title: 'Saplaya Organization',
  description: MARKETPLACE_DESCRIPTION,
  openGraph: {
    type: 'website',
    siteName: 'Saplaya Organization',
    title: 'Saplaya Organization',
    description: MARKETPLACE_DESCRIPTION,
    images: [{ url: BRAND_IMAGE, alt: 'Saplaya fresh produce delivery and wholesale marketplace' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Saplaya Organization',
    description: MARKETPLACE_DESCRIPTION,
    images: [BRAND_IMAGE],
  },
  ...(googleSiteVerification ? { verification: { google: googleSiteVerification } } : {}),
  icons: {
    // Browser tabs and home screens show the logo in a circle; inside the platform it stays square.
    icon: [
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16.png', sizes: '16x16', type: 'image/png' },
      { url: '/saplaya-round.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/favicon-32.png',
    apple: { url: '/apple-touch-icon.png', sizes: '180x180' },
  },
};

export const viewport: Viewport = {
  themeColor: '#2E7D32',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: RIBBON_BOOT_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800&family=Figtree:wght@400;500;600;700;800&display=swap"
        />
      </head>
      <body>
        <Providers><SeasonalLayer />{children}<BackToTop /><AssistantWidget /></Providers>
      </body>
    </html>
  );
}
