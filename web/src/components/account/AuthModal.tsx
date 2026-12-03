'use client';

import { Modal } from '@/components/ui/Modal';
import { useCustomerSession } from '@/lib/customer-session';

/** Register / Log in. Stage 1 placeholder: guests continue exactly as before. */
export function AuthModal() {
  const { authOpen, authReason, closeAuth } = useCustomerSession();
  return (
    <Modal open={authOpen} onClose={closeAuth} title="Register / Log in">
      {authReason && <p className="mb-3 text-ink-soft">{authReason}</p>}
      <p className="text-ink-soft">Customer accounts are being switched on. You can keep shopping and ordering as a guest.</p>
      <button type="button" onClick={closeAuth} className="mt-5 min-h-11 w-full rounded-2xl border border-line font-bold text-ink hover:bg-leaf-soft">
        Continue as guest
      </button>
    </Modal>
  );
}
