'use client';

import { motion } from 'framer-motion';
import { cn } from '@/lib/format';
import { SHOP_MODES, type ShopMode } from '@/lib/volume';

const LOOK: Record<ShopMode, { background: string; text: string }> = {
  retail: { background: '#2E7D32', text: 'text-white' },
  wholesale: { background: '#FFD54F', text: 'text-ink' },
  mixed: { background: 'linear-gradient(90deg, #2E7D32 0%, #2E7D32 48%, #FFD54F 52%, #FFD54F 100%)', text: 'text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.45)]' },
};

/** Retail, Wholesale or Mixed. Mixed shows every tier together; each line is still priced by its quantity. */
export function ModeSlide({ value, onChange }: { value: ShopMode; onChange: (mode: ShopMode) => void }) {
  const index = Math.max(0, SHOP_MODES.findIndex((mode) => mode.value === value));
  return (
    <div role="group" aria-label="Shopping mode" className="relative flex h-[68px] w-full max-w-md rounded-full border-2 border-line bg-white p-1.5 shadow-soft">
      <motion.span
        aria-hidden
        className="absolute bottom-1.5 left-1.5 top-1.5 w-[calc((100%-12px)/3)] rounded-full"
        style={{ background: LOOK[value].background }}
        animate={{ x: `${index * 100}%` }}
        transition={{ type: 'spring', damping: 15, stiffness: 190 }}
      />
      {SHOP_MODES.map((mode) => (
        <button
          key={mode.value}
          type="button"
          aria-pressed={value === mode.value}
          title={mode.value === 'mixed' ? 'Retail and wholesale together' : undefined}
          onClick={() => onChange(mode.value)}
          className={cn('relative z-10 flex-1 rounded-full text-sm font-extrabold transition-colors sm:text-base', value === mode.value ? LOOK[mode.value].text : 'text-ink-mute')}
        >
          {mode.label}
        </button>
      ))}
    </div>
  );
}
