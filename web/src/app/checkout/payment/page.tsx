'use client';

import { userFacingMessage } from '@/lib/user-facing-error';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CheckCircle2, Clock3, XCircle } from 'lucide-react';
import { useStorefrontCart } from '@/lib/cart';
import { StorefrontRequestError, storefrontRequest } from '@/lib/storefront-auth';

type State = 'checking' | 'paid' | 'pending' | 'failed' | 'problem';

/** Mobile money confirmations can take a minute; keep checking instead of asking people to reload. */
const POLL_EVERY_MS = 4000;
const POLL_FOR_MS = 2 * 60 * 1000;

export default function PaymentReturnPage() {
  const { clear } = useStorefrontCart();
  const [state, setState] = useState<State>('checking');
  const [message, setMessage] = useState('Confirming your payment with the payment provider.');
  const [orderId, setOrderId] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const params = new URLSearchParams(window.location.search);
    const txRef = params.get('tx_ref');
    const trackingId = params.get('order_tracking_id');
    if (!txRef || !trackingId) {
      setState('problem');
      setMessage('Payment details were not returned. Check your orders, or contact support before paying again.');
      return () => { active = false; };
    }
    const started = Date.now();
    const check = async () => {
      try {
        const result = await storefrontRequest<{ order_id?: string; status?: string }>('/payments/confirm', { tx_ref: txRef, order_tracking_id: trackingId });
        if (!active) return;
        if (result.order_id) {
          setOrderId(result.order_id);
          setState('paid');
          setMessage('Payment received and your order is placed.');
          clear();
          if (window.parent !== window) {
            window.parent.postMessage({ type: 'saplaya:payment-complete', orderId: result.order_id }, window.location.origin);
          }
          return;
        }
        if (Date.now() - started < POLL_FOR_MS) {
          setMessage('Waiting for the payment to be approved. If a prompt appeared on your phone, enter your PIN there.');
          timer = setTimeout(() => { void check(); }, POLL_EVERY_MS);
        } else {
          setState('pending');
          setMessage('The payment is not confirmed yet. If you approved it, there is nothing more to do: your order is placed automatically as soon as the payment arrives and will appear in your orders. Please do not pay twice.');
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof StorefrontRequestError && error.status === 402) {
          setState('failed');
          setMessage('This payment was not completed and you have not been charged. Your basket is still saved, so you can try again.');
          return;
        }
        if (error instanceof StorefrontRequestError && error.status === 409) {
          setState('problem');
          setMessage(userFacingMessage(error, 'Your payment was received, but the order needs a quick check by our team. We will contact you; you do not need to pay again.'));
          return;
        }
        if (Date.now() - started < POLL_FOR_MS) {
          timer = setTimeout(() => { void check(); }, POLL_EVERY_MS);
        } else {
          setState('pending');
          setMessage(userFacingMessage(error, 'We could not confirm the payment right now. Your order is placed automatically once the payment arrives. Please do not pay twice.'));
        }
      }
    };
    void check();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [clear, attempt]);

  const Icon = state === 'paid' ? CheckCircle2 : state === 'failed' || state === 'problem' ? XCircle : Clock3;
  const tone = state === 'paid' ? 'text-leaf' : state === 'failed' || state === 'problem' ? 'text-red-600' : 'text-sun-deep';

  return (
    <main className="mx-auto max-w-2xl px-4 py-12 sm:px-5 sm:py-20">
      <section className="rounded-3xl border border-line bg-white p-6 text-center shadow-soft sm:p-8">
        <Icon size={44} aria-hidden className={`mx-auto ${tone} ${state === 'checking' ? 'animate-pulse' : ''}`} />
        <h1 className="mt-3 font-display text-2xl font-extrabold sm:text-3xl">
          {state === 'paid' ? 'Order confirmed' : state === 'failed' ? 'Payment not completed' : state === 'problem' ? 'We are checking your order' : 'Confirming payment'}
        </h1>
        <p role="status" aria-live="polite" className="mt-3 text-ink-soft">{message}</p>
        {orderId && <p className="mt-2 text-sm font-bold">Order reference: {orderId.slice(0, 8).toUpperCase()}</p>}
        {state === 'pending' && (
          <button type="button" onClick={() => { setState('checking'); setAttempt((value) => value + 1); }} className="mt-4 min-h-11 rounded-xl border border-line px-5 font-bold">
            Check again
          </button>
        )}
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          {state === 'failed'
            ? <Link className="min-h-11 rounded-xl bg-leaf px-5 py-3 font-bold text-white" href="/checkout">Try again</Link>
            : <Link className="min-h-11 rounded-xl bg-leaf px-5 py-3 font-bold text-white" href="/orders">View my orders</Link>}
          <Link className="min-h-11 rounded-xl border border-line px-5 py-3 font-bold" href="/">Continue shopping</Link>
        </div>
        {(state === 'problem' || state === 'pending') && (
          <p className="mt-5 text-xs text-ink-mute">Questions about a payment? Call <a className="font-bold underline" href="tel:+255752444010">+255 752 444 010</a> or email <a className="font-bold underline" href="mailto:info@saplaya.org">info@saplaya.org</a>.</p>
        )}
      </section>
    </main>
  );
}
