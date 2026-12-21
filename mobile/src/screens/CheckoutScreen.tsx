import { userFacingMessage } from '../lib/user-facing-error';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { View as MotiView } from 'moti/build/components/view';
import ScreenHeader from '../components/ScreenHeader';
import PaymentFrame from '../components/PaymentFrame';
import { ApiRequestError, CheckoutQuote, confirmPayment, CustomerOrder, DeliveryEta, DeliveryOption, deliveryWindowLabel, fetchCheckoutQuote, fetchDeliveryOptions, fetchPaymentMethods, initializePayment, placeCashOrder, SavedPaymentMethod } from '../lib/api';
import { isPlaceUnset, useDeliveryActions, useDeliveryPlace } from '../lib/location';
import { PromoField, ShopperPinRow, useShopperPin } from '../components/CheckoutExtras';
import { useAccount } from '../store/AccountContext';
import { useStore } from '../store/StoreContext';
import { colors, glass, glassElevated, glassSoft, radius, shadow, volumeTheme } from '../theme';
import { useCurrency } from '../lib/currency';
import CurrencySelector from '../components/CurrencySelector';
import { verifyAfterPaymentBrowser } from '../lib/payment-confirmation';
import { API_URL } from '../lib/supabase';
import { availableDailyDeliveryWindows, buildDeliveryNote, customDeliveryDays, customSlotLabel, dailyDeliveryDay, DELIVERY_MEMOS, DELIVERY_NOTE_MAX, emergencyDeliveryDays } from '../lib/delivery-time';
import CountryCodePicker from '../components/CountryCodePicker';
import { orderMode } from '../lib/volume';
import { useOnline } from '../lib/offline';
import { labeledName, lineCounts, MIN_LINE_TOTAL_TZS, PACKAGES } from '../lib/variants';

type DeliveryKind = 'window' | 'custom' | 'emergency';
const deliveryKindOf = (value: string): DeliveryKind => (value === 'custom' || value === 'emergency' ? value : 'window');
/** Each way to deliver has its own colour: green windows, blue custom time, red-orange emergency. */
const DELIVERY_LOOK: Record<DeliveryKind, { title: string; color: string; soft: string; ink: string; icon: 'time-outline' | 'calendar-outline' | 'flash-outline' }> = {
  window: { title: 'Window delivery', color: '#2E7D32', soft: '#E8F5E9', ink: '#1B5E20', icon: 'time-outline' },
  custom: { title: 'Custom delivery', color: '#1565C0', soft: '#E3F2FD', ink: '#0D47A1', icon: 'calendar-outline' },
  emergency: { title: 'Emergency delivery', color: '#D84315', soft: '#FBE9E7', ink: '#BF360C', icon: 'flash-outline' },
};

WebBrowser.maybeCompleteAuthSession();

type PaymentSession = Awaited<ReturnType<typeof initializePayment>>;
type CheckoutPayment = 'online' | 'cash_on_delivery';
type PaymentProviderOption = {
  id: 'stripe' | 'snippe' | 'pesapal' | 'paypal';
  label: string;
  channels?: PaymentChannel[];
  methods: string[];
  currencies: string[];
  requires_phone: boolean;
};
type PaymentChannel = 'mobile_money' | 'cards' | 'other';
const paymentChannels: { id: PaymentChannel; label: string }[] = [
  { id: 'mobile_money', label: 'Mobile money' },
  { id: 'cards', label: 'Cards & wallets' },
  { id: 'other', label: 'Other methods' },
];

function providerSupportsChannel(provider: PaymentProviderOption, channel: PaymentChannel): boolean {
  if (provider.channels) return provider.channels.includes(channel);
  if (channel === 'mobile_money') return provider.requires_phone;
  if (channel === 'cards') return provider.id !== 'snippe';
  return provider.id === 'stripe' || provider.id === 'paypal';
}

type CheckoutOptions = {
  payment_currencies: string[];
  cash_currency: string;
  payment_providers?: PaymentProviderOption[];
};

export default function CheckoutScreen({ navigation }: any) {
  const { lines: basketLines, mode, linePrice, clear, setLastOrderId } = useStore();
  const online = useOnline();
  // Lines worth less than TZS 500 stay in the basket but are left out of this order.
  const lineEstimate = (line: (typeof basketLines)[number]) => {
    const unit = linePrice(line);
    return unit === null ? null : Math.round(unit * line.qty);
  };
  const lines = useMemo(() => basketLines.filter((line) => lineCounts(lineEstimate(line))), [basketLines, linePrice]);
  const leftOut = basketLines.filter((line) => !lineCounts(lineEstimate(line)));
  const { profile, user, addresses, isSignedIn, selectAddress } = useAccount();
  const place = useDeliveryPlace();
  const { setPlace } = useDeliveryActions();
  const shopper = useShopperPin();
  const [promoCode, setPromoCode] = useState('');
  const { currency, formatPrice: formatTZS } = useCurrency();
  const [forSomeoneElse, setForSomeoneElse] = useState(false);
  const [recipient, setRecipient] = useState({ name: '', phone: '' });
  const [recipientDial, setRecipientDial] = useState('+255');
  const [checkoutOptions, setCheckoutOptions] = useState<CheckoutOptions | null>(null);
  const [name, setName] = useState(profile.fullName);
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(profile.phone);
  const [phoneDial, setPhoneDial] = useState('+255');
  const [paymentPhone, setPaymentPhone] = useState('');
  const [paymentPhoneDial, setPaymentPhoneDial] = useState('+255');
  const [preferredPaymentProvider, setPreferredPaymentProvider] = useState<PaymentProviderOption['id'] | ''>('');
  const [paymentChannel, setPaymentChannel] = useState<PaymentChannel>('mobile_money');
  const [savedPaymentMethods, setSavedPaymentMethods] = useState<SavedPaymentMethod[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(addresses.find((address) => address.isDefault)?.id ?? null);
  const [payment, setPayment] = useState<PaymentSession | null>(null);
  const [paymentBasketKey, setPaymentBasketKey] = useState<string | null>(null);
  const [paymentSummary, setPaymentSummary] = useState<Omit<CustomerOrder, 'id' | 'created_at'> | null>(null);
  const [deliveryWindow, setDeliveryWindow] = useState<DeliveryEta>('morning');
  const [deliveryOptions, setDeliveryOptions] = useState<DeliveryOption[]>([]);
  const [quotedBasket, setQuotedBasket] = useState<{ key: string; quote: CheckoutQuote } | null>(null);
  const [quoteError, setQuoteError] = useState('');
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteRefreshVersion, setQuoteRefreshVersion] = useState(0);
  const [acceptedDeliveryFee, setAcceptedDeliveryFee] = useState(false);
  const [checkoutPayment, setCheckoutPayment] = useState<CheckoutPayment>('online');
  const [cashRequestKey, setCashRequestKey] = useState('');
  const [pendingVerification, setPendingVerification] = useState<{ txRef: string; orderTrackingId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [paymentVisible, setPaymentVisible] = useState(false);
  const [deliveryClock, setDeliveryClock] = useState(() => new Date());
  const [paymentOrigin, setPaymentOrigin] = useState('');
  const finishingPayment = useRef(false);
  const dailyDelivery = mode === 'retail' || mode === 'wholesale';
  const dailyWindows = useMemo(() => availableDailyDeliveryWindows(deliveryClock), [deliveryClock]);
  const effectiveMode = orderMode(lines, mode === 'wholesale' ? 'wholesale' : 'retail');
  const customDays = useMemo(() => customDeliveryDays(deliveryClock), [deliveryClock]);
  const [customDay, setCustomDay] = useState('');
  const [requestedAt, setRequestedAt] = useState('');
  const activeCustomDay = customDays.find((day) => day.key === customDay) ?? customDays[0];
  const customTime = deliveryWindow === 'custom' && activeCustomDay?.slots.some((slot) => slot.iso === requestedAt) ? requestedAt : '';
  // Emergency: no time means "as soon as it is packed"; a picked time may be any half hour, an hour or more ahead.
  const emergencyDays = useMemo(() => emergencyDeliveryDays(deliveryClock), [deliveryClock]);
  const [emergencyDay, setEmergencyDay] = useState('');
  const [emergencyAt, setEmergencyAt] = useState('');
  const activeEmergencyDay = emergencyDays.find((day) => day.key === emergencyDay) ?? emergencyDays[0];
  const emergencyTime = deliveryWindow === 'emergency' && activeEmergencyDay?.slots.some((slot) => slot.iso === emergencyAt) ? emergencyAt : '';
  const [memos, setMemos] = useState<string[]>([]);
  const [memoText, setMemoText] = useState('');
  const deliveryNote = deliveryWindow === 'emergency' ? buildDeliveryNote(memos, memoText) : '';
  const customField = {
    ...(deliveryWindow === 'custom' && customTime ? { requested_delivery_at: customTime } : {}),
    ...(deliveryWindow === 'emergency' && emergencyTime ? { requested_delivery_at: emergencyTime } : {}),
    ...(deliveryNote ? { delivery_note: deliveryNote } : {}),
  };
  // Emergency is always offered and custom whenever a slot is left; the windows depend on the order type.
  // (The old single expression let the ternary swallow both, so only windows ever showed.)
  const availableDeliveryOptions = useMemo(() => deliveryOptions.filter((option) => {
    if (option.value === 'emergency') return true;
    if (option.value === 'custom') return customDays.length > 0;
    return dailyDelivery
      ? dailyWindows.includes(option.value as 'morning' | 'evening')
      : option.value !== 'morning' && option.value !== 'evening';
  }), [deliveryOptions, dailyDelivery, dailyWindows, customDays.length]);
  const tierTheme = volumeTheme(mode);
  const currencyPaymentProviders = (checkoutOptions?.payment_providers ?? [])
    .filter((provider) => provider.currencies.includes(currency));
  const channelProviderIds = (channel: PaymentChannel) => currencyPaymentProviders
    .filter((provider) => providerSupportsChannel(provider, channel)).map((provider) => provider.id).join(',');
  // One provider such as Pesapal takes mobile money and cards on the same page: show them as one choice.
  const cardsWithMobile = channelProviderIds('cards') !== '' && channelProviderIds('cards') === channelProviderIds('mobile_money');
  const availablePaymentChannels = paymentChannels
    .filter((channel) => currencyPaymentProviders.some((provider) => providerSupportsChannel(provider, channel.id)))
    .filter((channel) => !(cardsWithMobile && channel.id === 'cards'))
    .map((channel) => cardsWithMobile && channel.id === 'mobile_money' ? { ...channel, label: 'Mobile money & cards' } : channel);
  const selectedChannel = availablePaymentChannels.find((channel) => channel.id === paymentChannel)
    ?? availablePaymentChannels[0];
  const channelPaymentProviders = selectedChannel
    ? currencyPaymentProviders.filter((provider) => providerSupportsChannel(provider, selectedChannel.id))
    : [];
  const selectedPaymentProvider = channelPaymentProviders.find((provider) => provider.id === preferredPaymentProvider)
    ?? channelPaymentProviders[0];
  const providerNeedsPhone = selectedPaymentProvider
    ? selectedPaymentProvider.requires_phone && selectedChannel?.id === 'mobile_money'
    : true;
  useEffect(() => {
    const timer = setInterval(() => setDeliveryClock(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const quoteKey = useMemo(
    () => JSON.stringify({
      mode: effectiveMode,
      lines: lines.map(({ product, qty, pkg }) => [product.id, qty, pkg ?? null]),
      lat: place.lat,
      lng: place.lng,
      approximate: place.approximate,
      deliveryWindow,
      customTime,
      currency: checkoutPayment === 'online' ? currency : 'TZS',
      promoCode,
    }),
    [effectiveMode, lines, place.lat, place.lng, place.approximate, deliveryWindow, customTime, checkoutPayment, currency, promoCode],
  );
  const quote = quotedBasket?.key === quoteKey ? quotedBasket.quote : null;
  const km = quote?.distance_km;
  const speedFee = quote?.speed_fee;
  const estimate = quote?.amount ?? 0;
  const paidDelivery = (quote?.delivery_fee ?? 0) > 0;
  const basketKey = useMemo(
    () => JSON.stringify({ mode: effectiveMode, lines: lines.map(({ product, qty, pkg }) => [product.id, qty, pkg ?? null]), lat: place.lat, lng: place.lng, label: place.label, approximate: place.approximate, name, email, phone, paymentPhone, deliveryWindow, customTime, checkoutPayment, currency, paymentChannel, preferredPaymentProvider, forSomeoneElse, recipient, promoCode }),
    [effectiveMode, lines, place.lat, place.lng, place.label, place.approximate, name, email, phone, paymentPhone, deliveryWindow, customTime, checkoutPayment, currency, paymentChannel, preferredPaymentProvider, forSomeoneElse, recipient, promoCode],
  );
  const currentBasketKey = useRef(basketKey);
  currentBasketKey.current = basketKey;

  useEffect(() => {
    if (pendingVerification) return;
    setPayment(null);
    setPaymentBasketKey(null);
    setPaymentSummary(null);
    setCashRequestKey('');
  }, [basketKey, pendingVerification]);

  useEffect(() => {
    let active = true;
    setQuotedBasket(null);
    setQuoteError('');
    setAcceptedDeliveryFee(false);
    if (!lines.length || !availableDeliveryOptions.some((option) => option.value === deliveryWindow) || (deliveryWindow === 'custom' && !customTime)) {
      setQuoteLoading(false);
      return () => {
        active = false;
      };
    }
    setQuoteLoading(true);
    void fetchCheckoutQuote({
      mode: effectiveMode,
      delivery_window: deliveryWindow,
      ...(deliveryWindow === 'custom' ? { requested_delivery_at: customTime } : {}),
      items: lines.map((line) => ({ product_id: line.product.id, qty: line.qty, ...(line.pkg ? { package: line.pkg } : {}) })),
      lat: place.lat,
      lng: place.lng,
      currency: checkoutPayment === 'online' ? currency : 'TZS',
      client_platform: 'mobile',
      ...(promoCode ? { promo_code: promoCode } : {}),
    }).then((result) => {
      if (active) setQuotedBasket({ key: quoteKey, quote: result });
    }).catch((error: unknown) => {
      if (active) setQuoteError(userFacingMessage(error, 'Could not prepare your delivery quote.'));
    }).finally(() => {
      if (active) setQuoteLoading(false);
    });
    return () => {
      active = false;
    };
  }, [quoteKey, quoteRefreshVersion, availableDeliveryOptions, lines, effectiveMode, deliveryWindow, customTime, place.lat, place.lng, place.approximate, currency, checkoutPayment, promoCode]);

  useEffect(() => {
    let active = true;
    void fetch(`${API_URL}/checkout/options`).then(async (response) => {
      if (!response.ok) throw new Error('Could not load supported payment currencies.');
      const options = await response.json() as CheckoutOptions;
      if (active) setCheckoutOptions(options);
    }).catch((error: unknown) => {
      console.error('Could not load supported payment currencies:', error);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!name && profile.fullName) setName(profile.fullName);
    if (!email && user?.email) setEmail(user.email);
    if (!phone && profile.phone) setPhone(profile.phone);
  }, [profile.fullName, profile.phone, user?.email, name, email, phone]);

  useEffect(() => {
    if (!isSignedIn) {
      setSavedPaymentMethods([]);
      return;
    }
    let active = true;
    void fetchPaymentMethods().then((methods) => {
      if (!active) return;
      setSavedPaymentMethods(methods);
      const preferred = methods.find((method) => method.is_default) ?? methods[0];
      if (preferred) setPaymentPhone((current) => current || preferred.phone_e164);
    }).catch((error: unknown) => {
      console.error('Could not load saved payment methods:', error);
    });
    return () => {
      active = false;
    };
  }, [isSignedIn]);

  useEffect(() => {
    let active = true;
    void fetchDeliveryOptions().then((options) => {
      if (!active) return;
      setDeliveryOptions(options);
    }).catch((error: unknown) => {
      console.error('Could not load delivery options:', error);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (availableDeliveryOptions.some((option) => option.value === deliveryWindow)) return;
    setDeliveryWindow(dailyDelivery ? 'morning' : '24h');
  }, [availableDeliveryOptions, dailyDelivery, deliveryWindow]);

  const chooseAddress = async (id: string) => {
    const saved = addresses.find((address) => address.id === id);
    if (!saved) return;
    try {
      await selectAddress(id);
      await setPlace({ lat: saved.lat, lng: saved.lng, label: saved.address, approximate: false });
      setSelectedAddressId(id);
    } catch (error) {
      Alert.alert('Could not select address', userFacingMessage(error, 'Please try again.'));
    }
  };

  const validate = () => {
    if (!lines.length) {
      Alert.alert('Your basket is empty', 'Add an item before starting checkout.');
      return false;
    }
    if (deliveryWindow === 'custom' && !customTime) {
      Alert.alert('Choose your delivery time', 'Pick the day and half hour for your custom delivery.');
      return false;
    }
    if (!availableDeliveryOptions.length || speedFee === undefined) {
      Alert.alert('Delivery options unavailable', 'No delivery times have a configured price yet. Please try again later.');
      return false;
    }
    if (!quote || quoteLoading) {
      Alert.alert('Delivery quote unavailable', quoteError || 'Wait for the latest farm stock and delivery price to load, then try again.');
      return false;
    }
    if (promoCode && quote.promo?.error) {
      Alert.alert('Promo code', `${quote.promo.error} Remove the code to continue without it.`);
      return false;
    }
    if (isPlaceUnset(place)) {
      Alert.alert('Where should we deliver?', 'Set the exact delivery location on the map before placing your order.');
      return false;
    }
    if (!shopper.pin) {
      Alert.alert('Share where you are', 'Every order records where the phone placing it is, so our team can reach you and the delivery place. Allow location access to continue.');
      void shopper.read();
      return false;
    }
    if (paidDelivery && !acceptedDeliveryFee) {
      Alert.alert('Confirm delivery charge', 'Accept the server-quoted delivery charge to continue, or change the delivery address.');
      return false;
    }
    const fullPhone = phone.trim().startsWith('+') ? phone.trim() : `${phoneDial}${phone.replace(/[^0-9]/g, '').replace(/^0/, '')}`;
    if (!name.trim() || !fullPhone) {
      Alert.alert('Complete your contact details', 'Add your name and a phone number for the delivery.');
      return false;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      Alert.alert('Check your email address', 'Enter a valid email address, or leave it empty.');
      return false;
    }
    if (fullPhone.length < 5) {
      Alert.alert('Check your phone number', 'Enter a phone number where the delivery team can reach you.');
      return false;
    }
    const recipientPhone = recipient.phone.trim().startsWith('+') ? recipient.phone.trim() : `${recipientDial}${recipient.phone.replace(/[^0-9]/g, '').replace(/^0/, '')}`;
    if (forSomeoneElse && (!recipient.name.trim() || !/^\+[1-9]\d{7,14}$/.test(recipientPhone))) {
      Alert.alert('Complete recipient details', 'Enter the recipient’s name and phone number.');
      return false;
    }
    if (checkoutPayment === 'online' && !checkoutOptions?.payment_currencies.includes(currency)) {
      Alert.alert('Payment currency unavailable', checkoutOptions
        ? `Online payments support ${checkoutOptions.payment_currencies.join(', ')}. Choose a supported currency or pay on delivery in ${checkoutOptions.cash_currency}.`
        : 'Supported payment currencies could not be loaded. Please try again.');
      return false;
    }
    if (checkoutPayment === 'online' && checkoutOptions?.payment_providers && !currencyPaymentProviders.length) {
      Alert.alert('Payment method unavailable', `Online payments are currently unavailable for ${currency}. Choose another currency or pay on delivery.`);
      return false;
    }
    // Mixed baskets are fine: each line is priced at its own retail, wholesale, bulk or mega-bulk tier.
    return true;
  };

  const completeOrder = async (txRef: string, orderTrackingId: string) => {
    setPendingVerification({ txRef, orderTrackingId });
    try {
      const result = await confirmPayment(txRef, orderTrackingId);
      const order = paymentSummary
        ? { ...paymentSummary, id: result.order_id, created_at: new Date().toISOString() }
        : undefined;
      if (paymentBasketKey === currentBasketKey.current) clear();
      setLastOrderId(result.order_id);
      setPayment(null);
      setPaymentBasketKey(null);
      setPaymentSummary(null);
      setPendingVerification(null);
      navigation.navigate('Tabs', { screen: 'Tracking', params: { orderId: result.order_id, order, newlyPlaced: true } });
      if (!order) Alert.alert('Order confirmed', 'The checkout summary is unavailable. Check order tracking or contact Saplaya with your order ID.');
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 402) {
        setPayment(null);
        setPaymentBasketKey(null);
        setPaymentSummary(null);
        setPendingVerification(null);
        Alert.alert('Payment not completed', `${userFacingMessage(error, 'Please check the payment status and try again.')} Your basket is still available.`);
        return;
      }
      Alert.alert(
        'Payment not yet verified',
        `${userFacingMessage(error, 'The payment could not be verified right now.')} Your basket is still here. Retry verification before starting another payment.`,
      );
    }
  };

  const openPayment = (session: PaymentSession) => {
    const references = { txRef: session.tx_ref, orderTrackingId: session.order_tracking_id };
    setPendingVerification(references);
    setPaymentOrigin(new URL(session.payment_url).hostname);
    setPaymentVisible(true);
  };

  const finishEmbeddedPayment = async () => {
    if (!pendingVerification || finishingPayment.current) return;
    finishingPayment.current = true;
    setPaymentVisible(false);
    setBusy(true);
    try {
      await completeOrder(pendingVerification.txRef, pendingVerification.orderTrackingId);
    } finally {
      finishingPayment.current = false;
      setBusy(false);
    }
  };

  const openBrowserFallback = async () => {
    if (!payment || !pendingVerification || finishingPayment.current) return;
    finishingPayment.current = true;
    setPaymentVisible(false);
    setBusy(true);
    try {
      const callbackUrl = Linking.createURL('payment-callback');
      await verifyAfterPaymentBrowser(
        pendingVerification,
        () => WebBrowser.openAuthSessionAsync(payment.payment_url, callbackUrl, { preferEphemeralSession: true }),
        completeOrder,
      );
    } catch (error) {
      Alert.alert(
        'Could not open payment',
        `${userFacingMessage(error, 'Please try again.')} Check payment status before starting another payment.`,
      );
    } finally {
      finishingPayment.current = false;
      setBusy(false);
    }
  };

  const buildOrderItems = (pricedItems: { product_id: string; unit_price: number }[], currentQuote: CheckoutQuote): CustomerOrder['order_items'] | null => {
    const items: CustomerOrder['order_items'] = [];
    for (const line of lines) {
      const quoted = currentQuote.items.find((item) => item.requested_product_id === line.product.id);
      const priced = pricedItems.find((item) => item.product_id === quoted?.product_id);
      if (!priced || !Number.isFinite(priced.unit_price)) return null;
      items.push({
        qty: line.qty,
        unit_price: priced.unit_price,
        products: { name: line.pkg ? `${labeledName(line.product)} · ${PACKAGES[line.pkg].label} packaging` : labeledName(line.product), unit: line.product.unit, image_url: line.product.image_url },
      });
    }
    return items;
  };

  const startCheckout = async () => {
    if (!validate()) return;
    setBusy(true);
    try {
      if (checkoutPayment === 'cash_on_delivery') {
        const requestKey = cashRequestKey || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
        if (!cashRequestKey) setCashRequestKey(requestKey);
        const result = await placeCashOrder({
          mode: effectiveMode,
          delivery_window: deliveryWindow,
          ...customField,
          delivery_fee_accepted: acceptedDeliveryFee,
          quoted_delivery_fee: quote!.delivery_fee,
          quoted_subtotal: quote!.subtotal,
          request_key: requestKey,
          items: quote!.items.map((item) => ({ product_id: item.product_id, qty: item.qty, ...(item.package ? { package: item.package } : {}) })),
          lat: place.lat,
          lng: place.lng,
          customer: { name: name.trim(), email: email.trim(), phone: phone.trim().startsWith('+') ? phone.trim() : `${phoneDial}${phone.replace(/[^0-9]/g, '').replace(/^0/, '')}` },
          delivery_address: place.label,
          shopper_location: shopper.pin!,
          ...(promoCode ? { promo_code: promoCode } : {}),
          ...(forSomeoneElse ? { recipient: { name: recipient.name.trim(), phone: recipient.phone.trim().startsWith('+') ? recipient.phone.trim() : `${recipientDial}${recipient.phone.replace(/[^0-9]/g, '').replace(/^0/, '')}` } } : {}),
          currency: 'TZS',
        });
        const orderItems = quote ? buildOrderItems(result.items, quote) : null;
        const order = orderItems ? {
          id: result.order_id,
          mode: effectiveMode,
          status: 'pending' as const,
          subtotal: result.subtotal,
          delivery_fee: result.delivery_fee,
          discount: result.discount ?? 0,
          created_at: result.created_at,
          delivery_window: result.delivery_window,
          payment_method: 'cash_on_delivery' as const,
          order_items: orderItems,
        } : undefined;
        if (basketKey === currentBasketKey.current) clear();
        setLastOrderId(result.order_id);
        navigation.navigate('Tabs', { screen: 'Tracking', params: { orderId: result.order_id, order, newlyPlaced: true } });
        if (!order) Alert.alert('Order confirmed', 'The checkout summary is unavailable. Check order tracking or contact Saplaya with your order ID.');
        return;
      }

      if (!payment) {
        const initialized = await initializePayment({
          mode: effectiveMode,
          delivery_window: deliveryWindow,
          ...customField,
          delivery_fee_accepted: acceptedDeliveryFee,
          quoted_delivery_fee: quote!.delivery_fee,
          quoted_subtotal: quote!.subtotal,
          items: quote!.items.map((item) => ({ product_id: item.product_id, qty: item.qty, ...(item.package ? { package: item.package } : {}) })),
          lat: place.lat,
          lng: place.lng,
          customer: { name: name.trim(), email: email.trim(), phone: phone.trim().startsWith('+') ? phone.trim() : `${phoneDial}${phone.replace(/[^0-9]/g, '').replace(/^0/, '')}` },
          delivery_address: place.label,
          shopper_location: shopper.pin!,
          ...(promoCode ? { promo_code: promoCode } : {}),
          ...(forSomeoneElse ? { recipient: { name: recipient.name.trim(), phone: recipient.phone.trim().startsWith('+') ? recipient.phone.trim() : `${recipientDial}${recipient.phone.replace(/[^0-9]/g, '').replace(/^0/, '')}` } } : {}),
          currency,
          quoted_payment_amount: quote!.payment_amount,
          ...(selectedPaymentProvider ? { payment_provider: selectedPaymentProvider.id } : {}),
          ...(providerNeedsPhone ? {
            payment_phone: paymentPhone.trim().startsWith('+')
              ? paymentPhone.trim()
              : `${paymentPhoneDial}${(paymentPhone.trim() || phone).replace(/[^0-9]/g, '').replace(/^0/, '')}`,
          } : {}),
        });
        const orderItems = buildOrderItems(initialized.items, quote!);
        setPayment(initialized);
        setPaymentBasketKey(basketKey);
        setPaymentSummary(orderItems ? {
          mode: effectiveMode,
          status: 'pending',
          subtotal: initialized.subtotal,
          delivery_fee: initialized.delivery_fee,
          discount: initialized.discount ?? 0,
          delivery_window: deliveryWindow,
          payment_method: initialized.payment_provider ?? 'pesapal',
          order_items: orderItems,
        } : null);
        return;
      }

      openPayment(payment);
    } catch (error) {
      const message = userFacingMessage(error, 'Please check your connection and try again.');
      if (error instanceof ApiRequestError && error.code === 'location_required') void shopper.read();
      if (error instanceof ApiRequestError && error.status === 409) {
        setQuotedBasket(null);
        setAcceptedDeliveryFee(false);
        setQuoteRefreshVersion((version) => version + 1);
      }
      Alert.alert('Could not start checkout', message);
    } finally {
      setBusy(false);
    }
  };

  const retryVerification = async () => {
    if (!pendingVerification) return;
    setBusy(true);
    try {
      await completeOrder(pendingVerification.txRef, pendingVerification.orderTrackingId);
    } finally {
      setBusy(false);
    }
  };

  const resumePayment = () => {
    if (!payment) return;
    openPayment(payment);
  };

  if (!lines.length) {
    return (
      <SafeAreaView style={[styles.root, { backgroundColor: tierTheme.background }]} edges={['top']}>
        <ScreenHeader title="Checkout" onBack={() => navigation.goBack()} />
        <View style={styles.empty}>
          <Icon name="basket-outline" size={74} color={tierTheme.icon} />
          <Text style={styles.heading}>Your basket is empty</Text>
          <Text style={styles.subheading}>Add something fresh before checkout.</Text>
          <Pressable style={[styles.primaryButton, { backgroundColor: tierTheme.button }]} onPress={() => navigation.navigate('Tabs', { screen: 'Home' })}>
            <Text style={[styles.primaryText, { color: tierTheme.buttonText }]}>Back to shop</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: tierTheme.background }]} edges={['top']}>
      <ScreenHeader title="Checkout" onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <MotiView from={{ opacity: 0, translateY: 10 }} animate={{ opacity: 1, translateY: 0 }} transition={{ type: 'timing', duration: 230 }}>
          <Text style={styles.heading}>Delivery details</Text>
          <CurrencySelector />
          <Text style={styles.subheading}>Who should we contact about this order?</Text>
          <Field label="Full name" placeholder="Enter your full name" value={name} onChangeText={setName} autoComplete="name" editable={!pendingVerification} />
          <Field label="Email (optional)" placeholder="We email your receipt and invoice" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" editable={!pendingVerification} />
          <Text style={styles.label}>Phone number</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <CountryCodePicker value={phoneDial} onChange={setPhoneDial} accent={tierTheme.accent} />
            <View style={{ flex: 1 }}>
              <Field label="" placeholder="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" editable={!pendingVerification} />
            </View>
          </View>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: forSomeoneElse }} disabled={!!pendingVerification} style={styles.acceptDelivery} onPress={() => setForSomeoneElse((value) => !value)}>
            <Icon name={forSomeoneElse ? 'checkbox' : 'square-outline'} size={22} color={tierTheme.icon} />
            <Text style={styles.choiceHint}>I’m ordering for someone else</Text>
          </Pressable>
          {forSomeoneElse && (
            <View>
              <Text style={styles.helper}>Your receipt stays with you. Delivery goes to the confirmed destination below.</Text>
              <Field label="Recipient name" placeholder="Enter the recipient’s full name" value={recipient.name} onChangeText={(value) => setRecipient((current) => ({ ...current, name: value }))} editable={!pendingVerification} />
              <Text style={styles.label}>Recipient phone number</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <CountryCodePicker value={recipientDial} onChange={setRecipientDial} accent={tierTheme.accent} />
                <View style={{ flex: 1 }}>
                  <Field label="" placeholder="Phone number" keyboardType="phone-pad" value={recipient.phone} onChangeText={(value) => setRecipient((current) => ({ ...current, phone: value }))} editable={!pendingVerification} />
                </View>
              </View>
            </View>
          )}

          <View style={[styles.deliveryCard, glassElevated]}>
            <View style={styles.deliveryTop}>
              <View style={[styles.pin, { backgroundColor: tierTheme.soft }]}><Icon name="location" size={20} color={tierTheme.icon} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Delivering to</Text>
                <Text style={styles.address}>{place.label}</Text>
                <Text style={styles.helper}>
                  {km === undefined
                    ? (quoteLoading ? 'Checking available farms and delivery distance…' : 'Farm distance is unavailable')
                    : `${km.toFixed(1)} km to the furthest selected farm`}
                  {place.approximate ? ' · approximate delivery address' : ''}
                </Text>
              </View>
              <Pressable onPress={() => navigation.navigate('LocationPicker')} accessibilityLabel="Change delivery location" disabled={!!pendingVerification}>
                <Text style={[styles.change, { color: tierTheme.accent }]}>Change</Text>
              </Pressable>
            </View>
            {addresses.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.savedAddresses}>
                {addresses.map((address) => (
                  <Pressable
                    key={address.id}
                    disabled={!!pendingVerification}
                    style={[styles.addressChip, selectedAddressId === address.id && [styles.addressChipSelected, { borderColor: tierTheme.button, backgroundColor: tierTheme.soft }]]}
                    onPress={() => chooseAddress(address.id)}
                  >
                    <Text style={[styles.addressChipText, selectedAddressId === address.id && [styles.addressChipTextSelected, { color: tierTheme.accent }]]}>{address.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </View>

          <Text style={[styles.heading, { color: tierTheme.accent }]}>Choose delivery</Text>
          <Text style={styles.subheading}>Window delivery (green) is the lowest price, custom delivery (blue) lets you pick the time, emergency delivery (orange) comes as soon as your order is packed.</Text>
          <View style={styles.choiceRow}>
            {availableDeliveryOptions.map((option) => {
              const look = DELIVERY_LOOK[deliveryKindOf(option.value)];
              return (
              <Pressable
                key={option.value}
                disabled={!!pendingVerification}
                style={[styles.choiceCard, { borderLeftWidth: 5, borderLeftColor: look.color }, deliveryWindow === option.value && [styles.choiceSelected, { borderColor: look.color, backgroundColor: look.soft }]]}
                onPress={() => {
                  setDeliveryWindow(option.value);
                  setPayment(null);
                  setAcceptedDeliveryFee(false);
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: deliveryWindow === option.value }}
              >
                <Text style={[styles.choiceKind, { color: look.ink }]}>{look.title}</Text>
                <Icon name={look.icon} size={20} color={look.color} />
                <Text style={styles.choiceTitle}>
                  {(option.value === 'morning' || option.value === 'evening')
                    ? `${dailyDeliveryDay(option.value, deliveryClock)} · ${deliveryWindowLabel(option.value)}`
                    : option.title}
                </Text>
                <Text style={styles.choiceHint}>{option.fee === null ? 'Priced by distance and load' : option.fee === 0 ? 'No timeframe surcharge' : `+${formatTZS(option.fee)}`}</Text>
              </Pressable>
              );
            })}
          </View>
          {deliveryWindow === 'custom' && (
            <View style={styles.customBox}>
              <Text style={styles.customTitle}>Your delivery time</Text>
              <Text style={styles.helper}>Any half hour from 07:00 to 19:00, at least two hours from now. Priced below emergency delivery.</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.slotRow}>
                {customDays.map((day) => {
                  const selected = day.key === activeCustomDay?.key;
                  return (
                    <Pressable key={day.key} style={[styles.slotChip, selected && styles.slotChipOn]} onPress={() => { setCustomDay(day.key); setRequestedAt(''); }} accessibilityRole="radio" accessibilityState={{ selected }}>
                      <Text style={[styles.slotText, selected && styles.slotTextOn]}>{day.label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <View style={styles.slotGrid}>
                {activeCustomDay?.slots.map((slot) => {
                  const selected = slot.iso === customTime;
                  return (
                    <Pressable key={slot.iso} style={[styles.slotChip, selected && styles.slotChipOn]} onPress={() => setRequestedAt(slot.iso)} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={`${activeCustomDay.label} at ${slot.label}`}>
                      <Text style={[styles.slotText, selected && styles.slotTextOn]}>{slot.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {customTime ? <Text style={styles.customTitle}>{customSlotLabel(customTime, deliveryClock)}{quote ? ` · ${formatTZS(quote.delivery_fee)}` : ''}</Text> : null}
            </View>
          )}
          {deliveryWindow === 'emergency' && (
            <View style={styles.emergencyBox}>
              <Text style={styles.emergencyTitle}>Emergency delivery, 24 hours</Text>
              <Text style={styles.helper}>A dedicated rider leaves as soon as your order is packed, at any hour, and handles it with extra care. It is our dearest delivery: the charge depends on distance and how much you order{quote ? `: ${formatTZS(quote.delivery_fee)} for this basket.` : '.'}</Text>
              <Text style={styles.emergencyLabel}>Time (optional)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.slotRow}>
                {emergencyDays.map((day) => {
                  const selected = day.key === activeEmergencyDay?.key;
                  return (
                    <Pressable key={day.key} style={[styles.slotChip, selected && styles.emergencyChipOn]} onPress={() => { setEmergencyDay(day.key); setEmergencyAt(''); }} accessibilityRole="radio" accessibilityState={{ selected }}>
                      <Text style={[styles.slotText, selected && styles.slotTextOn]}>{day.label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.slotRow}>
                <Pressable style={[styles.slotChip, !emergencyTime && styles.emergencyChipOn]} onPress={() => setEmergencyAt('')} accessibilityRole="radio" accessibilityState={{ selected: !emergencyTime }}>
                  <Text style={[styles.slotText, !emergencyTime && styles.slotTextOn]}>As soon as possible</Text>
                </Pressable>
                {activeEmergencyDay?.slots.map((slot) => {
                  const selected = slot.iso === emergencyTime;
                  return (
                    <Pressable key={slot.iso} style={[styles.slotChip, selected && styles.emergencyChipOn]} onPress={() => setEmergencyAt(slot.iso)} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={`${activeEmergencyDay.label} at ${slot.label}`}>
                      <Text style={[styles.slotText, selected && styles.slotTextOn]}>{slot.label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <Text style={styles.emergencyPicked}>{emergencyTime ? customSlotLabel(emergencyTime, deliveryClock) : 'As soon as it is packed'}</Text>
              <Text style={styles.emergencyLabel}>Note for the rider (optional)</Text>
              <View style={styles.memoRow}>
                {DELIVERY_MEMOS.map((memo) => {
                  const on = memos.includes(memo);
                  return (
                    <Pressable key={memo} style={[styles.slotChip, on && styles.emergencyChipOn]} onPress={() => setMemos((current) => on ? current.filter((item) => item !== memo) : [...current, memo])} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                      <Text style={[styles.slotText, on && styles.slotTextOn]}>{memo}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <TextInput value={memoText} onChangeText={(text) => setMemoText(text.slice(0, DELIVERY_NOTE_MAX))} maxLength={DELIVERY_NOTE_MAX} multiline placeholder="Anything else, such as the gate colour or a landmark" placeholderTextColor={colors.muted} style={styles.memoInput} accessibilityLabel="Your own note for the rider" />
            </View>
          )}
          {availableDeliveryOptions.length === 0 && (
            <Text style={styles.warning}>{dailyDelivery ? 'Daily delivery windows are temporarily unavailable.' : 'Bulk delivery timeframes are unavailable until an owner configures their prices.'}</Text>
          )}
          {quoteError.length > 0 && <Text style={styles.warning}>{quoteError}</Text>}
          {quoteLoading && <Text style={styles.helper}>Refreshing stock, farm distance and delivery price…</Text>}
          {paidDelivery && (
            <Pressable
              style={styles.acceptDelivery}
              disabled={!!pendingVerification}
              onPress={() => setAcceptedDeliveryFee((accepted) => !accepted)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: acceptedDeliveryFee }}
            >
              <Icon name={acceptedDeliveryFee ? 'checkbox' : 'square-outline'} size={22} color={acceptedDeliveryFee ? tierTheme.icon : colors.muted} />
              <Text style={styles.choiceHint}>I accept the delivery and selected-timeframe charges.</Text>
            </Pressable>
          )}

          <ShopperPinRow state={shopper.state} onRetry={() => void shopper.read()} accent={tierTheme.button} />
          <PromoField
            applied={promoCode}
            quote={quote}
            loading={quoteLoading}
            onApply={setPromoCode}
            onRemove={() => setPromoCode('')}
            accent={tierTheme.button}
            disabled={!!pendingVerification || !!payment}
          />

          <Text style={styles.heading}>Your order</Text>
          {leftOut.map((line) => (
            <View key={line.product.id} style={styles.leftOut}>
              <Text style={styles.orderName}>{line.qty} × {labeledName(line.product)}</Text>
              <Text style={styles.leftOutText}>Not in this order: each item starts from {formatTZS(MIN_LINE_TOTAL_TZS)}. Add more in your basket to include it.</Text>
            </View>
          ))}
          {lines.map((line) => {
            const quotedItem = quote?.items.find((item) => item.requested_product_id === line.product.id);
            const unitPrice = payment?.items.find((item) => item.product_id === quotedItem?.product_id)?.unit_price
              ?? quotedItem?.unit_price
              ?? linePrice(line);
            return (
              <View key={line.product.id} style={styles.orderLine}>
                <Text style={styles.orderName}>{line.qty} × {labeledName(line.product)}{line.pkg ? ` · ${PACKAGES[line.pkg].label} packaging` : ''}</Text>
                <Text style={[styles.orderPrice, { color: tierTheme.accent }]}>{unitPrice === null ? 'Confirmed at checkout' : formatTZS(unitPrice * line.qty)}</Text>
              </View>
            );
          })}
          <View style={[styles.totalCard, glassElevated]}>
            <SummaryRow label="Items" value={payment ? formatTZS(payment.subtotal) : quote ? formatTZS(quote.subtotal) : 'Awaiting quote'} />
            <SummaryRow
              label={`Distance-based delivery · ${km === undefined ? 'pending' : `${km.toFixed(1)} km`}`}
              value={quote ? quote.distance_fee === 0 ? 'FREE' : formatTZS(quote.distance_fee) : 'Unavailable'}
            />
            <SummaryRow label={deliveryWindow === 'emergency' ? 'Emergency delivery' : deliveryWindow === 'custom' ? 'Custom time delivery' : `${deliveryWindow} delivery surcharge`} value={speedFee === undefined ? 'Unavailable' : speedFee === 0 ? 'FREE' : formatTZS(speedFee)} />
            {payment && <SummaryRow label="Confirmed delivery fee" value={payment.delivery_fee === 0 ? 'FREE' : formatTZS(payment.delivery_fee)} />}
            {((payment?.discount ?? quote?.discount ?? 0) > 0) && <SummaryRow label={`Promo ${promoCode}`} value={`-${formatTZS(payment?.discount ?? quote?.discount ?? 0)}`} />}
            <View style={styles.divider} />
            <SummaryRow
              label={payment ? 'Total due' : 'Estimated total'}
              value={payment ? formatTZS(payment.subtotal + payment.delivery_fee - (payment.discount ?? 0)) : quote ? formatTZS(estimate) : quoteLoading ? 'Calculating…' : 'Unavailable'}
              bold
            />
            {(payment || quote) && <SummaryRow label={`Amount to pay (${payment?.currency || quote!.payment_currency})`} value={new Intl.NumberFormat(undefined, { style: 'currency', currency: payment?.currency || quote!.payment_currency }).format(payment?.payment_amount ?? quote!.payment_amount)} bold />}
          </View>

          <Text style={styles.heading}>Payment method</Text>
          {checkoutPayment === 'cash_on_delivery' && <Text style={styles.helper}>Payment on delivery</Text>}
          {checkoutPayment === 'online' && checkoutOptions && !checkoutOptions.payment_currencies.includes(currency) && <Text style={styles.warning}>Online payments support {checkoutOptions.payment_currencies.join(', ')}. Choose a supported currency above or pay on delivery.</Text>}
          <View style={styles.choiceRow}>
            <Pressable
              style={[styles.choiceCard, glassSoft, checkoutPayment === 'online' && [styles.choiceSelected, { borderColor: tierTheme.button, backgroundColor: tierTheme.soft }]]}
              disabled={!!pendingVerification}
              onPress={() => {
                setCheckoutPayment('online');
                setPayment(null);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: checkoutPayment === 'online' }}
            >
              <Icon name="card-outline" size={21} color={checkoutPayment === 'online' ? tierTheme.icon : colors.muted} />
              <Text style={styles.choiceTitle}>Pay online</Text>
              <Text style={styles.choiceHint}>Mobile money, cards and wallets</Text>
            </Pressable>
            <Pressable
              style={[styles.choiceCard, glassSoft, checkoutPayment === 'cash_on_delivery' && [styles.choiceSelected, { borderColor: tierTheme.button, backgroundColor: tierTheme.soft }]]}
              disabled={!!pendingVerification}
              onPress={() => {
                setCheckoutPayment('cash_on_delivery');
                setPayment(null);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: checkoutPayment === 'cash_on_delivery' }}
            >
              <Icon name="cash-outline" size={21} color={checkoutPayment === 'cash_on_delivery' ? tierTheme.icon : colors.muted} />
              <Text style={styles.choiceTitle}>Payment on delivery</Text>
              <Text style={styles.choiceHint}>Pay when it arrives</Text>
            </Pressable>
          </View>

          {checkoutPayment === 'online' && (
            <>
              {checkoutOptions?.payment_providers && (
                <View style={[styles.gatewayPanel, glassSoft]}>
                  <View style={styles.gatewayHeading}>
                    <View style={[styles.gatewayIcon, { backgroundColor: tierTheme.soft }]}>
                      <Icon name="shield-checkmark-outline" size={19} color={tierTheme.icon} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.choiceTitle}>Choose a payment method</Text>
                      <Text style={styles.choiceHint}>Available options depend on your currency and location.</Text>
                    </View>
                  </View>
                  {availablePaymentChannels.length > 1 && (
                    <View style={styles.paymentChannels}>
                      {availablePaymentChannels.map((channel) => {
                        const selected = selectedChannel?.id === channel.id;
                        return (
                          <Pressable
                            key={channel.id}
                            style={[
                              styles.paymentChannel,
                              selected && [styles.paymentChannelSelected, { backgroundColor: tierTheme.soft }],
                            ]}
                            onPress={() => {
                              setPaymentChannel(channel.id);
                              setPreferredPaymentProvider('');
                              setPayment(null);
                            }}
                            disabled={!!pendingVerification}
                            accessibilityRole="radio"
                            accessibilityState={{ selected }}
                          >
                            {channel.id === 'mobile_money'
                              ? <Icon name="phone-portrait-outline" size={17} color={selected ? tierTheme.icon : colors.muted} />
                              : channel.id === 'cards'
                                ? <Icon name="card-outline" size={17} color={selected ? tierTheme.icon : colors.muted} />
                                : <Icon name="ellipsis-horizontal-circle-outline" size={17} color={selected ? tierTheme.icon : colors.muted} />}
                            <Text style={[styles.paymentChannelText, selected && { color: tierTheme.accent }]}>{channel.label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                  {currencyPaymentProviders.length === 0 && (
                    <Text style={styles.warning}>No online provider supports {currency} right now. Choose another currency or pay on delivery.</Text>
                  )}
                  {channelPaymentProviders.map((provider) => {
                    const selected = selectedPaymentProvider?.id === provider.id;
                    return (
                      <Pressable
                        key={provider.id}
                        disabled={!!pendingVerification}
                        style={[
                          styles.gatewayOption,
                          glassSoft,
                          selected && [styles.gatewayOptionSelected, { borderColor: tierTheme.button, backgroundColor: tierTheme.soft }],
                        ]}
                        onPress={() => {
                          setPreferredPaymentProvider(provider.id);
                          setPayment(null);
                        }}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                      >
                        {selectedChannel?.id === 'mobile_money'
                          ? <Icon name="phone-portrait-outline" size={21} color={selected ? tierTheme.icon : colors.muted} />
                          : selectedChannel?.id === 'other'
                            ? <Icon name="wallet-outline" size={21} color={selected ? tierTheme.icon : colors.muted} />
                            : <Icon name="card-outline" size={21} color={selected ? tierTheme.icon : colors.muted} />}
                        <View style={{ flex: 1 }}>
                          <Text style={styles.choiceTitle}>{provider.label}</Text>
                          <Text style={styles.choiceHint}>
                            {cardsWithMobile && selectedChannel?.id === 'mobile_money'
                              ? 'M-Pesa, Airtel Money, Mixx by Yas, Halopesa, Visa or Mastercard'
                              : provider.methods.join(' · ')}
                          </Text>
                        </View>
                        <Icon
                          name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                          size={21}
                          color={selected ? tierTheme.icon : colors.muted}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              )}
              {providerNeedsPhone && savedPaymentMethods.length > 0 && (
                <View style={[styles.savedMethods, glassSoft]}>
                  <Text style={styles.label}>Saved mobile money numbers</Text>
                  {savedPaymentMethods.map((method) => (
                    <Pressable
                      key={method.id}
                      disabled={!!pendingVerification}
                      style={[styles.savedMethod, paymentPhone === method.phone_e164 && [styles.savedMethodSelected, { borderColor: tierTheme.button, backgroundColor: tierTheme.soft }]]}
                      onPress={() => setPaymentPhone(method.phone_e164)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: paymentPhone === method.phone_e164 }}
                    >
                      <Icon name="phone-portrait-outline" size={20} color={tierTheme.icon} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.choiceTitle}>{method.label}</Text>
                        <Text style={styles.choiceHint}>{method.phone_e164}</Text>
                      </View>
                      {paymentPhone === method.phone_e164 && <Icon name="checkmark-circle" size={21} color={tierTheme.icon} />}
                    </Pressable>
                  ))}
                </View>
              )}
              {providerNeedsPhone && (
                <>
                  <Text style={styles.label}>Mobile money number</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <CountryCodePicker value={paymentPhoneDial} onChange={setPaymentPhoneDial} accent={tierTheme.accent} />
                    <View style={{ flex: 1 }}>
                      <Field
                        label=""
                        value={paymentPhone}
                        onChangeText={setPaymentPhone}
                        keyboardType="phone-pad"
                        placeholder={phone || 'Phone number'}
                        editable={!pendingVerification}
                      />
                    </View>
                  </View>
                  <Text style={styles.helper}>We send the payment prompt to this number.</Text>
                </>
              )}
              {!providerNeedsPhone && (
                <Text style={styles.helper}>Enter your card on the next page.</Text>
              )}
            </>
          )}

          {pendingVerification ? (
            <>
              <Pressable style={[styles.primaryButton, { backgroundColor: tierTheme.button }]} onPress={retryVerification} disabled={busy}>
                {busy ? <ActivityIndicator color={tierTheme.buttonText} /> : <Text style={[styles.primaryText, { color: tierTheme.buttonText }]}>Check payment status</Text>}
              </Pressable>
              {payment && (
                <Pressable style={[styles.secondaryButton, { backgroundColor: tierTheme.soft }]} onPress={resumePayment} disabled={busy}>
                  <Text style={[styles.change, { color: tierTheme.accent }]}>Return to secure payment</Text>
                </Pressable>
              )}
            </>
          ) : (
            <Pressable
              style={[styles.primaryButton, { backgroundColor: tierTheme.button }, (busy || quoteLoading || !quote || !online) && styles.disabled]}
              onPress={startCheckout}
              disabled={busy || quoteLoading || !quote || !online}
            >
              {!online
                ? <Text style={[styles.primaryText, { color: tierTheme.buttonText }]}>Waiting for signal</Text>
                : busy
                ? <ActivityIndicator color={tierTheme.buttonText} />
                : <Text style={[styles.primaryText, { color: tierTheme.buttonText }]}>
                  {checkoutPayment === 'cash_on_delivery'
                    ? 'Place order'
                    : payment ? 'Continue to payment' : 'Review secure payment'}
                </Text>}
            </Pressable>
          )}
          <Text style={styles.disclaimer}>
            {checkoutPayment === 'cash_on_delivery'
              ? 'Your order, stock and total are confirmed before it is placed. Pay when your delivery arrives.'
              : payment
                ? 'Check your total, then continue to pay.'
                : 'Your final total is checked against live prices and delivery distance before payment.'}
          </Text>
        </MotiView>
      </ScrollView>
      <Modal visible={paymentVisible} animationType="slide" onRequestClose={() => void finishEmbeddedPayment()}>
        <SafeAreaView style={styles.paymentModal} edges={['top', 'bottom']}>
          <View style={styles.paymentHeader}>
            <Pressable onPress={() => void finishEmbeddedPayment()} accessibilityRole="button" accessibilityLabel="Close secure payment">
              <Icon name="close" size={26} color={colors.ink} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={styles.paymentTitle}>Secure payment</Text>
              <Text style={styles.helper} numberOfLines={1}>{paymentOrigin || 'Connecting securely…'}</Text>
            </View>
            <Pressable onPress={() => void openBrowserFallback()} accessibilityRole="button" accessibilityLabel="Open payment in secure browser">
              <Icon name="open-outline" size={23} color={tierTheme.icon} />
            </Pressable>
          </View>
          {payment && (
            <PaymentFrame
              paymentUrl={payment.payment_url}
              apiUrl={API_URL}
              onCallback={() => void finishEmbeddedPayment()}
              onOriginChange={setPaymentOrigin}
              onBrowserFallback={() => void openBrowserFallback()}
              buttonColor={tierTheme.button}
              buttonTextColor={tierTheme.buttonText}
            />
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function Field({ label, ...props }: { label: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput {...props} style={styles.input} placeholderTextColor={colors.muted} />
    </View>
  );
}

function SummaryRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={[styles.summaryLabel, bold && styles.summaryBold]}>{label}</Text>
      <Text style={[styles.summaryValue, bold && styles.summaryBold]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  paymentModal: { flex: 1, backgroundColor: colors.white },
  paymentHeader: { minHeight: 62, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  paymentTitle: { color: colors.ink, fontSize: 16, fontWeight: '900' },
  content: { padding: 20, paddingBottom: 40 },
  heading: { marginTop: 8, marginBottom: 5, color: colors.ink, fontSize: 22, fontWeight: '900' },
  subheading: { marginBottom: 16, color: colors.muted, fontSize: 14, lineHeight: 20 },
  field: { marginBottom: 13 },
  label: { marginBottom: 6, color: colors.ink, fontSize: 13, fontWeight: '800' },
  input: { minHeight: 51, paddingHorizontal: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.92)', borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.82)', color: colors.ink, fontSize: 15, shadowColor: '#1B4D22', shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  deliveryCard: { marginVertical: 10, padding: 15, borderRadius: radius.md, backgroundColor: colors.white, ...shadow },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 13 },
  choiceCard: { flexGrow: 1, flexBasis: '42%', minWidth: 130, minHeight: 102, padding: 13, borderWidth: 1, borderColor: 'rgba(255,255,255,0.92)', borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.78)', alignItems: 'flex-start', justifyContent: 'center', gap: 5, shadowColor: '#1B4D22', shadowOpacity: 0.07, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
  gatewayPanel: { marginBottom: 12, padding: 14, borderRadius: radius.lg, gap: 9 },
  gatewayHeading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 4 },
  gatewayIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  paymentChannels: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 5, borderWidth: 1, borderColor: 'rgba(255,255,255,0.82)', borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.45)' },
  paymentChannel: { flexGrow: 1, flexBasis: '30%', minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 7, borderRadius: 11 },
  paymentChannelSelected: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.94)', shadowColor: '#1B4D22', shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  paymentChannelText: { color: colors.muted, fontSize: 10, fontWeight: '800' },
  gatewayOption: { minHeight: 68, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.88)', borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', gap: 11 },
  gatewayOptionSelected: { borderWidth: 1.5 },
  choiceSelected: { borderColor: colors.green, backgroundColor: '#EFF7EC' },
  choiceTitle: { color: colors.ink, fontSize: 13, fontWeight: '900' },
  choiceHint: { color: colors.muted, fontSize: 11, lineHeight: 15 },
  warning: { color: '#A15C00', fontWeight: '700', marginBottom: 12 },
  choiceKind: { fontSize: 11, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.4 },
  customBox: { borderWidth: 2, borderColor: '#1565C0', backgroundColor: '#E3F2FD', borderRadius: 12, padding: 12, marginBottom: 12, gap: 8 },
  customTitle: { color: '#0D47A1', fontSize: 14, fontWeight: '900' },
  slotRow: { gap: 8 },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slotChip: { minHeight: 40, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: '#C8E6C9', backgroundColor: '#FFFFFF' },
  slotChipOn: { backgroundColor: '#1565C0', borderColor: '#1565C0' },
  slotText: { color: colors.ink, fontSize: 13, fontWeight: '800' },
  slotTextOn: { color: '#FFFFFF' },
  emergencyBox: { gap: 8, backgroundColor: '#FBE9E7', borderColor: '#D84315', borderWidth: 2, borderRadius: 12, padding: 12, marginBottom: 12 },
  emergencyTitle: { color: '#BF360C', fontSize: 15, fontWeight: '900' },
  emergencyLabel: { color: colors.ink, fontSize: 13, fontWeight: '800', marginTop: 4 },
  emergencyPicked: { color: '#BF360C', fontSize: 13, fontWeight: '800' },
  emergencyChipOn: { backgroundColor: '#D84315', borderColor: '#D84315' },
  memoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  memoInput: { minHeight: 64, borderWidth: 1, borderColor: '#E0E0E0', borderRadius: 12, backgroundColor: '#FFFFFF', paddingHorizontal: 12, paddingVertical: 8, color: colors.ink, fontSize: 14, textAlignVertical: 'top' },
  emergencyNote: { color: colors.ink, backgroundColor: '#FBE9E7', borderColor: '#D84315', borderWidth: 2, borderRadius: 12, padding: 12, marginBottom: 12, fontWeight: '600' },
  leftOut: { backgroundColor: '#FFF8E1', borderColor: '#FFD54F', borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 8 },
  leftOutText: { color: colors.ink, fontSize: 13, fontWeight: '600', marginTop: 2 },
  acceptDelivery: { ...glassSoft, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 12, marginBottom: 10, borderRadius: radius.lg },
  savedMethods: { marginBottom: 10, padding: 13, borderRadius: radius.md, backgroundColor: colors.white },
  savedMethod: { minHeight: 54, marginTop: 8, paddingHorizontal: 11, borderWidth: 1, borderColor: colors.line, borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', gap: 10 },
  savedMethodSelected: { borderColor: colors.green, backgroundColor: '#EFF7EC' },
  deliveryTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  pin: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#EFF7EC', alignItems: 'center', justifyContent: 'center' },
  address: { color: colors.ink, fontSize: 15, fontWeight: '800' },
  helper: { color: colors.muted, fontSize: 12, marginTop: 4 },
  change: { color: colors.green, fontSize: 14, fontWeight: '900', padding: 8 },
  savedAddresses: { gap: 8, paddingTop: 13 },
  addressChip: { borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.cream, paddingHorizontal: 13, paddingVertical: 8 },
  addressChipSelected: { backgroundColor: '#E8F5E9', borderColor: colors.green },
  addressChipText: { color: colors.muted, fontSize: 12, fontWeight: '800' },
  addressChipTextSelected: { color: colors.green },
  orderLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  orderName: { flex: 1, color: colors.ink, fontSize: 14, fontWeight: '700' },
  orderPrice: { flexShrink: 1, maxWidth: '48%', color: colors.ink, fontSize: 14, fontWeight: '800', textAlign: 'right' },
  totalCard: { marginTop: 14, padding: 16, borderRadius: radius.md, backgroundColor: colors.white },
  summaryRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, paddingVertical: 5 },
  summaryLabel: { flex: 1, color: colors.muted, fontSize: 14 },
  summaryValue: { flexShrink: 1, color: colors.ink, fontSize: 14, fontWeight: '800', textAlign: 'right' },
  summaryBold: { color: colors.ink, fontSize: 17, fontWeight: '900' },
  divider: { height: 1, marginVertical: 7, backgroundColor: colors.line },
  primaryButton: { minHeight: 56, marginTop: 18, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  secondaryButton: { minHeight: 48, marginTop: 10, paddingHorizontal: 12, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  primaryText: { flexShrink: 1, color: colors.white, fontSize: 16, lineHeight: 21, fontWeight: '900', textAlign: 'center' },
  disabled: { opacity: 0.65 },
  disclaimer: { marginTop: 9, textAlign: 'center', color: colors.muted, fontSize: 12, lineHeight: 17 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 25 },
});
