'use client';

import { userFacingMessage } from '@/lib/user-facing-error';
import Link from 'next/link';
import { CalendarClock, Clock, Zap } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStorefrontCart } from '@/lib/cart';
import { useGlobalMarket } from '@/lib/global-market';
import { StorefrontRequestError, storefrontRequest } from '@/lib/storefront-auth';
import { basketTiers, MIXED_THEME, orderMode, volumePrice, volumeTheme, volumeTier, type ShopMode } from '@/lib/volume';
import { DeliveryAddressSearch } from '@/components/DeliveryAddressSearch';
import { availableDailyDeliveryWindows, customDeliveryDays, customSlotLabel, dailyDeliveryDay, emergencyDeliveryDays } from '@/lib/delivery-time';
import { buildDeliveryNote, DELIVERY_MEMOS, DELIVERY_NOTE_MAX } from '@/lib/delivery-note';
import { CountryCodePicker } from '@/components/CountryCodePicker';
import { CheckoutAccountBanner } from '@/components/account/CheckoutAccountBanner';
import { SmartImage } from '@/components/ui/SmartImage';
import { MIN_LINE_TOTAL_TZS, PACKAGES, PACKAGE_IDS, isPackageId, lineCounts, packagedPrice, type PackageId, optionLabel } from '@/lib/product-variants';
import { PackageLevelBadge } from '@/components/product/PackageBuilder';
import { PaymentPanel } from '@/components/checkout/PaymentPanel';
import { PushWaiting, type PushPayment } from '@/components/checkout/PushWaiting';
import { buildPayOptions, maskPhone, tanzanianLocal, type PayOption, type PaymentProviderOption } from '@/lib/payment-options';
import { QtyStepper } from '@/components/product/QtyStepper';
import { OrderLocations } from '@/components/checkout/OrderLocations';
import { PromoCodeField, type QuotePromo } from '@/components/checkout/PromoCodeField';
import { useShopperLocation } from '@/lib/shopper-location';

type DeliveryEta = 'morning' | 'evening' | 'emergency' | 'custom' | '12h' | '24h' | '48h' | '72h' | '7d' | '10d' | '14d';
type DeliveryOption = { value: DeliveryEta; title: string; fee: number | null; priced_at_checkout?: boolean };

type DeliveryKind = 'window' | 'custom' | 'emergency';
const DELIVERY_KINDS: DeliveryKind[] = ['window', 'custom', 'emergency'];
/** Each way to deliver has its own colour: green windows, blue custom time, red-orange emergency. */
const DELIVERY_LOOK: Record<DeliveryKind, { title: string; blurb: string; unavailable: string; color: string; soft: string; ink: string; icon: typeof Clock }> = {
  window: { title: 'Window delivery', blurb: 'A set delivery window. The lowest price.', unavailable: 'No window left today.', color: '#2E7D32', soft: '#E8F5E9', ink: '#1B5E20', icon: Clock },
  custom: { title: 'Custom delivery', blurb: 'You pick the day and half hour.', unavailable: 'No time left to book.', color: '#1565C0', soft: '#E3F2FD', ink: '#0D47A1', icon: CalendarClock },
  emergency: { title: 'Emergency delivery', blurb: 'A dedicated rider, any hour, as soon as packed.', unavailable: 'Not available right now.', color: '#D84315', soft: '#FBE9E7', ink: '#BF360C', icon: Zap },
};

type CheckoutQuote = {
  /** Order mode worked out by the server from the farms that will supply each line. */
  mode?: 'retail' | 'wholesale' | 'bulk' | 'mega_bulk';
  items: { requested_product_id: string; product_id: string; qty: number; unit_price: number; distance_km: number; package?: PackageId }[];
  subtotal: number;
  distance_km: number;
  delivery_fee: number;
  /** Promo discount the server worked out (0 without a code). */
  discount?: number;
  promo?: QuotePromo;
  amount: number;
  payment_currency: string;
  payment_amount: number;
  exchange_rate: number;
};
type CheckoutOptions = {
  cash_on_delivery: boolean;
  online_payment: boolean;
  payment_currencies: string[];
  cash_currency: string;
  payment_providers?: PaymentProviderOption[];
};
type PaymentSession = { payment_url: string; tx_ref?: string; order_tracking_id?: string; awaiting?: 'ussd_push'; payment_phone_masked?: string };
type OrderResult = { order_id: string; amount: number };

export default function CheckoutPage() {
  const { lines, setQuantity, setPackage, clear, mode, preferredMode, setPreferredMode } = useStorefrontCart();
  const market = useGlobalMarket();
  const formatTZS = market.formatPrice;
  const [deliveryOptions, setDeliveryOptions] = useState<DeliveryOption[]>([]);
  const [options, setOptions] = useState<CheckoutOptions | null>(null);
  const [deliveryWindow, setDeliveryWindow] = useState<DeliveryEta>('morning');
  const [selectedPayKey, setSelectedPayKey] = useState('');
  const [pushPhone, setPushPhone] = useState('');
  const [pushPayment, setPushPayment] = useState<PushPayment | null>(null);
  const [quotedBasket, setQuotedBasket] = useState<{ key: string; quote: CheckoutQuote } | null>(null);
  const [quoteRefreshVersion, setQuoteRefreshVersion] = useState(0);
  const [quoteError, setQuoteError] = useState('');
  const [contact, setContact] = useState({ name: '', email: '', phone: '' });
  const [phoneDial, setPhoneDial] = useState('+255');
  const [forSomeoneElse, setForSomeoneElse] = useState(false);
  const [recipient, setRecipient] = useState({ name: '', phone: '' });
  const [recipientDial, setRecipientDial] = useState('+255');
  const [paymentPhone, setPaymentPhone] = useState('');
  const [paymentPhoneDial, setPaymentPhoneDial] = useState('+255');
  const [acceptedFee, setAcceptedFee] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [orderId, setOrderId] = useState('');
  const [setupError, setSetupError] = useState('');
  const cashRequestKey = useRef<string | null>(null);
  const [promoCode, setPromoCode] = useState('');
  const shopper = useShopperLocation();

  const isDailyDelivery = mode === 'retail' || mode === 'wholesale';
  const effectiveMode = orderMode(lines, preferredMode);
  const [deliveryClock, setDeliveryClock] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setDeliveryClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const dailyWindows = useMemo(() => availableDailyDeliveryWindows(deliveryClock), [deliveryClock]);
  const customDays = useMemo(() => customDeliveryDays(deliveryClock), [deliveryClock]);
  const [customDay, setCustomDay] = useState('');
  const [requestedAt, setRequestedAt] = useState('');
  const activeCustomDay = customDays.find((day) => day.key === customDay) ?? customDays[0];
  const customTime = deliveryWindow === 'custom' && activeCustomDay?.slots.some((slot) => slot.iso === requestedAt) ? requestedAt : '';
  // Emergency: empty time means "as soon as it is packed"; a picked time may be any half hour, an hour or more ahead.
  const emergencyDays = useMemo(() => emergencyDeliveryDays(deliveryClock), [deliveryClock]);
  const [emergencyDay, setEmergencyDay] = useState('');
  const [emergencyAt, setEmergencyAt] = useState('');
  const activeEmergencyDay = emergencyDays.find((day) => day.key === emergencyDay) ?? emergencyDays[0];
  const emergencyTime = deliveryWindow === 'emergency' && activeEmergencyDay?.slots.some((slot) => slot.iso === emergencyAt) ? emergencyAt : '';
  const [memos, setMemos] = useState<string[]>([]);
  const [memoText, setMemoText] = useState('');
  const deliveryNote = deliveryWindow === 'emergency' ? buildDeliveryNote(memos, memoText) : '';
  // Emergency is always offered and custom whenever a slot is left; the windows depend on the order type.
  // (The old single expression let the ternary swallow both, so only windows ever showed.)
  const availableDeliveryOptions = useMemo(() => deliveryOptions.filter((option) => {
    if (option.value === 'emergency') return true;
    if (option.value === 'custom') return customDays.length > 0;
    return isDailyDelivery
      ? dailyWindows.includes(option.value as 'morning' | 'evening')
      : option.value !== 'morning' && option.value !== 'evening';
  }), [deliveryOptions, isDailyDelivery, dailyWindows, customDays.length]);
  const windowOptions = availableDeliveryOptions.filter((option) => option.value !== 'custom' && option.value !== 'emergency');
  const deliveryKind: DeliveryKind = deliveryWindow === 'custom' ? 'custom' : deliveryWindow === 'emergency' ? 'emergency' : 'window';
  const [lastWindow, setLastWindow] = useState<DeliveryEta | null>(null);
  const chooseKind = (kind: DeliveryKind) => {
    if (kind === 'window') {
      const keep = windowOptions.find((option) => option.value === lastWindow) ?? windowOptions[0];
      if (keep) setDeliveryWindow(keep.value);
      return;
    }
    if (deliveryKind === 'window') setLastWindow(deliveryWindow);
    setDeliveryWindow(kind);
  };
  const windowTitle = (option: DeliveryOption) => {
    const title = option.value === 'morning' ? 'Morning (07:00–10:00)'
      : option.value === 'evening' ? 'Evening (15:00–18:00)'
        : option.title.replace(/\s+delivery window$/i, '');
    const day = option.value === 'morning' || option.value === 'evening' ? dailyDeliveryDay(option.value, deliveryClock) : '';
    return `${day ? `${day} · ` : ''}${title}`;
  };
  const kindAvailable = (kind: DeliveryKind) => kind === 'window' ? windowOptions.length > 0 : availableDeliveryOptions.some((option) => option.value === kind);
  const cheapestWindow = windowOptions.reduce<number | null>((low, option) => (option.fee === null ? low : low === null ? option.fee : Math.min(low, option.fee)), null);
  const kindPrice = (kind: DeliveryKind) => {
    if (kind === deliveryKind && quote) return formatTZS(quote.delivery_fee);
    if (kind === 'window') return cheapestWindow === null ? 'Priced for your basket' : cheapestWindow === 0 ? 'Free' : `From ${formatTZS(cheapestWindow)}`;
    return 'Priced for your basket';
  };
  const tiers = basketTiers(lines);
  const mixed = tiers.length > 1;
  const theme = mixed ? MIXED_THEME : volumeTheme(mode);
  const payOptions = useMemo<PayOption[]>(() => {
    const built = buildPayOptions({
      providers: options?.payment_providers ?? [],
      currency: market.currency,
      onlinePayment: Boolean(options?.online_payment),
      cashOnDelivery: Boolean(options?.cash_on_delivery),
    });
    // Older API responses omit payment_providers; those deployments are Pesapal-only.
    if (options?.online_payment && !options.payment_providers) {
      built.unshift({ key: 'mobile_hosted', kind: 'mobile_hosted', providerId: 'pesapal', label: 'Mobile money or card', detail: 'M-Pesa, Airtel Money, Mixx by Yas, Halopesa, Visa or Mastercard', cards: true });
    }
    return built;
  }, [options, market.currency]);
  const selectedPay = payOptions.find((option) => option.key === selectedPayKey) ?? payOptions[0];
  const paymentMethod: 'cash_on_delivery' | 'online' = !selectedPay || selectedPay.kind === 'cash' ? 'cash_on_delivery' : 'online';
  const selectedProviderId: PaymentProviderOption['id'] | undefined = selectedPay && selectedPay.kind !== 'cash' ? selectedPay.providerId : undefined;
  const providerNeedsPhone = selectedPay?.kind === 'mobile_hosted';
  // A guide price per line; lines worth less than TZS 500 stay in the basket but are left out of the order.
  const estimateOf = useCallback((line: (typeof lines)[number]) => {
    const base = volumePrice(line.product, line.qty, preferredMode);
    return base === null ? null : Math.round(packagedPrice(line.product, base, line.pkg ?? 'essential') * line.qty);
  }, [preferredMode]);
  const orderLines = useMemo(() => lines.filter((line) => lineCounts(estimateOf(line))), [lines, estimateOf]);
  const items = useMemo(() => orderLines.map(({ product, qty, pkg }) => ({ product_id: product.id, qty, ...(pkg ? { package: pkg } : {}) })), [orderLines]);
  const quoteKey = JSON.stringify({
    mode: effectiveMode, deliveryWindow, customTime, items, lat: market.location?.lat, lng: market.location?.lng,
    currency: paymentMethod === 'online' ? market.currency : 'TZS', promoCode,
  });
  const currentQuoteKey = useRef(quoteKey);
  currentQuoteKey.current = quoteKey;
  const quote = quotedBasket?.key === quoteKey ? quotedBasket.quote : null;

  useEffect(() => {
    let active = true;
    // Loaded separately so one failing request does not hide the delivery choices.
    const failed = (cause: unknown) => {
      if (active) setSetupError(userFacingMessage(cause, 'Checkout options are unavailable.'));
    };
    storefrontRequest<DeliveryOption[]>('/delivery-options')
      .then((delivery) => { if (active) setDeliveryOptions(delivery); })
      .catch(failed);
    storefrontRequest<CheckoutOptions>('/checkout/options')
      .then((checkout) => { if (active) setOptions(checkout); })
      .catch(failed);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (availableDeliveryOptions.some((option) => option.value === deliveryWindow)) return;
    setDeliveryWindow(isDailyDelivery ? 'morning' : '24h');
  }, [availableDeliveryOptions, deliveryWindow, isDailyDelivery]);

  useEffect(() => {
    let active = true;
    setQuotedBasket(null);
    setQuoteError('');
    setAcceptedFee(false);
    if (!items.length || !availableDeliveryOptions.some((option) => option.value === deliveryWindow)) return;
    if (deliveryWindow === 'custom' && !customTime) return;
    void storefrontRequest<CheckoutQuote>('/checkout/quote', {
      mode: effectiveMode,
      delivery_window: deliveryWindow,
      ...(deliveryWindow === 'custom' ? { requested_delivery_at: customTime } : {}),
      items,
      ...(market.location ? { lat: market.location.lat, lng: market.location.lng } : {}),
      currency: paymentMethod === 'online' ? market.currency : 'TZS',
      client_platform: 'web',
      ...(promoCode ? { promo_code: promoCode } : {}),
    }).then((result) => {
      if (active) setQuotedBasket({ key: quoteKey, quote: result });
    }).catch((cause: unknown) => {
      if (active) setQuoteError(userFacingMessage(cause, 'Could not prepare your delivery quote.'));
    });
    return () => { active = false; };
  }, [quoteKey, quoteRefreshVersion, availableDeliveryOptions, items, market.location, market.currency, paymentMethod, mode, deliveryWindow, promoCode]);

  useEffect(() => {
    cashRequestKey.current = null;
  }, [quoteKey, contact.name, contact.email, contact.phone, acceptedFee, forSomeoneElse, recipient.name, recipient.phone, market.placeName]);

  const submit = useCallback(async () => {
    setError('');
    if (!lines.length) return setError('Add at least one product before checkout.');
    if (!orderLines.length) return setError(`Each item needs at least ${formatTZS(MIN_LINE_TOTAL_TZS)}. Add more to your basket.`);
    if (deliveryWindow === 'custom' && !customTime) return setError('Choose the day and time for your custom delivery.');
    if (!quote) return setError(quoteError || 'Wait for the latest delivery quote before placing your order.');
    if (!quote) return setError(quoteError || 'Wait for the latest delivery quote before placing your order.');
    const phone = `${phoneDial}${contact.phone.replace(/[^0-9]/g, '').replace(/^0/, '')}`;
    const recipientPhone = `${recipientDial}${recipient.phone.replace(/[^0-9]/g, '').replace(/^0/, '')}`;
    if (!contact.name.trim() || !contact.phone.trim()) {
      return setError('Enter your name and a reachable phone number.');
    }
    if (contact.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())) {
      return setError('Check the email address, or leave it empty.');
    }
    if (quote.delivery_fee > 0 && !acceptedFee) return setError('Accept the quoted delivery charge to continue.');
    if (!market.location) return setError('Set the delivery location before placing the order.');
    if (!shopper.pin) {
      shopper.ask();
      return setError('Allow location access so we can see where this order is placed from.');
    }
    if (promoCode && quote.promo?.error) return setError(`Remove the promo code ${promoCode} or use another: ${quote.promo.error}`);
    if (forSomeoneElse && (!recipient.name.trim() || !/^\+[1-9]\d{7,14}$/.test(recipientPhone))) {
      return setError('Enter the recipient’s name and phone number.');
    }
    if (paymentMethod === 'online' && !options?.online_payment) return setError('Online payment is not available for web checkout yet.');
    if (paymentMethod === 'online' && !options?.payment_currencies.includes(market.currency)) {
      return setError(`Online payment in ${market.currency} is not supported by this merchant. Choose a supported currency or pay on delivery in ${options?.cash_currency || 'TZS'}.`);
    }

    setBusy(true);
    try {
      const input = {
        client_platform: 'web' as const,
        mode: quote.mode ?? effectiveMode,
        delivery_window: deliveryWindow,
        ...(deliveryWindow === 'custom' ? { requested_delivery_at: customTime } : {}),
        ...(deliveryWindow === 'emergency' && emergencyTime ? { requested_delivery_at: emergencyTime } : {}),
        ...(deliveryNote ? { delivery_note: deliveryNote } : {}),
        delivery_fee_accepted: acceptedFee,
        quoted_delivery_fee: quote.delivery_fee,
        quoted_subtotal: quote.subtotal,
        items: quote.items.map((item) => ({ product_id: item.product_id, qty: item.qty, ...(item.package ? { package: item.package } : {}) })),
        ...(market.location ? { lat: market.location.lat, lng: market.location.lng } : {}),
        shopper_location: shopper.pin,
        ...(promoCode && quote.promo && !quote.promo.error ? { promo_code: promoCode } : {}),
        customer: { name: contact.name.trim(), email: contact.email.trim(), phone },
        delivery_address: market.placeName || (market.location ? `${market.location.lat}, ${market.location.lng}` : 'Delivery location not provided'),
        ...(forSomeoneElse ? { recipient: { name: recipient.name.trim(), phone: recipientPhone } } : {}),
        currency: paymentMethod === 'online' ? market.currency : 'TZS',
        quoted_payment_amount: quote.payment_amount,
      };
      if (paymentMethod === 'online') {
        if (selectedPay?.kind === 'mobile_push') {
          const local = tanzanianLocal(pushPhone);
          if (!local) {
            setBusy(false);
            return setError('Enter your mobile money number, for example 0712 345 678.');
          }
          const pushed = await storefrontRequest<PaymentSession>('/payments/initialize', {
            ...input,
            payment_provider: 'snippe',
            payment_flow: 'ussd_push',
            payment_phone: `+255${local}`,
          });
          if (pushed.awaiting === 'ussd_push' && pushed.tx_ref && pushed.order_tracking_id) {
            setPushPayment({
              txRef: pushed.tx_ref,
              trackingId: pushed.order_tracking_id,
              network: selectedPay.network,
              phoneMasked: pushed.payment_phone_masked ?? maskPhone(pushPhone),
              amountLabel: new Intl.NumberFormat(undefined, { style: 'currency', currency: 'TZS', maximumFractionDigits: 0 }).format(quote.payment_amount),
            });
            return;
          }
          window.location.assign(pushed.payment_url);
          return;
        }
        const payment = await storefrontRequest<PaymentSession>('/payments/initialize', {
          ...input,
          ...(selectedProviderId ? { payment_provider: selectedProviderId } : {}),
          ...(providerNeedsPhone && paymentPhone.trim()
            ? { payment_phone: `${paymentPhoneDial}${paymentPhone.replace(/[^0-9]/g, '').replace(/^0/, '')}` }
            : {}),
        });
        if (selectedProviderId === 'pesapal') {
          window.location.assign(`/checkout/secure?tx_ref=${encodeURIComponent(payment.tx_ref ?? '')}&order_tracking_id=${encodeURIComponent(payment.order_tracking_id ?? '')}`);
          return;
        }
        window.location.assign(payment.payment_url);
        return;
      }
      const order = await storefrontRequest<OrderResult>('/orders/cash', {
        ...input,
        request_key: cashRequestKey.current ?? (cashRequestKey.current = crypto.randomUUID()),
      });
      setOrderId(order.order_id);
      if (currentQuoteKey.current === quoteKey) clear();
    } catch (cause) {
      if (cause instanceof StorefrontRequestError && (cause.code === 'promo' || cause.code === 'location_required')) {
        setError(cause.message);
        if (cause.code === 'promo') setQuoteRefreshVersion((version) => version + 1);
      } else if (cause instanceof StorefrontRequestError && cause.status === 409) {
        setQuotedBasket(null);
        setAcceptedFee(false);
        cashRequestKey.current = null;
        setQuoteRefreshVersion((version) => version + 1);
        setError('Your basket or delivery quote changed. Review the refreshed quote before continuing.');
      } else {
        setError(userFacingMessage(cause, 'Could not place your order.'));
      }
    } finally {
      setBusy(false);
    }
  }, [lines, market.location, market.placeName, market.currency, quote, quoteError, contact, phoneDial, forSomeoneElse, recipient, recipientDial, paymentPhone, paymentPhoneDial, selectedPay, selectedProviderId, pushPhone, providerNeedsPhone, acceptedFee, paymentMethod, options, mode, effectiveMode, deliveryWindow, quoteKey, clear, shopper, promoCode]);

  if (orderId) {
    return (
      <main className="mx-auto max-w-2xl px-5 py-20">
        <section className="rounded-3xl border border-line bg-white p-8 text-center shadow-soft">
          <p className="text-sm font-extrabold uppercase tracking-wide text-leaf-deep">Order received</p>
          <h1 className="mt-3 font-display text-3xl font-extrabold">Thank you for ordering with Saplaya.</h1>
          <p className="mt-3 text-ink-soft">Your order reference is <strong className="break-all text-ink">{orderId}</strong>.</p>
          <p className="mt-2 text-sm text-ink-mute">{forSomeoneElse ? 'The delivery team will contact the recipient using the details provided.' : 'The delivery team will contact you using the details provided.'}</p>
          <Link className="mt-6 inline-flex rounded-xl bg-leaf px-5 py-3 font-bold text-white" href="/orders">View order status</Link>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-8 px-5 py-10 lg:grid-cols-[1fr_360px]">
      <section style={{ backgroundColor: theme.background }} className="rounded-3xl p-4 sm:p-6">
        <Link href="/" className="text-sm font-bold text-leaf-deep underline">Continue browsing</Link>
        <h1 className="mt-4 font-display text-3xl font-extrabold" style={{ color: theme.accent }}>{theme.label} basket</h1>
        {mixed ? (
          <div role="status" aria-label={`Mixed basket: ${tiers.map((tier) => volumeTheme(tier).label).join(', ')}`} className="mt-2 flex flex-wrap items-center gap-1.5">
            {tiers.map((tier) => {
              const look = volumeTheme(tier);
              return <span key={tier} className="inline-flex rounded-full px-3 py-1 text-sm font-bold" style={{ color: look.accent, backgroundColor: look.soft }}>{look.label}</span>;
            })}
            <span className="text-xs font-semibold text-ink-mute">Each item is priced at its own quantity.</span>
          </div>
        ) : (
          <p role="status" className="mt-2 inline-flex rounded-full px-3 py-1 text-sm font-bold" style={{ color: theme.accent, backgroundColor: theme.soft }}>
            {theme.label}
          </p>
        )}
        {lines.length > 0 && <CheckoutAccountBanner />}
        {!lines.length ? (
          <div className="mt-6 rounded-3xl border border-line bg-white p-8 text-center">
            <p className="font-bold">Your basket is empty.</p>
            <Link href="/#fresh" className="mt-3 inline-block font-bold text-leaf-deep underline">Browse products</Link>
          </div>
        ) : (
          <>
            <ul className="mt-6 space-y-3">
              {lines.map(({ product, qty, pkg }) => {
                const quotedLine = quote?.items.find((item) => item.requested_product_id === product.id);
                const basePrice = volumePrice(product, qty, preferredMode);
                const unitPrice = quotedLine?.unit_price ?? (basePrice === null ? null : packagedPrice(product, basePrice, pkg ?? 'essential'));
                const estimate = unitPrice === null ? null : Math.round(unitPrice * qty);
                const leftOut = !lineCounts(estimate);
                const lineTier = volumeTier(product, qty, preferredMode);
                const lineTheme = volumeTheme(lineTier);
                return (
                  <li key={product.id} className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:gap-4 ${leftOut ? 'border-sun bg-sun-soft/60' : 'border-line bg-white'}`}>
                    <SmartImage src={product.image_url ?? ''} alt={product.name} className="h-20 w-20 shrink-0 rounded-2xl" />
                    <div className="min-w-0 flex-1">
                      <h2 className="break-words font-bold">{product.name}</h2>
                      {optionLabel(product) && <p className="text-sm font-semibold text-ink-soft">{optionLabel(product)}</p>}
                      <p className="text-sm text-ink-mute">{product.category} · {unitPrice === null ? 'Price confirmed at checkout' : `${formatTZS(unitPrice)} per ${product.unit}`}</p>
                      <span className="mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-extrabold" style={{ color: lineTheme.accent, backgroundColor: lineTheme.soft }}>
                        {lineTheme.label} price
                      </span>
                      <span className="ml-2 inline-flex items-center gap-1.5 align-middle">
                        <PackageLevelBadge level={pkg ?? 'essential'} size="sm" />
                        <label className="inline-flex items-center text-xs font-bold text-ink-soft">
                          <span className="sr-only">Packaging for {product.name}</span>
                          <select
                            value={pkg ?? 'essential'}
                            onChange={(event) => { if (isPackageId(event.target.value)) setPackage(product.id, event.target.value); }}
                            className="rounded-full border border-line bg-white px-2 py-0.5 text-xs font-extrabold"
                          >
                            {PACKAGE_IDS.map((id: PackageId) => (
                              <option key={id} value={id}>{id === 'essential' ? 'Essential packing' : `Upgrade to ${PACKAGES[id].label}`}</option>
                            ))}
                          </select>
                        </label>
                      </span>
                      {leftOut && estimate !== null && (
                        <p className="mt-1 text-sm font-bold text-ink">
                          Not in this order: each item starts from {formatTZS(MIN_LINE_TOTAL_TZS)}. Add {formatTZS(MIN_LINE_TOTAL_TZS - estimate)} more to include it.
                        </p>
                      )}
                      {quotedLine && (
                        <p className="mt-1 text-sm font-bold text-leaf-deep">
                          Quoted {formatTZS(quotedLine.unit_price)} per {product.unit}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 sm:justify-start">
                      <QtyStepper value={qty} onChange={(next) => setQuantity(product.id, next)} max={Math.min(10000, product.stock)} unit={product.unit} label={product.name} size="sm" />
                      <div className="text-right">
                        <p className="text-xs text-ink-mute">Line total</p>
                        <p className="text-lg font-extrabold" style={{ color: lineTheme.accent }}>
                          {unitPrice === null ? '—' : leftOut ? <span className="text-ink-mute line-through">{formatTZS(unitPrice * qty)}</span> : formatTZS(unitPrice * qty)}
                        </p>
                      </div>
                      <button type="button" onClick={() => setQuantity(product.id, 0)} className="text-sm font-bold text-red-700 underline">Remove</button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 flex items-center justify-between rounded-2xl px-4 py-3" style={{ backgroundColor: theme.soft }}>
              <span className="font-bold" style={{ color: theme.accent }}>Basket total</span>
              <strong className="text-xl" style={{ color: theme.accent }}>
                {quote ? formatTZS(quote.subtotal) : formatTZS(orderLines.reduce((total, line) => total + (estimateOf(line) ?? 0), 0))}
              </strong>
            </div>
          </>
        )}
      </section>

      <aside className="h-fit rounded-3xl border border-line bg-white p-5 shadow-soft" style={{ borderColor: `${theme.accent}66` }}>
        <h2 className="font-display text-xl font-extrabold" style={{ color: theme.accent }}>Delivery and payment</h2>
        <label className="mt-4 block text-sm font-bold">Currency
          <select value={market.currency} onChange={(event) => market.setCurrency(event.target.value)} className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2.5">
            {market.currencies.map((code) => <option key={code}>{code}</option>)}
          </select>
        </label>
        {setupError && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{setupError}</p>}
        <div className="mt-4 space-y-3">
          <button type="button" onClick={market.requestLocation} className="w-full rounded-xl border border-leaf px-4 py-3 text-left font-bold text-leaf-deep">
            Use my current location
          </button>
          {market.locationError && <p role="status" className="text-sm text-red-700">{market.locationError}</p>}
          <DeliveryAddressSearch />

          <label className="block text-sm font-bold">Order type
            <select value={preferredMode} onChange={(event) => setPreferredMode(event.target.value as ShopMode)} className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2.5">
              <option value="retail">Retail</option>
              <option value="wholesale">Wholesale</option>
              <option value="mixed">Mixed (retail and wholesale together)</option>
            </select>
          </label>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-bold">Delivery</legend>
            <div role="radiogroup" aria-label="How should we deliver?" className="grid gap-2 sm:max-lg:grid-cols-3">
              {DELIVERY_KINDS.map((kind) => {
                const look = DELIVERY_LOOK[kind];
                const active = deliveryKind === kind;
                const available = kindAvailable(kind);
                const Icon = look.icon;
                const price = available ? kindPrice(kind) : '';
                return (
                  <button
                    key={kind}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={!available}
                    onClick={() => chooseKind(kind)}
                    style={{ borderColor: active ? look.color : undefined, background: active ? look.soft : undefined }}
                    className="flex w-full min-w-0 items-center gap-3 rounded-2xl border-2 border-line bg-white px-3.5 py-3 text-left transition hover:shadow-soft disabled:cursor-not-allowed disabled:opacity-55 sm:max-lg:min-h-[7rem] sm:max-lg:flex-col sm:max-lg:items-start sm:max-lg:gap-2"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white" style={{ background: look.color }}><Icon size={17} aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-extrabold leading-snug" style={{ color: active ? look.ink : undefined }}>{look.title}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-ink-soft">{available ? look.blurb : look.unavailable}</span>
                    </span>
                    {price && <span className="shrink-0 text-right text-xs font-extrabold sm:max-lg:mt-auto sm:max-lg:text-left" style={{ color: look.ink }}>{price}</span>}
                    <span aria-hidden className={'grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 sm:max-lg:hidden ' + (active ? '' : 'border-line')} style={active ? { borderColor: look.color } : undefined}>
                      {active && <span className="h-2.5 w-2.5 rounded-full" style={{ background: look.color }} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          {deliveryKind === 'window' && windowOptions.length > 0 && (
            <fieldset className="space-y-2 rounded-xl border-2 p-3" style={{ borderColor: DELIVERY_LOOK.window.color, background: DELIVERY_LOOK.window.soft }}>
              <legend className="px-1 text-sm font-extrabold" style={{ color: DELIVERY_LOOK.window.ink }}>Your delivery window</legend>
              <div className="grid gap-1.5">
                {windowOptions.map((option) => (
                  <label key={option.value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-white px-3 py-2 text-sm font-bold ring-1 ring-line has-[:checked]:ring-2 has-[:checked]:ring-leaf">
                    <input type="radio" name="delivery-window" value={option.value} checked={deliveryWindow === option.value} onChange={() => setDeliveryWindow(option.value)} className="accent-leaf" />
                    <span className="flex-1">{windowTitle(option)}</span>
                    <span className="text-xs font-extrabold text-leaf-deep">{option.fee === null ? 'Priced for your basket' : option.fee === 0 ? 'Free' : formatTZS(option.fee)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {deliveryWindow === 'custom' && (
            <fieldset className="space-y-2 rounded-xl border-2 p-3" style={{ borderColor: DELIVERY_LOOK.custom.color, background: DELIVERY_LOOK.custom.soft }}>
              <legend className="px-1 text-sm font-extrabold" style={{ color: DELIVERY_LOOK.custom.ink }}>Your delivery time</legend>
              <p className="text-xs text-ink-soft">Any half hour from 07:00 to 19:00.</p>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-bold">Day
                  <select value={activeCustomDay?.key ?? ''} onChange={(event) => { setCustomDay(event.target.value); setRequestedAt(''); }} className="mt-1 w-full rounded-xl border border-line bg-white px-2 py-2 text-sm">
                    {customDays.map((day) => <option key={day.key} value={day.key}>{day.label}</option>)}
                  </select>
                </label>
                <label className="block text-xs font-bold">Time
                  <select value={customTime} onChange={(event) => setRequestedAt(event.target.value)} className="mt-1 w-full rounded-xl border border-line bg-white px-2 py-2 text-sm">
                    <option value="">Choose a time</option>
                    {activeCustomDay?.slots.map((slot) => <option key={slot.iso} value={slot.iso}>{slot.label}</option>)}
                  </select>
                </label>
              </div>
              {customTime && <p className="text-sm font-bold" style={{ color: DELIVERY_LOOK.custom.ink }}>{customSlotLabel(customTime, deliveryClock)}{quote ? ` · ${formatTZS(quote.delivery_fee)}` : ''}</p>}
            </fieldset>
          )}
          {deliveryWindow === 'emergency' && (
            <fieldset className="space-y-3 rounded-xl border-2 p-3 text-sm text-ink" style={{ borderColor: DELIVERY_LOOK.emergency.color, background: DELIVERY_LOOK.emergency.soft }}>
              <legend className="px-1 text-sm font-extrabold" style={{ color: DELIVERY_LOOK.emergency.ink }}>Emergency delivery, 24 hours</legend>
              <p>A dedicated rider, any hour{quote ? <>: <strong>{formatTZS(quote.delivery_fee)}</strong></> : ''}.</p>
              <div>
                <p className="text-xs font-bold">Time <span className="font-normal text-ink-mute">(optional)</span></p>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <label className="block text-xs font-bold"><span className="sr-only">Emergency delivery day</span>
                    <select value={activeEmergencyDay?.key ?? ''} onChange={(event) => { setEmergencyDay(event.target.value); setEmergencyAt(''); }} className="w-full rounded-xl border border-line bg-white px-2 py-2 text-sm">
                      {emergencyDays.map((day) => <option key={day.key} value={day.key}>{day.label}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-bold"><span className="sr-only">Emergency delivery time</span>
                    <select value={emergencyTime} onChange={(event) => setEmergencyAt(event.target.value)} className="w-full rounded-xl border border-line bg-white px-2 py-2 text-sm">
                      <option value="">As soon as possible</option>
                      {activeEmergencyDay?.slots.map((slot) => <option key={slot.iso} value={slot.iso}>{slot.label}</option>)}
                    </select>
                  </label>
                </div>
                <p className="mt-1 text-xs font-bold" style={{ color: DELIVERY_LOOK.emergency.ink }}>{emergencyTime ? customSlotLabel(emergencyTime, deliveryClock) : 'As soon as it is packed'}</p>
              </div>
              <div>
                <p className="text-xs font-bold">Note for the rider <span className="font-normal text-ink-mute">(optional)</span></p>
                <div role="group" aria-label="Quick notes for the rider" className="mt-1 flex flex-wrap gap-1.5">
                  {DELIVERY_MEMOS.map((memo) => {
                    const on = memos.includes(memo);
                    return (
                      <button key={memo} type="button" aria-pressed={on} onClick={() => setMemos((current) => on ? current.filter((item) => item !== memo) : [...current, memo])}
                        className="min-h-9 rounded-full border px-3 py-1 text-xs font-bold transition"
                        style={on ? { background: DELIVERY_LOOK.emergency.color, borderColor: DELIVERY_LOOK.emergency.color, color: '#FFFFFF' } : { background: '#FFFFFF', borderColor: '#E0E0E0', color: '#1B1B1B' }}>
                        {memo}
                      </button>
                    );
                  })}
                </div>
                <label className="mt-2 block text-xs font-bold"><span className="sr-only">Your own note</span>
                  <textarea value={memoText} onChange={(event) => setMemoText(event.target.value.slice(0, DELIVERY_NOTE_MAX))} rows={2} maxLength={DELIVERY_NOTE_MAX} placeholder="Anything else, such as the gate colour or a landmark" className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm font-normal" />
                </label>
              </div>
            </fieldset>
          )}

          <label className="block text-sm font-bold">Name
            <input value={contact.name} onChange={(event) => setContact((current) => ({ ...current, name: event.target.value }))} placeholder="Enter your full name" autoComplete="name" className="mt-1 w-full rounded-xl border border-line px-3 py-2.5 font-normal" />
          </label>
          <label className="block text-sm font-bold">Email <span className="font-normal text-ink-mute">(optional)</span>
            <input type="email" value={contact.email} onChange={(event) => setContact((current) => ({ ...current, email: event.target.value }))} placeholder="We email your receipt and invoice" autoComplete="email" className="mt-1 w-full rounded-xl border border-line px-3 py-2.5 font-normal" />
          </label>
          <div className="grid grid-cols-[112px_1fr] gap-2">
            <div>
              <span className="mb-1 block text-sm font-bold">Country code</span>
              <CountryCodePicker value={phoneDial} onChange={setPhoneDial} />
            </div>
            <label className="block text-sm font-bold">Phone number
              <input type="tel" value={contact.phone} onChange={(event) => setContact((current) => ({ ...current, phone: event.target.value }))} placeholder="Phone number" autoComplete="tel" className="mt-1 w-full rounded-xl border border-line px-3 py-2.5 font-normal" />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={forSomeoneElse} onChange={(event) => setForSomeoneElse(event.target.checked)} />
            I’m ordering for someone else
          </label>
          {forSomeoneElse && (
            <fieldset className="space-y-3 rounded-xl border border-line p-3">
              <legend className="px-1 text-sm font-bold">Recipient details</legend>
              <label className="block text-sm font-bold">Recipient name
                <input value={recipient.name} maxLength={120} placeholder="Enter the recipient’s full name" onChange={(event) => setRecipient((current) => ({ ...current, name: event.target.value }))} className="mt-1 w-full rounded-xl border border-line px-3 py-2.5 font-normal" />
              </label>
              <div className="grid grid-cols-[112px_1fr] gap-2">
                <div>
                  <span className="mb-1 block text-sm font-bold">Country code</span>
                  <CountryCodePicker value={recipientDial} onChange={setRecipientDial} />
                </div>
                <label className="block text-sm font-bold">Recipient phone
                  <input type="tel" value={recipient.phone} maxLength={32} placeholder="Phone number" onChange={(event) => setRecipient((current) => ({ ...current, phone: event.target.value }))} className="mt-1 w-full rounded-xl border border-line px-3 py-2.5 font-normal" />
                </label>
              </div>
            </fieldset>
          )}

          {pushPayment ? (
            <PushWaiting
              payment={pushPayment}
              onPaid={(id) => { setPushPayment(null); setOrderId(id); clear(); }}
              onCancel={() => setPushPayment(null)}
            />
          ) : payOptions.length > 0 && (
            <PaymentPanel
              options={payOptions}
              selectedKey={selectedPay?.key ?? ''}
              onSelect={setSelectedPayKey}
              amountLabel={quote ? new Intl.NumberFormat(undefined, { style: 'currency', currency: quote.payment_currency }).format(quote.payment_amount) : null}
              currency={quote?.payment_currency ?? (paymentMethod === 'online' ? market.currency : 'TZS')}
              phone={pushPhone}
              onPhoneChange={setPushPhone}
              hostedPhoneField={(
                <div className="grid grid-cols-[112px_1fr] gap-2">
                  <div>
                    <span className="mb-1 block text-sm font-bold">Country code</span>
                    <CountryCodePicker value={paymentPhoneDial} onChange={setPaymentPhoneDial} />
                  </div>
                  <label className="block text-sm font-bold">{selectedPay?.kind === 'mobile_hosted' && selectedPay.cards ? 'Phone number' : 'Mobile money number'}
                    <input type="tel" autoComplete="tel" value={paymentPhone} onChange={(event) => setPaymentPhone(event.target.value)} placeholder="Optional" className="mt-1 w-full rounded-xl border border-line px-3 py-2.5 font-normal" />
                  </label>
                </div>
              )}
            />
          )}

          <OrderLocations destination={market.location ?? null} placeName={market.placeName || null} shopper={shopper.state} onAsk={shopper.ask} forSomeoneElse={forSomeoneElse} />
          <PromoCodeField
            applied={promoCode}
            promo={quote?.promo ?? null}
            checking={Boolean(promoCode) && !quote && !quoteError}
            onApply={setPromoCode}
            onRemove={() => setPromoCode('')}
            format={formatTZS}
          />
          {quoteError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{quoteError}</p>}
          {paymentMethod === 'online' && options && !options.payment_currencies.includes(market.currency) && <p role="alert" className="text-sm text-red-700">
            Online payments support {options.payment_currencies.join(', ')}. Choose a supported currency above, or pay on delivery in {options.cash_currency}.
          </p>}
          {quote && (
            <div className="space-y-2 border-t border-line pt-3 text-sm">
              <p className="flex justify-between"><span>Items (server quote)</span><strong>{formatTZS(quote.subtotal)}</strong></p>
              <p className="flex justify-between"><span>Delivery</span><strong>{formatTZS(quote.delivery_fee)}</strong></p>
              {(quote.discount ?? 0) > 0 && (
                <p className="flex justify-between font-bold text-leaf-deep"><span>Promo {quote.promo?.code}</span><strong>-{formatTZS(quote.discount ?? 0)}</strong></p>
              )}
              <p className="flex justify-between text-base"><span>Total</span><strong>{formatTZS(quote.amount)}</strong></p>
              <p className="flex flex-wrap justify-between gap-2 font-bold"><span>Amount to pay ({quote.payment_currency})</span><strong>{new Intl.NumberFormat(undefined, { style: 'currency', currency: quote.payment_currency }).format(quote.payment_amount)}</strong></p>
              {quote.delivery_fee > 0 && (
                <label className="flex items-start gap-2 pt-1">
                  <input type="checkbox" checked={acceptedFee} onChange={(event) => setAcceptedFee(event.target.checked)} />
                  <span>I accept the quoted delivery charge.</span>
                </label>
              )}
            </div>
          )}
          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
          {!pushPayment && <button type="button" onClick={() => { void submit(); }} disabled={busy || lines.length === 0 || !shopper.pin || !market.location} style={{ backgroundColor: theme.button, color: theme.buttonText }} className="w-full rounded-xl px-4 py-3 font-extrabold disabled:cursor-not-allowed disabled:opacity-50">
            {busy
              ? (selectedPay?.kind === 'mobile_push' ? 'Sending prompt…' : 'Placing order…')
              : selectedPay?.kind === 'mobile_push'
                ? `Pay with ${selectedPay.label}`
                : paymentMethod === 'online' ? 'Continue to secure payment' : 'Place order'}
          </button>}
        </div>
      </aside>
    </main>
  );
}
