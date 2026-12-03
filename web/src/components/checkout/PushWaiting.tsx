'use client';

import { CheckCircle2, Loader2, RotateCcw, XCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { NETWORKS, type MobileNetwork } from '@/lib/payment-options';
import { StorefrontRequestError, storefrontRequest } from '@/lib/storefront-auth';
import { userFacingMessage } from '@/lib/user-facing-error';
import { NetworkBadge } from './PaymentPanel';

export type PushPayment = {
  txRef: string;
  trackingId: string;
  network: MobileNetwork;
  phoneMasked: string;
  amountLabel: string;
};

const POLL_MS = 4000;
const GIVE_UP_MS = 5 * 60 * 1000;

type State = 'waiting' | 'slow' | 'failed';

/** Shown after the PIN prompt is sent: clear numbered steps, live status, resend. */
export function PushWaiting({ payment, onPaid, onCancel }: { payment: PushPayment; onPaid: (orderId: string) => void; onCancel: () => void }) {
  const [state, setState] = useState<State>('waiting');
  const [notice, setNotice] = useState('');
  const [resending, setResending] = useState(false);
  const started = useRef(Date.now());
  const network = NETWORKS[payment.network];

  const check = useCallback(async () => {
    try {
      const result = await storefrontRequest<{ order_id?: string; status?: string }>('/payments/confirm', {
        tx_ref: payment.txRef,
        order_tracking_id: payment.trackingId,
      });
      if (result.order_id) onPaid(result.order_id);
      return Boolean(result.order_id);
    } catch (cause) {
      if (cause instanceof StorefrontRequestError && cause.status === 402) {
        setState('failed');
        return true;
      }
      return false;
    }
  }, [payment, onPaid]);

  useEffect(() => {
    if (state === 'failed') return undefined;
    let active = true;
    const timer = window.setInterval(() => {
      if (!active) return;
      if (Date.now() - started.current > GIVE_UP_MS) {
        setState('slow');
        return;
      }
      void check();
    }, POLL_MS);
    return () => { active = false; window.clearInterval(timer); };
  }, [check, state]);

  const resend = async () => {
    setResending(true);
    setNotice('');
    try {
      await storefrontRequest('/payments/push/resend', { tx_ref: payment.txRef });
      started.current = Date.now();
      setState('waiting');
      setNotice('A new prompt is on its way.');
    } catch (cause) {
      setNotice(userFacingMessage(cause, 'Could not send a new prompt.'));
    } finally {
      setResending(false);
    }
  };

  const steps = [
    { title: 'Check your phone', sw: 'Angalia simu yako', body: `A ${network.label} prompt was sent to ${payment.phoneMasked}.` },
    { title: `Confirm ${payment.amountLabel}`, sw: 'Hakiki kiasi', body: 'Make sure the amount and the name Saplaya are right.' },
    { title: 'Enter your PIN', sw: 'Weka namba ya siri', body: 'Type your mobile money PIN on the phone to approve.' },
    { title: 'Wait here', sw: 'Subiri hapa', body: 'We confirm your payment automatically. Don’t close this page.' },
  ];

  return (
    <section aria-live="polite" className="overflow-hidden rounded-2xl border border-line bg-white">
      <header className="flex items-center gap-3 border-b border-line bg-milk px-4 py-3">
        <NetworkBadge network={payment.network} size={36} />
        <div className="min-w-0 flex-1">
          <p className="font-display text-base font-extrabold">Paying with {network.label}</p>
          <p className="text-xs text-ink-mute">{payment.amountLabel}</p>
        </div>
      </header>

      {state === 'failed' ? (
        <div className="p-5 text-center">
          <XCircle size={36} aria-hidden="true" className="mx-auto text-red-600" />
          <p className="mt-2 font-extrabold">The payment was not completed</p>
          <p className="mt-1 text-sm text-ink-soft">It was declined, cancelled or timed out. No money was taken. You can try again.</p>
          <button type="button" onClick={onCancel} className="mt-4 min-h-11 rounded-xl bg-leaf px-5 font-bold text-white hover:bg-leaf-deep">Try again</button>
        </div>
      ) : (
        <div className="p-4">
          <div className="mb-3 flex items-center gap-2 rounded-xl bg-sky-50 px-3 py-2.5 text-sm text-sky-900">
            {state === 'waiting'
              ? <><Loader2 size={17} aria-hidden="true" className="shrink-0 animate-spin motion-reduce:animate-none" /> Waiting for you to approve on your phone…</>
              : <>Still waiting. If you approved, give it a minute; otherwise send a new prompt.</>}
          </div>
          <ol className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {steps.map((step, index) => (
              <li key={step.title} className={index % 2 ? 'flex gap-3 bg-milk px-3 py-3' : 'flex gap-3 bg-white px-3 py-3'}>
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-sun text-sm font-extrabold text-ink">{index + 1}</span>
                <span className="min-w-0">
                  <span className="block font-bold text-ink">{step.title} <span className="font-semibold text-ink-mute" lang="sw">· {step.sw}</span></span>
                  <span className="block text-sm text-ink-soft">{step.body}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => void resend()} disabled={resending} className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-line px-4 font-bold text-ink hover:border-leaf disabled:opacity-60">
              <RotateCcw size={16} aria-hidden="true" /> {resending ? 'Sending…' : 'Send prompt again'}
            </button>
            <button type="button" onClick={() => void check().then((done) => { if (!done) setNotice('Not confirmed yet. Approve the prompt on your phone.'); })} className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-line px-4 font-bold text-ink hover:border-leaf">
              <CheckCircle2 size={16} aria-hidden="true" /> I’ve approved
            </button>
            <button type="button" onClick={onCancel} className="min-h-11 px-3 text-sm font-bold text-ink-mute underline">Use another method</button>
          </div>
          {notice && <p role="status" className="mt-2 text-sm font-semibold text-ink-soft">{notice}</p>}
        </div>
      )}
    </section>
  );
}
