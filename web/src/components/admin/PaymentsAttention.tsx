'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { fetchAdmin } from '@/lib/supabase';
import { formatTZS } from '@/lib/format';
import { useToast } from '@/lib/store';
import { userFacingMessage } from '@/lib/user-facing-error';

type AttentionPayment = {
  transaction_ref: string;
  amount: number;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  delivery_address: string | null;
  items: { qty: number }[];
  created_at: string;
  verified_paid_at: string | null;
  settlement_error: string;
};

/**
 * Money that arrived without an order (for example stock ran out while the customer was paying).
 * Shown only when there is something to do; staff place the order again or record a refund.
 */
export function PaymentsAttention() {
  const [items, setItems] = useState<AttentionPayment[]>([]);
  const [busy, setBusy] = useState('');
  const toast = useToast();

  const load = useCallback(() => {
    fetchAdmin<{ items: AttentionPayment[] }>('/admin/payments/attention')
      .then((result) => setItems(result.items ?? []))
      .catch(() => setItems([]));
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (payment: AttentionPayment, action: 'retry' | 'refunded') => {
    let body: string | undefined;
    if (action === 'refunded') {
      const note = window.prompt('How was the customer refunded? For example "M-Pesa refund, ref ABC123".');
      if (!note || note.trim().length < 3) return;
      body = JSON.stringify({ note: note.trim() });
    }
    setBusy(payment.transaction_ref);
    try {
      await fetchAdmin(`/admin/payments/${encodeURIComponent(payment.transaction_ref)}/${action}`, { method: 'POST', ...(body ? { body } : {}) });
      toast.push(action === 'retry' ? 'Order created from the payment.' : 'Refund recorded.');
      load();
    } catch (error) {
      toast.push(userFacingMessage(error, action === 'retry' ? 'The order still could not be created. Check stock, then try again, or refund the customer.' : 'Could not record the refund.'));
    } finally {
      setBusy('');
    }
  };

  if (!items.length) return null;
  return (
    <section className="mb-6 rounded-[1.5rem] border-2 border-red-200 bg-red-50/70 p-4 sm:p-5" aria-labelledby="payments-attention">
      <h2 id="payments-attention" className="flex items-center gap-2 font-display text-lg font-extrabold text-red-800">
        <AlertTriangle size={20} aria-hidden /> {items.length} paid {items.length === 1 ? 'payment needs' : 'payments need'} attention
      </h2>
      <p className="mt-1 text-sm text-red-900/80">The customer paid but no order was created. Fix the cause (usually stock), then retry, or refund the customer and record it.</p>
      <ul className="mt-3 space-y-2">
        {items.map((payment) => (
          <li key={payment.transaction_ref} className="flex flex-col gap-3 rounded-xl bg-white p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-bold">{payment.customer_name} · <a className="underline" href={`tel:${payment.customer_phone}`}>{payment.customer_phone}</a> · {formatTZS(payment.amount)}</p>
              <p className="text-ink-soft">{payment.items?.length ?? 0} products · paid {new Date(payment.verified_paid_at ?? payment.created_at).toLocaleString()} · ref {payment.transaction_ref.slice(8, 16).toUpperCase()}</p>
              <p className="mt-0.5 break-words text-xs text-red-800">{payment.settlement_error}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button size="sm" disabled={busy === payment.transaction_ref} onClick={() => void act(payment, 'retry')} icon={<RefreshCw size={15} />}>Retry order</Button>
              <Button size="sm" variant="soft" disabled={busy === payment.transaction_ref} onClick={() => void act(payment, 'refunded')} icon={<Undo2 size={15} />}>Refunded</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
