import type { SupabaseClient } from '@supabase/supabase-js';
import type { PaymentGateway, SettlementResult, StoredPayment } from './payments/gateway.js';

/**
 * Background safety net for online payments.
 *
 * Pesapal tells us about payments through its notification (IPN) and the shopper's return to the
 * site. If both are missed (the shopper closes the browser, a notification is lost), the payment
 * would stay "pending" although the money arrived. Every few minutes this asks the provider about
 * recent pending payments and settles them exactly as the notification would.
 *
 * Payments confirmed long after checkout are not turned into orders automatically: prices, stock
 * and the delivery window may have moved on. They are flagged for staff, who can place the order
 * or refund the customer.
 */

export const AUTO_SETTLE_WINDOW_MS = 48 * 60 * 60 * 1000;
export const MIN_AGE_MS = 2 * 60 * 1000;
export const RECHECK_AFTER_MS = 4 * 60 * 1000;
/** Payments older than the auto-settle window are checked every 6 hours. */
export const OLD_RECHECK_AFTER_MS = 6 * 60 * 60 * 1000;
export const BATCH_SIZE = 40;

export type PendingPayment = StoredPayment & { created_at: string; last_checked_at: string | null };

export type SafetyDeps = {
  db: SupabaseClient;
  gateway: PaymentGateway;
  settle: (payment: StoredPayment) => Promise<SettlementResult>;
  now?: () => number;
  log?: (message: string, detail?: unknown) => void;
};

export type ReconcileSummary = { checked: number; paid: number; failed: number; flagged: number; pending: number; errors: number };

export async function flagPaidWithoutOrder(db: SupabaseClient, transactionRef: string, reason: string, at: Date) {
  const { error } = await db.from('checkout_payments')
    .update({ verified_paid_at: at.toISOString(), settlement_error: reason.slice(0, 500) })
    .eq('transaction_ref', transactionRef)
    .eq('status', 'pending')
    .is('order_id', null);
  if (error) throw new Error(`Could not flag paid payment ${transactionRef}: ${error.message}`);
}

export async function reconcilePendingPayments({ db, gateway, settle, now = Date.now, log = console.error }: SafetyDeps): Promise<ReconcileSummary> {
  const summary: ReconcileSummary = { checked: 0, paid: 0, failed: 0, flagged: 0, pending: 0, errors: 0 };
  const at = now();
  const { data, error } = await db.from('checkout_payments')
    .select('transaction_ref, provider, gateway_transaction_id, redirect_url, payment_amount, currency, status, order_id, created_at, last_checked_at')
    .eq('status', 'pending')
    .is('order_id', null)
    .is('settlement_error', null)
    .not('gateway_transaction_id', 'is', null)
    .lt('created_at', new Date(at - MIN_AGE_MS).toISOString())
    .order('created_at', { ascending: false })
    .limit(BATCH_SIZE * 2);
  if (error) {
    log('Payment safety check could not load pending payments:', error.message);
    return summary;
  }
  const due = ((data ?? []) as PendingPayment[])
    .filter((payment) => {
      if (!payment.last_checked_at) return true;
      // Old, abandoned checkouts are asked about far less often than fresh ones.
      const old = at - Date.parse(payment.created_at) > AUTO_SETTLE_WINDOW_MS;
      return at - Date.parse(payment.last_checked_at) >= (old ? OLD_RECHECK_AFTER_MS : RECHECK_AFTER_MS);
    })
    .slice(0, BATCH_SIZE);

  for (const payment of due) {
    summary.checked += 1;
    const recent = at - Date.parse(payment.created_at) <= AUTO_SETTLE_WINDOW_MS;
    try {
      if (recent) {
        const result = await settle(payment);
        if (result.outcome === 'paid') summary.paid += 1;
        else if (result.outcome === 'failed') summary.failed += 1;
        else if (result.outcome === 'mismatch') {
          summary.flagged += 1;
          await flagPaidWithoutOrder(db, payment.transaction_ref, `Payment details did not match the checkout: ${result.reason}`, new Date(at));
        } else summary.pending += 1;
      } else {
        const provider = gateway.get(payment.provider);
        if (!provider || !payment.gateway_transaction_id) continue;
        const verified = await provider.verify(payment.gateway_transaction_id);
        if (verified.state === 'paid') {
          summary.flagged += 1;
          await flagPaidWithoutOrder(db, payment.transaction_ref, 'Paid more than 48 hours after checkout. Confirm stock and delivery with the customer, then place the order or refund.', new Date(at));
          log('Old payment was confirmed paid and needs staff attention:', payment.transaction_ref);
        } else if (verified.state === 'failed') {
          summary.failed += 1;
          await db.from('checkout_payments').update({ status: 'failed' }).eq('transaction_ref', payment.transaction_ref).eq('status', 'pending');
        } else summary.pending += 1;
      }
    } catch (checkError) {
      // settle() already flags a verified payment whose order could not be created.
      summary.errors += 1;
      log(`Payment safety check failed for ${payment.transaction_ref}:`, checkError instanceof Error ? checkError.message : checkError);
    }
    await db.from('checkout_payments').update({ last_checked_at: new Date(at).toISOString() }).eq('transaction_ref', payment.transaction_ref);
  }
  return summary;
}

/** Runs the check every five minutes in this process. Returns a stop function. */
export function startPaymentSafetyNet(deps: SafetyDeps, everyMs = 5 * 60 * 1000) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const summary = await reconcilePendingPayments(deps);
      if (summary.paid || summary.flagged || summary.errors) console.log('Payment safety check:', summary);
    } finally {
      running = false;
    }
  };
  const first = setTimeout(() => { void tick(); }, 60_000);
  const timer = setInterval(() => { void tick(); }, everyMs);
  first.unref?.();
  timer.unref?.();
  return () => { clearTimeout(first); clearInterval(timer); };
}
