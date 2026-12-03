'use client';

import { useEffect } from 'react';
import ErrorPageLayout from '@/components/error-layout';
import { Footer } from '@/components/landing/Footer';
import { Nav } from '@/components/landing/Nav';
import { logSafeError } from '@/lib/user-facing-error';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    logSafeError('Saplaya page rendering failed.', error);
  }, [error]);

  return (
    <div className="flex min-h-dvh flex-col bg-milk">
      <meta name="robots" content="noindex, nofollow" />
      <Nav />
      <ErrorPageLayout
        kind="server"
        title="Something went wrong"
        description="We couldn’t load this page just now. Please try again; your basket is safe."
        onPrimaryAction={reset}
        primaryLabel="Try again"
        footnote={error.digest ? <>Reference: <code>{error.digest}</code></> : undefined}
      />
      <Footer />
    </div>
  );
}
