'use client';

import { useState } from 'react';
import { useCustomerSession } from '@/lib/customer-session';
import { getCheckoutToken } from '@/lib/storefront-auth';
import { safeHttpErrorMessage, serverErrorMessage } from '@/lib/user-facing-error';

/** Signed-in customers delete their account here; everyone else is asked to sign in first. */
export function DeleteAccountPanel() {
  const { status, openAuth, signOut } = useCustomerSession();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (done) {
    return <p role="status" className="rounded-2xl bg-leaf/10 p-5 font-bold text-leaf-deep">Your Saplaya account and personal details have been deleted.</p>;
  }
  if (status === 'loading') return <p className="text-ink-mute">Checking whether you are signed in…</p>;
  if (status !== 'signed_in' && status !== 'needs_registration') {
    return (
      <div className="rounded-2xl border border-line p-5">
        <p className="text-ink-soft">Sign in to the account you want to delete, then come back to this page.</p>
        <button type="button" onClick={() => openAuth('Sign in to delete your account.')} className="mt-4 rounded-full bg-leaf-deep px-5 py-3 font-bold text-white">
          Sign in
        </button>
      </div>
    );
  }

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
      if (!apiUrl) throw new Error(safeHttpErrorMessage(503));
      const response = await fetch(`${apiUrl}/me`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${await getCheckoutToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'DELETE', source: 'web' }),
        cache: 'no-store',
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(serverErrorMessage(body, response.status));
      await signOut().catch(() => undefined);
      setDone(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not delete the account. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="rounded-2xl border border-red-200 bg-red-50/40 p-5" onSubmit={(event) => { event.preventDefault(); void remove(); }}>
      <label htmlFor="confirm-delete" className="font-bold text-ink">Type DELETE to confirm</label>
      <input
        id="confirm-delete" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off"
        className="mt-2 block w-full rounded-xl border border-line bg-white px-4 py-3 uppercase"
      />
      {error && <p role="alert" className="mt-3 text-sm font-bold text-red-700">{error}</p>}
      <button
        type="submit" disabled={busy || typed.trim().toUpperCase() !== 'DELETE'}
        className="mt-4 rounded-full bg-red-700 px-5 py-3 font-bold text-white disabled:opacity-40"
      >
        {busy ? 'Deleting…' : 'Delete my account'}
      </button>
    </form>
  );
}
