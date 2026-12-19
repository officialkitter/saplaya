'use client';

import { Minus, Plus } from 'lucide-react';
import { RemoveIcon } from '@/components/ui/RemoveIcon';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/format';

function show(qty: number) {
  return Number.isInteger(qty) ? String(qty) : qty.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * Quantity control that is easy on a phone: large − and + buttons, and a box you can type into.
 * Typing never empties the basket: the number is only saved when you finish (leave the box or
 * press Enter), and a cleared box goes back to the last amount.
 */
export function QtyStepper({ value, onChange, max, step = 1, unit, label, size = 'md', className }: {
  value: number;
  onChange: (qty: number) => void;
  max?: number;
  step?: number;
  unit?: string;
  /** Spoken name, e.g. "Tomatoes". */
  label: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const [draft, setDraft] = useState(show(value));
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setDraft(show(value)); }, [value]);

  const commit = () => {
    editing.current = false;
    const parsed = Number(draft.replace(',', '.'));
    if (!draft.trim() || !Number.isFinite(parsed) || parsed < 0) { setDraft(show(value)); return; }
    const next = Math.round((max !== undefined ? Math.min(max, parsed) : parsed) * 100) / 100;
    setDraft(show(next));
    if (next !== value) onChange(next);
  };
  const nudge = (delta: number) => {
    const next = Math.max(0, Math.round((value + delta) * 100) / 100);
    onChange(max !== undefined ? Math.min(max, next) : next);
  };
  const button = size === 'sm' ? 'h-10 w-10' : 'h-12 w-12';
  const atMax = max !== undefined && value >= max;

  return (
    <div className={cn('inline-flex select-none items-center rounded-full border-2 border-leaf/40 bg-white text-leaf-deep', className)} role="group" aria-label={`Quantity of ${label}`}>
      <button
        type="button"
        onClick={() => nudge(-step)}
        aria-label={value - step <= 0 ? `Remove ${label}` : `One less ${unit ?? ''} of ${label}`.replace('  ', ' ')}
        className={cn(button, 'grid shrink-0 place-items-center rounded-full transition active:scale-90 active:bg-leaf-soft')}
      >
        {value - step <= 0 ? <RemoveIcon size={size === 'sm' ? 17 : 19} /> : <Minus size={size === 'sm' ? 16 : 18} aria-hidden />}
      </button>
      <label className="flex items-baseline justify-center gap-1">
        <span className="sr-only">Quantity of {label}{unit ? ` in ${unit}` : ''}</span>
        <input
          inputMode="decimal"
          enterKeyHint="done"
          value={draft}
          onFocus={(event) => { editing.current = true; event.target.select(); }}
          onChange={(event) => setDraft(event.target.value.replace(/[^\d.,]/g, ''))}
          onBlur={commit}
          onKeyDown={(event) => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur(); }}
          className={cn('w-12 bg-transparent text-center font-extrabold text-ink outline-none', size === 'sm' ? 'text-sm' : 'text-base')}
        />
        {unit && <span className="pr-1 text-xs font-bold text-ink-soft" aria-hidden>{unit}</span>}
      </label>
      <button
        type="button"
        onClick={() => nudge(step)}
        disabled={atMax}
        aria-label={`One more ${unit ?? ''} of ${label}`.replace('  ', ' ')}
        className={cn(button, 'grid shrink-0 place-items-center rounded-full transition active:scale-90 active:bg-leaf-soft disabled:opacity-35')}
      >
        <Plus size={size === 'sm' ? 16 : 18} aria-hidden />
      </button>
    </div>
  );
}
