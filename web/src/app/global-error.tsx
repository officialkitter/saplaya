'use client';

import './globals.css';
import { useEffect } from 'react';
import ErrorPageLayout from '@/components/error-layout';
import { LogoMark } from '@/components/ui/Logo';
import { logSafeError } from '@/lib/user-facing-error';

/** Last-resort boundary: replaces the root layout, so it cannot rely on site providers or navigation. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    logSafeError('Saplaya application rendering failed.', error);
  }, [error]);

  return (
    <html lang="en">
      <head>
        <title>Something went wrong | Saplaya</title>
        <meta name="robots" content="noindex, nofollow" />
      </head>
      <body className="flex min-h-dvh flex-col bg-milk">
        <header className="flex items-center gap-2 px-5 py-4">
          <a href="/" className="flex min-h-11 items-center gap-2 font-display text-xl font-extrabold text-ink">
            <LogoMark size={36} /> Saplaya
          </a>
        </header>
        <ErrorPageLayout
          kind="server"
          statusCode={500}
          title="Something went wrong on our side"
          description="We couldn’t load this page. Please try again in a moment. Your basket is saved."
          onPrimaryAction={reset}
          primaryLabel="Try again"
          footnote={error.digest ? <>Reference: <code>{error.digest}</code></> : undefined}
        />
      </body>
    </html>
  );
}
