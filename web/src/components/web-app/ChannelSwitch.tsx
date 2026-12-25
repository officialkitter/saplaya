'use client';

import { NavIcon } from '@/components/ui/NavIcon';
import { cn } from '@/lib/format';
import type { NavIconName } from '@/lib/nav-icon-paths';
import type { SellerChannel } from '@/lib/storefront-contract';

export type ChannelChoice = 'all' | SellerChannel;

const OPTIONS: { value: ChannelChoice; label: string; hint: string; icon: NavIconName }[] = [
  { value: 'all', label: 'Everything', hint: 'Farms and market stalls together', icon: 'market' },
  { value: 'farm', label: 'Farm to door', hint: 'Straight from the farmers', icon: 'farm' },
  { value: 'market', label: 'Market to door', hint: 'From market vendors’ stalls', icon: 'vendor' },
];

/** Chooses where products come from: farms, market vendors, or both. */
export function ChannelSwitch({ value, onChange }: { value: ChannelChoice; onChange: (value: ChannelChoice) => void }) {
  return (
    <div role="radiogroup" aria-label="Shop from" className="grid grid-cols-3 gap-1 rounded-2xl bg-white p-1 shadow-soft ring-1 ring-line">
      {OPTIONS.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={option.hint}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex min-h-12 items-center justify-center gap-2 rounded-xl px-2 text-sm font-bold transition sm:text-[15px]',
              on ? 'bg-leaf text-white shadow-soft' : 'text-ink-soft hover:bg-leaf-soft hover:text-leaf-deep',
            )}
          >
            <NavIcon name={option.icon} size={20} strokeWidth={on ? 2 : 1.75} />
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function channelFromSearch(search: string): ChannelChoice {
  const value = new URLSearchParams(search).get('from');
  return value === 'farm' || value === 'market' ? value : 'all';
}
