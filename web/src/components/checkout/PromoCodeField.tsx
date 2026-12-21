'use client';

import { Loader2, TicketPercent, X } from 'lucide-react';
import { useState } from 'react';

export type QuotePromo = { code: string; title?: string; discount?: number; error?: string } | null;

/**
 * Promo code entry. The server checks the code with every quote and again when the order is
 * placed; this box only collects it and shows what it takes off (or why it can't be used).
 */
export function PromoCodeField({ applied, promo, checking, onApply, onRemove, format }: {
  applied: string;
  promo: QuotePromo;
  checking: boolean;
  onApply: (code: string) => void;
  onRemove: () => void;
  format: (amount: number) => string;
}) {
  const [open, setOpen] = useState(Boolean(applied));
  const [text, setText] = useState(applied);
  const accepted = promo && !promo.error && promo.code === applied;
  if (!open && !applied) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 text-sm font-extrabold text-leaf-deep hover:underline">
        <TicketPercent size={16} aria-hidden /> Have a promo code?
      </button>
    );
  }
  return (
    <div className="rounded-2xl border border-dashed border-leaf/40 bg-leaf-soft/40 p-3">
      {applied && accepted ? (
        <div className="flex items-center gap-2">
          <TicketPercent size={18} aria-hidden className="shrink-0 text-leaf-deep" />
          <p className="min-w-0 flex-1 text-sm">
            <strong className="font-extrabold text-leaf-deep">{promo.code}</strong>
            {promo.title ? <span className="text-ink-soft"> · {promo.title}</span> : null}
            <span className="block font-bold text-ink">{format(promo.discount ?? 0)} off</span>
          </p>
          <button type="button" onClick={() => { onRemove(); setText(''); }} aria-label="Remove promo code" className="grid h-9 w-9 place-items-center rounded-full text-ink-mute transition hover:bg-red-600 hover:text-white">
            <X size={16} aria-hidden />
          </button>
        </div>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(event) => { event.preventDefault(); const code = text.trim().toUpperCase().replace(/\s+/g, ''); if (code) onApply(code); }}
        >
          <label htmlFor="promo-code" className="sr-only">Promo code</label>
          <input
            id="promo-code"
            value={text}
            onChange={(event) => setText(event.target.value.toUpperCase())}
            maxLength={20}
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="PROMO CODE"
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-white px-3 font-mono text-base font-bold tracking-widest sm:text-sm"
          />
          <button type="submit" disabled={checking || !text.trim()} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-leaf px-4 text-sm font-extrabold text-white transition hover:bg-leaf-deep disabled:opacity-50">
            {checking && <Loader2 size={15} aria-hidden className="animate-spin" />} Apply
          </button>
        </form>
      )}
      {applied && promo?.error && (
        <p role="alert" className="mt-2 flex items-start justify-between gap-2 text-sm font-bold text-red-700">
          <span>{promo.code}: {promo.error}</span>
          <button type="button" onClick={() => { onRemove(); setText(''); }} className="shrink-0 underline">Remove</button>
        </p>
      )}
    </div>
  );
}
