'use client';

import { AlertCircle, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { LogoMark } from '@/components/ui/Logo';
import { safeReturnUrl } from '@/lib/customer-auth-flow';
import { getCustomerClient } from '@/lib/storefront-auth';

let pendingExchange: { code: string; result: Promise<string | null> } | undefined;

/** Exchange once even if React runs the effect twice (the code is single-use). */
function exchangeOnce(code: string) {
  if (pendingExchange?.code !== code) {
    pendingExchange = {
      code,
      result: getCustomerClient().auth.exchangeCodeForSession(code).then(({ error }) => error?.message ?? null),
    };
  }
  return pendingExchange.result;
}

/** Google sign-in returns here (always on www); then the customer goes back to where they were. */
export default function CustomerAuthCallbackPage() {
  const [error, setError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const next = safeReturnUrl(params.get('next'), window.location.origin);
    const providerError = params.get('error_description') ?? hash.get('error_description');
    if (providerError) {
      setError(providerError.includes('cancel') || providerError.includes('denied')
        ? 'Sign-in was cancelled. You can try again or keep shopping as a guest.'
        : 'Google sign-in could not be completed. Try again or use your phone number.');
      return;
    }
    const code = params.get('code');
    if (!code) {
      window.location.replace(next);
      return;
    }
    void exchangeOnce(code).then((message) => {
      if (message) {
        console.error('Google sign-in exchange failed:', message);
        setError('This sign-in link has expired. Please start again.');
        return;
      }
      window.location.replace(next);
    }).catch(() => setError('No connection. Check your internet and try again.'));
  }, []);

  return (
    <main className="grid min-h-[70vh] place-items-center px-4">
      <div className="w-full max-w-sm rounded-3xl border border-line bg-white p-6 text-center shadow-soft">
        <span className="inline-flex justify-center"><LogoMark size={40} /></span>
        {error ? (
          <>
            <AlertCircle size={32} aria-hidden="true" className="mx-auto mt-4 text-red-600" />
            <p role="alert" className="mt-2 font-bold text-ink">{error}</p>
            <Link href="/" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-leaf px-5 font-bold text-white hover:bg-leaf-deep">Back to Saplaya</Link>
          </>
        ) : (
          <p className="mt-4 flex items-center justify-center gap-2 font-bold text-ink-soft" aria-live="polite">
            <LoaderCircle size={18} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> Signing you in…
          </p>
        )}
      </div>
    </main>
  );
}
