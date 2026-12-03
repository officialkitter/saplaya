'use client';

import { UserRound } from 'lucide-react';
import { useCustomerSession } from '@/lib/customer-session';

/** Non-blocking: checkout always works as a guest; signing in only links the order to an account. */
export function CheckoutAccountBanner() {
  const { status, profile, openAuth } = useCustomerSession();
  if (status === 'loading') return null;
  if (status === 'signed_in') {
    return (
      <p className="mt-4 flex items-center gap-2 rounded-2xl bg-leaf-soft px-4 py-3 text-sm font-semibold text-leaf-deep">
        <UserRound size={17} aria-hidden /> Ordering as {profile?.full_name ?? 'your account'}. This order will appear in your account and app.
      </p>
    );
  }
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white px-4 py-3">
      <p className="text-sm text-ink-soft">Have a Saplaya account? Log in to keep this order with your history, or continue as guest.</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => openAuth('Log in to keep this order with your account. You can also continue as guest.')} className="min-h-11 rounded-xl bg-leaf px-3 text-sm font-bold text-white">Log in</button>
        <span className="inline-flex min-h-11 items-center px-1 text-sm font-bold text-ink-mute">or continue as guest</span>
      </div>
    </div>
  );
}
