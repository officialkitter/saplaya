'use client';

import { useEffect } from 'react';
import ErrorPageLayout from '@/components/error-layout';
import { logSafeError } from '@/lib/user-facing-error';

/** Errors inside the Market app keep the Market navigation (rendered by the m layout). */
export default function MarketError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    logSafeError('Saplaya Market page rendering failed.', error);
  }, [error]);

  return (
    <>
      <meta name="robots" content="noindex, nofollow" />
      <ErrorPageLayout
        kind="server"
        variant="app"
        title="Something went wrong"
        description="We couldn’t load this part of the Market. Please try again; your basket and lists are safe."
        onPrimaryAction={reset}
        primaryLabel="Try again"
        footnote={error.digest ? <>Reference: <code>{error.digest}</code></> : undefined}
      />
    </>
  );
}
