'use client';

import { Banknote, Check, CreditCard, ShieldCheck, Smartphone, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/format';
import { NETWORKS, networkForPhone, type PayOption } from '@/lib/payment-options';

export function NetworkBadge({ network, size = 44 }: { network: keyof typeof NETWORKS; size?: number }) {
  const info = NETWORKS[network];
  return (
    <span
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-xl text-[11px] font-extrabold leading-none tracking-tight"
      style={{ width: size, height: size, backgroundColor: info.color, color: info.text }}
    >
      {info.short}
    </span>
  );
}

function OptionIcon({ option }: { option: PayOption }) {
  if (option.kind === 'mobile_push') return <NetworkBadge network={option.network} />;
  if (option.kind === 'mobile_hosted' && option.cards) {
    return (
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-leaf-soft text-leaf-deep">
        <span className="flex items-center gap-0.5"><Smartphone size={16} aria-hidden="true" /><CreditCard size={16} aria-hidden="true" /></span>
      </span>
    );
  }
  const icon: Record<string, ReactNode> = {
    mobile_hosted: <Smartphone size={20} aria-hidden="true" />,
    card: <CreditCard size={20} aria-hidden="true" />,
    wallet: <Wallet size={20} aria-hidden="true" />,
    cash: <Banknote size={20} aria-hidden="true" />,
  };
  return <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-leaf-soft text-leaf-deep">{icon[option.kind]}</span>;
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white" aria-labelledby={`pay-step-${number}`}>
      <h3 id={`pay-step-${number}`} className="flex items-center gap-3 border-b border-line bg-milk px-4 py-3 font-display text-base font-extrabold">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-sun text-sm text-ink">{number}</span>
        {title}
      </h3>
      <div className="p-4">{children}</div>
    </section>
  );
}

type Props = {
  options: PayOption[];
  selectedKey: string;
  onSelect: (key: string) => void;
  amountLabel: string | null;
  currency: string;
  phone: string;
  onPhoneChange: (value: string) => void;
  /** Rendered for hosted mobile money (country code + number). */
  hostedPhoneField?: ReactNode;
};

/** Three simple steps: amount, method, details. */
export function PaymentPanel({ options, selectedKey, onSelect, amountLabel, currency, phone, onPhoneChange, hostedPhoneField }: Props) {
  const selected = options.find((option) => option.key === selectedKey) ?? options[0];
  const detected = networkForPhone(phone);
  const mismatch = selected?.kind === 'mobile_push' && detected && detected !== selected.network;

  return (
    <div className="space-y-3">
      <Step number={1} title="Amount to pay">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
          <span className="font-display text-2xl font-extrabold tabular-nums">{amountLabel ?? 'Calculating…'}</span>
          <span className="rounded-lg bg-milk px-2.5 py-1 text-sm font-bold text-ink-soft">{currency}</span>
        </div>
      </Step>

      <Step number={2} title="Select payment method">
        <div role="radiogroup" aria-label="Payment method" className="space-y-2">
          {options.map((option) => {
            const active = option.key === selected?.key;
            return (
              <label
                key={option.key}
                className={cn(
                  'flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border-2 p-3 transition focus-within:ring-2 focus-within:ring-leaf/40',
                  active ? 'border-leaf bg-leaf-soft/50' : 'border-line bg-white hover:border-leaf/50',
                )}
              >
                <input type="radio" name="pay-option" className="sr-only" checked={active} onChange={() => onSelect(option.key)} />
                <OptionIcon option={option} />
                <span className="min-w-0 flex-1">
                  <span className="block font-extrabold text-ink">{option.label}</span>
                  <span className="block text-xs leading-5 text-ink-mute">{option.detail}</span>
                </span>
                <span aria-hidden="true" className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-full border-2', active ? 'border-leaf bg-leaf text-white' : 'border-line')}>
                  {active && <Check size={14} strokeWidth={3} />}
                </span>
              </label>
            );
          })}
        </div>
      </Step>

      {selected && (
        <Step number={3} title={selected.kind === 'mobile_push' ? `Your ${selected.label} number` : 'How it works'}>
          {selected.kind === 'mobile_push' && (
            <div className="space-y-2">
              <label className="block text-sm font-bold" htmlFor="push-phone">Mobile money number</label>
              <div className="flex items-center gap-2 rounded-xl border-2 border-line px-3 focus-within:border-leaf">
                <span className="text-sm font-bold text-ink-soft">+255</span>
                <input
                  id="push-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  value={phone}
                  onChange={(event) => onPhoneChange(event.target.value)}
                  placeholder="712 345 678"
                  className="h-12 w-full bg-transparent text-[16px] outline-none"
                />
              </div>
              {mismatch && detected && (
                <p className="text-sm font-semibold text-amber-800">This looks like a {NETWORKS[detected].label} number. We’ll send the prompt to it anyway.</p>
              )}
              <p className="flex items-start gap-2 text-xs leading-5 text-ink-mute">
                <ShieldCheck size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-leaf" />
                You’ll get a prompt on this phone. Enter your PIN there to approve. Saplaya never asks for your PIN.
              </p>
            </div>
          )}
          {selected.kind === 'mobile_hosted' && (
            <div className="space-y-2">
              {hostedPhoneField}
              <p className="text-xs leading-5 text-ink-mute">{selected.cards
                ? 'On the secure Pesapal page, choose your mobile network and approve with your PIN, or pay with Visa or Mastercard. Saplaya never sees or stores your card number.'
                : 'You’ll choose your network on the secure payment page and approve with your PIN.'}</p>
            </div>
          )}
          {(selected.kind === 'card' || selected.kind === 'wallet') && (
            <p className="flex items-start gap-2 text-sm text-ink-soft">
              <ShieldCheck size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-leaf" />
              You’ll enter your details on a secure payment page. Saplaya never sees or stores your card number.
            </p>
          )}
          {selected.kind === 'cash' && (
            <p className="text-sm text-ink-soft">Place your order now and pay the rider when it arrives, in cash or by mobile money.</p>
          )}
        </Step>
      )}
    </div>
  );
}
