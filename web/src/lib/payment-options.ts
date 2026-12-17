export type PaymentChannel = 'mobile_money' | 'cards' | 'other';
export type ProviderId = 'stripe' | 'snippe' | 'pesapal' | 'paypal';
export type PaymentProviderOption = {
  id: ProviderId;
  label: string;
  channels?: PaymentChannel[];
  methods: string[];
  currencies: string[];
  requires_phone: boolean;
};

export type MobileNetwork = 'mpesa' | 'airtel' | 'mixx' | 'halotel';

export const NETWORKS: Record<MobileNetwork, { label: string; short: string; color: string; text: string; prefixes: string[] }> = {
  mpesa: { label: 'Vodacom M-Pesa', short: 'M-Pesa', color: '#E60000', text: '#FFFFFF', prefixes: ['74', '75', '76'] },
  airtel: { label: 'Airtel Money', short: 'Airtel', color: '#ED1C24', text: '#FFFFFF', prefixes: ['68', '69', '78'] },
  mixx: { label: 'Mixx by Yas', short: 'Mixx', color: '#FFD100', text: '#0B1F4B', prefixes: ['65', '67', '71', '77'] },
  halotel: { label: 'Halopesa', short: 'Halo', color: '#F58220', text: '#FFFFFF', prefixes: ['61', '62'] },
};

export type PayOption =
  | { key: `push:${MobileNetwork}`; kind: 'mobile_push'; providerId: 'snippe'; network: MobileNetwork; label: string; detail: string }
  | { key: 'mobile_hosted'; kind: 'mobile_hosted'; providerId: ProviderId; label: string; detail: string; cards?: boolean }
  | { key: 'card'; kind: 'card'; providerId: ProviderId; label: string; detail: string }
  | { key: 'paypal'; kind: 'wallet'; providerId: 'paypal'; label: string; detail: string }
  | { key: 'cash'; kind: 'cash'; label: string; detail: string };

function supports(provider: PaymentProviderOption, channel: PaymentChannel) {
  if (provider.channels) return provider.channels.includes(channel);
  if (channel === 'mobile_money') return provider.requires_phone;
  if (channel === 'cards') return provider.id !== 'snippe';
  return provider.id === 'stripe' || provider.id === 'paypal';
}

/**
 * The single list of ways to pay, in the order shown at checkout:
 * mobile networks (phone prompt), other mobile money (with cards when one provider takes both), cards, PayPal, then pay on delivery.
 */
export function buildPayOptions(input: {
  providers: PaymentProviderOption[];
  currency: string;
  onlinePayment: boolean;
  cashOnDelivery: boolean;
}): PayOption[] {
  const options: PayOption[] = [];
  const usable = input.onlinePayment ? input.providers.filter((provider) => provider.currencies.includes(input.currency)) : [];
  const snippe = usable.find((provider) => provider.id === 'snippe');
  if (snippe && input.currency === 'TZS') {
    for (const network of Object.keys(NETWORKS) as MobileNetwork[]) {
      options.push({
        key: `push:${network}`, kind: 'mobile_push', providerId: 'snippe', network,
        label: NETWORKS[network].label, detail: 'Pay with a PIN prompt on your phone',
      });
    }
  }
  const hosted = snippe && input.currency === 'TZS' ? undefined : usable.find((provider) => provider.id !== 'snippe' && supports(provider, 'mobile_money'));
  const card = (['stripe', 'pesapal', 'paypal'] as const)
    .map((id) => usable.find((provider) => provider.id === id && supports(provider, 'cards')))
    .find(Boolean);
  // Pesapal takes mobile money and cards on one secure page, so that is one choice, not two.
  const combined = Boolean(hosted && card && hosted.id === card.id && supports(hosted, 'cards'));
  if (hosted) {
    options.push(combined
      ? { key: 'mobile_hosted', kind: 'mobile_hosted', providerId: hosted.id, label: 'Mobile money or card', detail: 'M-Pesa, Airtel Money, Mixx by Yas, Halopesa, Visa or Mastercard', cards: true }
      : { key: 'mobile_hosted', kind: 'mobile_hosted', providerId: hosted.id, label: 'Mobile money', detail: 'M-Pesa, Airtel Money, Mixx by Yas and more' });
  }
  if (card && !combined) options.push({ key: 'card', kind: 'card', providerId: card.id, label: 'Visa / Mastercard', detail: 'Pay with a debit or credit card' });
  if (usable.some((provider) => provider.id === 'paypal') && card?.id !== 'paypal') {
    options.push({ key: 'paypal', kind: 'wallet', providerId: 'paypal', label: 'PayPal', detail: 'Pay with your PayPal balance or card' });
  }
  if (input.cashOnDelivery) options.push({ key: 'cash', kind: 'cash', label: 'Pay on delivery', detail: 'Pay cash or mobile money when your order arrives' });
  return options;
}

/** Local Tanzanian number (9 digits after 0/255) or null. */
export function tanzanianLocal(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  const local = digits.startsWith('255') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits;
  return /^[67]\d{8}$/.test(local) ? local : null;
}

/** Which network a Tanzanian number belongs to, from its prefix. */
export function networkForPhone(phone: string): MobileNetwork | null {
  const local = tanzanianLocal(phone);
  if (!local) return null;
  const prefix = local.slice(0, 2);
  return (Object.keys(NETWORKS) as MobileNetwork[]).find((network) => NETWORKS[network].prefixes.includes(prefix)) ?? null;
}

export function maskPhone(phone: string) {
  const local = tanzanianLocal(phone);
  return local ? `0${local.slice(0, 2)}•••••${local.slice(-2)}` : phone;
}
