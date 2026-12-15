'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CreditCard, ShieldCheck, Smartphone } from 'lucide-react';
import { StorefrontRequestError, storefrontRequest } from '@/lib/storefront-auth';

type Session = {
  redirect_url: string;
  tx_ref: string;
  order_tracking_id: string;
};

export default function SecureCheckoutPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [message, setMessage] = useState('Preparing your secure checkout…');
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [failed, setFailed] = useState('');

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const txRef = params.get('tx_ref') ?? '';
    const trackingId = params.get('order_tracking_id') ?? '';
    if (!/^saplaya-[0-9a-f-]{36}$/i.test(txRef) || !trackingId) {
      setMessage('This payment link is invalid.');
      return;
    }
    void (async () => {
      try {
        const sessionData = await import('@/lib/storefront-auth').then(({ storefrontRequest }) =>
          storefrontRequest<Session>(`/payments/pesapal/checkout-session?tx_ref=${encodeURIComponent(txRef)}&order_tracking_id=${encodeURIComponent(trackingId)}`),
        );
        if (!active) return;
        setSession(sessionData);
      } catch (error) {
        if (!active) return;
        setMessage(error instanceof Error ? error.message : 'The secure checkout could not be loaded.');
      }
    })();
    return () => { active = false; };
  }, []);

  // Watch for the payment in the background: once the shopper approves the phone prompt, the order
  // is placed and this page moves on by itself, even if the payment window never returns.
  useEffect(() => {
    if (!session) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const check = async () => {
      try {
        const result = await storefrontRequest<{ order_id?: string }>('/payments/confirm', { tx_ref: session.tx_ref, order_tracking_id: session.order_tracking_id });
        if (!active) return;
        if (result.order_id) {
          window.location.assign(`/checkout/payment?tx_ref=${encodeURIComponent(session.tx_ref)}&order_tracking_id=${encodeURIComponent(session.order_tracking_id)}`);
          return;
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof StorefrontRequestError && error.status === 402) {
          setFailed('This payment was not completed. You have not been charged. Go back to checkout to try again.');
          return;
        }
      }
      if (Date.now() - started < 20 * 60 * 1000) timer = setTimeout(() => { void check(); }, 5000);
    };
    timer = setTimeout(() => { void check(); }, 8000);
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [session]);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (!session || event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { type?: string; orderId?: string };
      if (data.type === 'saplaya:payment-complete' && data.orderId) {
        window.location.assign('/orders');
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [session]);

  return (
    <main className="mx-auto max-w-6xl px-3 py-5 sm:px-5 sm:py-10">
      <section className="overflow-hidden rounded-[2rem] border border-white/75 bg-white/70 shadow-[0_24px_80px_rgba(27,65,48,0.12)] backdrop-blur-2xl">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/70 bg-gradient-to-r from-leaf/10 via-white/55 to-sky-50/70 px-4 py-5 sm:px-7">
          <div className="flex items-start gap-3">
            <span className="mt-1 rounded-2xl border border-white/80 bg-white/75 p-3 text-leaf-deep shadow-sm">
              <CreditCard size={21} aria-hidden="true" />
            </span>
            <div>
              <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-widest text-leaf-deep">
                <ShieldCheck size={15} aria-hidden="true" /> Secure payment
              </p>
              <h1 className="mt-1 font-display text-xl font-extrabold text-ink sm:text-2xl">Complete your payment</h1>
              <p className="mt-1 max-w-xl text-sm leading-5 text-ink-mute">
                Choose an available card, wallet or mobile-money method in the secure checkout.
              </p>
            </div>
          </div>
          <Link href="/checkout" className="rounded-xl border border-white/80 bg-white/75 px-4 py-2 text-sm font-bold text-ink-soft shadow-sm transition hover:bg-white">Cancel</Link>
        </div>
        {session && (
          <div className="border-b border-white/70 bg-sun-soft/60 px-4 py-3 text-sm text-ink sm:px-7">
            <p className="flex items-center gap-2 font-extrabold"><Smartphone size={17} aria-hidden /> Paying with mobile money</p>
            <ol className="mt-1.5 list-decimal space-y-0.5 pl-5 text-ink-soft">
              <li>Choose your mobile money network below and check the phone number.</li>
              <li>Tap pay. A payment prompt appears on that phone.</li>
              <li>Enter your mobile money PIN on the phone to approve. Never share the PIN with anyone.</li>
            </ol>
            <p className="mt-1.5 text-xs text-ink-mute">Keep this page open. It moves on by itself as soon as the payment is confirmed.</p>
          </div>
        )}
        {failed && <p role="alert" className="border-b border-line bg-red-50 px-4 py-3 text-sm font-bold text-red-800 sm:px-7">{failed}</p>}
        {session ? (
          <iframe
            ref={frameRef}
            title="Secure payment checkout"
            src={session.redirect_url}
            className="block w-full border-0 bg-transparent"
            style={{ height: 'clamp(680px, calc(100dvh - 190px), 980px)', minHeight: '680px' }}
            allow="payment *"
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation"
          />
        ) : (
          <div className="grid min-h-[520px] place-items-center px-5 text-center">
            <p role="status" className="font-bold text-ink-soft">{message}</p>
          </div>
        )}
        <p className="border-t border-white/70 bg-white/45 px-4 py-3 text-center text-xs leading-5 text-ink-mute sm:px-6">
          Your payment details are handled by the secure payment service and are not stored by Saplaya.
        </p>
      </section>
    </main>
  );
}
