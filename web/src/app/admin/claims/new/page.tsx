'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Banknote, CheckCircle2, ExternalLink, MapPin, Minus, Plus, RefreshCw, Search, ShoppingBasket, Smartphone, UserRound } from 'lucide-react';
import { RemoveIcon } from '@/components/ui/RemoveIcon';
import { Guarded, PageHeader, Panel } from '@/components/admin/Guard';
import { Button } from '@/components/ui/Button';
import { SmartImage } from '@/components/ui/SmartImage';
import { getSupabase } from '@/lib/supabase';
import { formatTZS } from '@/lib/format';
import { availableDailyDeliveryWindows } from '@/lib/delivery-time';

/**
 * Assisted ordering: an employee builds a basket for a customer (in person or on the phone),
 * gets the confirmed total, and places the order with cash on delivery or a mobile money / card
 * payment. It uses the same server checks, prices and payment flow as the shop checkout; the order
 * is recorded as assisted by this employee.
 */

type Product = { id: string; name: string; category: string; unit: string; retail_price: number; stock: number; image_url: string | null };
type Line = { product: Product; qty: number };
type DeliveryEta = 'morning' | 'evening' | 'emergency' | 'custom' | '12h' | '24h' | '48h' | '72h' | '7d' | '10d' | '14d';
type DeliveryOption = { value: DeliveryEta; title: string; fee: number | null };
type Quote = {
  mode?: 'retail' | 'wholesale' | 'bulk' | 'mega_bulk';
  items: { product_id: string; qty: number; unit_price: number }[];
  subtotal: number;
  delivery_fee: number;
  amount: number;
  payment_amount: number;
};
type Place = { id: string; label: string; lat: number; lng: number; partial_match: boolean };
type PayMethod = 'cash' | 'pesapal';
type Placed = { orderId: string; amount: number; method: PayMethod };
type Pending = { txRef: string; trackingId: string; paymentUrl: string; amount: number };

const API = () => (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

/** Calls the API as the signed-in employee and keeps the server's plain-language error messages. */
async function api<T>(path: string, body?: unknown): Promise<T> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again to continue.');
  let member: string | null = null;
  try { member = window.localStorage.getItem('saplaya.team.member'); } catch { member = null; }
  const response = await fetch(`${API()}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(member ? { 'x-saplaya-team-member': member } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof result?.error === 'string' ? result.error : response.status === 403 ? 'Your role cannot place orders for customers.' : 'Something went wrong. Please try again.';
    throw Object.assign(new Error(message), { status: response.status, body: result });
  }
  return result as T;
}

function localPhone(dial: string, raw: string) {
  const digits = raw.replace(/[^0-9]/g, '').replace(/^0/, '');
  return digits ? `${dial}${digits}` : '';
}

export default function AssistedOrderPage() {
  return (
    <Guarded perm="claims.claim">
      <AssistedOrder />
    </Guarded>
  );
}

function AssistedOrder() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [customer, setCustomer] = useState({ name: '', phone: '', email: '' });
  const [addressQuery, setAddressQuery] = useState('');
  const [places, setPlaces] = useState<Place[]>([]);
  const [place, setPlace] = useState<Place | null>(null);
  const [note, setNote] = useState('');
  const [windows, setWindows] = useState<DeliveryOption[]>([]);
  const [deliveryWindow, setDeliveryWindow] = useState<DeliveryEta>('morning');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState('');
  const [acceptedFee, setAcceptedFee] = useState(false);
  const [method, setMethod] = useState<PayMethod>('cash');
  const [onlineAvailable, setOnlineAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [placed, setPlaced] = useState<Placed | null>(null);
  const requestKey = useRef<string | null>(null);
  const [quoteVersion, setQuoteVersion] = useState(0);

  // Delivery choices and whether online payment is switched on.
  useEffect(() => {
    void Promise.all([
      fetch(`${API()}/delivery-options`).then((response) => response.json()),
      fetch(`${API()}/checkout/options`).then((response) => response.json()),
    ]).then(([delivery, options]) => {
      if (Array.isArray(delivery)) setWindows(delivery);
      setOnlineAvailable(Boolean(options?.online_payment) && (options?.payment_providers ?? []).some((provider: { id: string }) => provider.id === 'pesapal'));
    }).catch(() => setError('Could not load delivery options. Refresh the page.'));
  }, []);

  // Product search with a short pause while typing.
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setSearching(true);
      const q = query.trim();
      fetch(`${API()}/products?size=24${q ? `&q=${encodeURIComponent(q)}` : ''}`)
        .then((response) => response.json())
        .then((body) => { if (active) setResults(Array.isArray(body?.items) ? body.items : []); })
        .catch(() => { if (active) setResults([]); })
        .finally(() => { if (active) setSearching(false); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);

  const add = (product: Product, step = 1) => setLines((current) => {
    const existing = current.find((line) => line.product.id === product.id);
    if (!existing) return [...current, { product, qty: Math.min(step, product.stock) }];
    return current.map((line) => (line.product.id === product.id ? { ...line, qty: Math.min(product.stock, Number((line.qty + step).toFixed(2))) } : line));
  });
  const setQty = (id: string, qty: number) => setLines((current) => (qty <= 0
    ? current.filter((line) => line.product.id !== id)
    : current.map((line) => (line.product.id === id ? { ...line, qty: Math.min(line.product.stock, qty) } : line))));

  const daily = useMemo(() => availableDailyDeliveryWindows(new Date()), []);
  const items = useMemo(() => lines.map((line) => ({ product_id: line.product.id, qty: line.qty })), [lines]);
  const quoteKey = JSON.stringify({ items, deliveryWindow, lat: place?.lat, lng: place?.lng, quoteVersion });

  // Fresh confirmed total whenever the basket, window or location changes.
  useEffect(() => {
    let active = true;
    setQuote(null);
    setQuoteError('');
    setAcceptedFee(false);
    requestKey.current = null;
    if (!items.length) return;
    const timer = setTimeout(() => {
      api<Quote>('/admin/assist/checkout/quote', {
        mode: deliveryWindow === 'morning' || deliveryWindow === 'evening' ? 'retail' : 'bulk',
        delivery_window: deliveryWindow,
        items,
        ...(place ? { lat: place.lat, lng: place.lng } : {}),
        currency: 'TZS',
      }).then((result) => { if (active) setQuote(result); })
        .catch((cause: Error & { status?: number; body?: { mode?: string } }) => {
          if (!active) return;
          const mode = cause.body?.mode;
          const daily = deliveryWindow === 'morning' || deliveryWindow === 'evening';
          // The server decides the order type from quantities; move to a matching delivery choice.
          if ((mode === 'bulk' || mode === 'mega_bulk') && daily) { setDeliveryWindow('24h'); return; }
          if ((mode === 'retail' || mode === 'wholesale') && !daily) { setDeliveryWindow('morning'); return; }
          setQuoteError(cause.message);
        });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [quoteKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A bulk basket needs a bulk timeframe, a normal basket a morning or evening window.
  const isDaily = deliveryWindow === 'morning' || deliveryWindow === 'evening';
  const windowChoices = windows.filter((option) => option.value !== 'emergency' && option.value !== 'custom' && (isDaily
    ? daily.includes(option.value as 'morning' | 'evening')
    : option.value !== 'morning' && option.value !== 'evening'));

  const searchAddress = async () => {
    setPlaces([]);
    if (addressQuery.trim().length < 3) return setError('Type at least three characters of the address.');
    try {
      const response = await fetch(`${API()}/location/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: addressQuery.trim() }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error ?? 'Address search failed.');
      setPlaces(body.places ?? []);
      if (!(body.places ?? []).length) setError('No match. Add the area and city, for example "Sinza, Dar es Salaam".');
      else setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Address search failed.');
    }
  };

  const reset = () => {
    setLines([]); setCustomer({ name: '', phone: '', email: '' }); setPlace(null); setAddressQuery(''); setNote('');
    setPlaced(null); setPending(null); setError(''); setMethod('cash'); requestKey.current = null;
  };

  const placeOrder = useCallback(async () => {
    setError('');
    if (!lines.length) return setError('Add at least one product.');
    if (!quote) return setError(quoteError || 'Wait for the confirmed total.');
    const phone = localPhone('+255', customer.phone);
    if (customer.name.trim().length < 2) return setError('Enter the customer\'s name.');
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) return setError('Enter the customer\'s phone number, for example 0712 345 678.');
    if (customer.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email.trim())) return setError('Check the email address, or leave it empty.');
    if (!place && addressQuery.trim().length < 3) return setError('Enter the delivery address.');
    if (quote.delivery_fee > 0 && !acceptedFee) return setError('Confirm the delivery charge with the customer and tick the box.');
    if (!place) return setError('Pick the delivery location from the search so the driver has a map pin.');
    const address = [place?.label ?? addressQuery.trim(), note.trim()].filter(Boolean).join(' - ').slice(0, 500);
    const input = {
      client_platform: 'web' as const,
      mode: quote.mode ?? 'retail',
      delivery_window: deliveryWindow,
      delivery_fee_accepted: acceptedFee || quote.delivery_fee === 0,
      quoted_delivery_fee: quote.delivery_fee,
      quoted_subtotal: quote.subtotal,
      items,
      ...(place ? { lat: place.lat, lng: place.lng } : {}),
      customer: { name: customer.name.trim(), email: customer.email.trim(), phone },
      delivery_address: address,
      currency: 'TZS',
      quoted_payment_amount: quote.payment_amount,
    };
    setBusy(true);
    try {
      if (method === 'cash') {
        const order = await api<{ order_id: string; amount: number }>('/admin/assist/orders/cash', {
          ...input,
          request_key: requestKey.current ?? (requestKey.current = crypto.randomUUID()),
        });
        setPlaced({ orderId: order.order_id, amount: order.amount, method: 'cash' });
      } else {
        const session = await api<{ payment_url: string; tx_ref: string; order_tracking_id: string; amount: number }>('/admin/assist/payments/initialize', {
          ...input,
          payment_provider: 'pesapal',
          payment_phone: phone,
        });
        setPending({ txRef: session.tx_ref, trackingId: session.order_tracking_id, paymentUrl: session.payment_url, amount: session.amount });
        window.open(session.payment_url, '_blank', 'noopener');
      }
    } catch (cause) {
      const status = (cause as { status?: number }).status;
      if (status === 409) {
        requestKey.current = null;
        setQuoteVersion((value) => value + 1);
        setError(`${(cause as Error).message} The total has been refreshed; check it with the customer.`);
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not place the order.');
      }
    } finally {
      setBusy(false);
    }
  }, [lines, quote, quoteError, customer, place, addressQuery, note, acceptedFee, deliveryWindow, items, method]);

  // While a mobile money / card payment is open, check for it every few seconds.
  useEffect(() => {
    if (!pending) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const result = await api<{ order_id?: string }>('/payments/confirm', { tx_ref: pending.txRef, order_tracking_id: pending.trackingId });
        if (!active) return;
        if (result.order_id) {
          setPlaced({ orderId: result.order_id, amount: pending.amount, method: 'pesapal' });
          setPending(null);
          return;
        }
      } catch (cause) {
        if (!active) return;
        const status = (cause as { status?: number }).status;
        if (status === 402) {
          setError('The payment was not completed. The customer was not charged. You can try again or switch to cash on delivery.');
          setPending(null);
          return;
        }
        if (status === 409) {
          setError((cause as Error).message);
          setPending(null);
          return;
        }
      }
      timer = setTimeout(() => { void check(); }, 5000);
    };
    timer = setTimeout(() => { void check(); }, 6000);
    return () => { active = false; clearTimeout(timer); };
  }, [pending]);

  if (placed) {
    return (
      <div className="mx-auto max-w-xl">
        <Panel>
          <div className="text-center">
            <CheckCircle2 size={48} className="mx-auto text-leaf" aria-hidden />
            <h1 className="mt-3 font-display text-2xl font-extrabold">Order placed for {customer.name.trim() || 'the customer'}</h1>
            <p className="mt-2 text-ink-soft">Reference <strong className="text-ink">{placed.orderId.slice(0, 8).toUpperCase()}</strong> · {formatTZS(placed.amount)} · {placed.method === 'cash' ? 'Cash on delivery' : 'Paid online'}</p>
            <p className="mt-1 text-sm text-ink-mute">Read the reference to the customer. The order now appears under Available claims for packing.</p>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <Button onClick={reset} icon={<Plus size={18} />}>New order</Button>
              <Link href="/admin/claims" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-5 font-bold">Back to claims</Link>
            </div>
          </div>
        </Panel>
      </div>
    );
  }

  const total = quote?.amount ?? 0;

  return (
    <>
      <Link href="/admin/claims" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm font-bold text-leaf-deep"><ArrowLeft size={16} aria-hidden /> Claims</Link>
      <PageHeader title="New order for a customer" subtitle="Build the basket with the customer, confirm the total, then place it with cash on delivery or a mobile money payment." />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
        <Panel title="1. Choose products" subtitle="Search by product name.">
          <label className="relative block">
            <span className="sr-only">Search products</span>
            <Search size={18} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search products" className="min-h-12 w-full rounded-xl border border-line bg-white pl-10 pr-3" />
          </label>
          <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3" aria-busy={searching}>
            {results.map((product) => {
              const inBasket = lines.find((line) => line.product.id === product.id)?.qty ?? 0;
              return (
                <li key={product.id} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-2.5">
                  <SmartImage src={product.image_url ?? undefined} alt="" className="h-14 w-14 shrink-0 overflow-hidden rounded-xl" imgClassName="!object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{product.name}</p>
                    <p className="text-sm text-ink-soft">{formatTZS(product.retail_price)} / {product.unit}</p>
                    <p className="text-xs text-ink-mute">{product.stock} in stock</p>
                  </div>
                  <button type="button" onClick={() => add(product)} aria-label={`Add ${product.name}`} className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-leaf text-white hover:bg-leaf-deep">
                    <Plus size={20} aria-hidden />
                    {inBasket > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-sun px-1 text-[11px] font-extrabold text-ink">{inBasket}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {!searching && !results.length && <p className="mt-4 text-ink-soft">No products found. Try another word.</p>}
        </Panel>

        <div className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <Panel title="2. Basket" action={<span className="inline-flex items-center gap-1 text-sm font-bold text-ink-soft"><ShoppingBasket size={16} aria-hidden /> {lines.length} item{lines.length === 1 ? '' : 's'}</span>}>
            {!lines.length ? <p className="text-ink-soft">Add products from the list.</p> : (
              <ul className="space-y-2">
                {lines.map(({ product, qty }) => (
                  <li key={product.id} className="flex items-center gap-2 rounded-xl bg-white p-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{product.name}</p>
                      <p className="text-xs text-ink-mute">{formatTZS(product.retail_price)} / {product.unit}</p>
                    </div>
                    <div className="flex items-center rounded-full border border-line">
                      <button type="button" onClick={() => setQty(product.id, Number((qty - 1).toFixed(2)))} aria-label={`Less ${product.name}`} className="grid h-9 w-9 place-items-center"><Minus size={16} aria-hidden /></button>
                      <input value={qty} inputMode="decimal" onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) setQty(product.id, value); }} aria-label={`Quantity of ${product.name}`} className="w-12 bg-transparent text-center text-sm font-bold" />
                      <button type="button" onClick={() => add(product)} aria-label={`More ${product.name}`} className="grid h-9 w-9 place-items-center"><Plus size={16} aria-hidden /></button>
                    </div>
                    <button type="button" onClick={() => setQty(product.id, 0)} aria-label={`Remove ${product.name}`} className="grid h-9 w-9 place-items-center rounded-full text-red-700 hover:bg-red-50"><RemoveIcon size={16} aria-hidden /></button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="3. Customer and delivery">
            <div className="space-y-3">
              <label className="block text-sm font-bold"><span className="inline-flex items-center gap-1"><UserRound size={15} aria-hidden /> Customer name</span>
                <input value={customer.name} onChange={(event) => setCustomer((value) => ({ ...value, name: event.target.value }))} autoComplete="off" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 font-normal" />
              </label>
              <label className="block text-sm font-bold">Phone number
                <div className="mt-1 flex">
                  <span className="inline-flex items-center rounded-l-xl border border-r-0 border-line bg-milk px-3 text-sm">+255</span>
                  <input value={customer.phone} onChange={(event) => setCustomer((value) => ({ ...value, phone: event.target.value }))} inputMode="tel" placeholder="712 345 678" className="min-h-11 w-full rounded-r-xl border border-line bg-white px-3 font-normal" />
                </div>
              </label>
              <label className="block text-sm font-bold">Email <span className="font-normal text-ink-mute">(optional)</span>
                <input value={customer.email} onChange={(event) => setCustomer((value) => ({ ...value, email: event.target.value }))} type="email" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 font-normal" />
              </label>
              <div>
                <label className="block text-sm font-bold" htmlFor="assist-address"><span className="inline-flex items-center gap-1"><MapPin size={15} aria-hidden /> Delivery address</span></label>
                <div className="mt-1 flex gap-2">
                  <input id="assist-address" value={addressQuery} onChange={(event) => { setAddressQuery(event.target.value); setPlace(null); }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void searchAddress(); } }} placeholder="Area, street, city" className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-white px-3" />
                  <Button type="button" variant="soft" onClick={() => void searchAddress()}>Find</Button>
                </div>
                {places.length > 0 && (
                  <ul className="mt-2 divide-y divide-line rounded-xl border border-line bg-white">
                    {places.slice(0, 5).map((option) => (
                      <li key={option.id}><button type="button" onClick={() => { setPlace(option); setAddressQuery(option.label); setPlaces([]); }} className="w-full px-3 py-2 text-left text-sm hover:bg-leaf-soft">{option.label}</button></li>
                    ))}
                  </ul>
                )}
                <p className="mt-1 text-xs text-ink-mute">{place ? 'Location found: delivery charge uses the distance from the farm.' : 'Pick a result so the delivery charge is exact. Without one, the address text is used for the driver.'}</p>
              </div>
              <label className="block text-sm font-bold">Directions for the driver <span className="font-normal text-ink-mute">(optional)</span>
                <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={150} placeholder="Landmark, gate colour" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 font-normal" />
              </label>
              <label className="block text-sm font-bold">Delivery time
                <select value={deliveryWindow} onChange={(event) => setDeliveryWindow(event.target.value as DeliveryEta)} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 font-normal">
                  {(windowChoices.length ? windowChoices : [{ value: 'morning', title: 'Morning', fee: 0 } as DeliveryOption]).map((option) => (
                    <option key={option.value} value={option.value}>{option.title}{option.fee ? ` (+${formatTZS(option.fee)})` : ''}</option>
                  ))}
                </select>
                {!isDaily && <span className="mt-1 block text-xs font-normal text-ink-mute">This is a bulk order: choose a bulk delivery timeframe.</span>}
              </label>
            </div>
          </Panel>

          <Panel title="4. Total and payment">
            {quoteError && <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{quoteError}</p>}
            {!lines.length ? <p className="text-ink-soft">The total appears once the basket has products.</p> : !quote ? (
              !quoteError && <p className="inline-flex items-center gap-2 text-ink-soft"><RefreshCw size={16} className="animate-spin" aria-hidden /> Getting the confirmed total</p>
            ) : (
              <>
                <dl className="space-y-1 text-sm">
                  <div className="flex justify-between"><dt>Products</dt><dd className="font-bold">{formatTZS(quote.subtotal)}</dd></div>
                  <div className="flex justify-between"><dt>Delivery</dt><dd className="font-bold">{quote.delivery_fee ? formatTZS(quote.delivery_fee) : 'Free'}</dd></div>
                  <div className="flex justify-between border-t border-line pt-2 text-base"><dt className="font-extrabold">Total</dt><dd className="font-extrabold">{formatTZS(total)}</dd></div>
                </dl>
                {quote.delivery_fee > 0 && (
                  <label className="mt-3 flex items-start gap-2 text-sm">
                    <input type="checkbox" checked={acceptedFee} onChange={(event) => setAcceptedFee(event.target.checked)} className="mt-1 h-4 w-4" />
                    The customer agreed to the delivery charge of {formatTZS(quote.delivery_fee)}.
                  </label>
                )}
                <fieldset className="mt-4 grid gap-2">
                  <legend className="mb-1 text-sm font-bold">How will the customer pay?</legend>
                  <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${method === 'cash' ? 'border-leaf bg-leaf-soft' : 'border-line bg-white'}`}>
                    <input type="radio" name="pay" checked={method === 'cash'} onChange={() => setMethod('cash')} className="mt-1" />
                    <span><span className="flex items-center gap-1.5 font-bold"><Banknote size={16} aria-hidden /> Cash on delivery</span><span className="text-xs text-ink-mute">The customer pays the driver.</span></span>
                  </label>
                  <label className={`flex items-start gap-3 rounded-xl border p-3 ${onlineAvailable ? 'cursor-pointer' : 'opacity-50'} ${method === 'pesapal' ? 'border-leaf bg-leaf-soft' : 'border-line bg-white'}`}>
                    <input type="radio" name="pay" disabled={!onlineAvailable} checked={method === 'pesapal'} onChange={() => setMethod('pesapal')} className="mt-1" />
                    <span><span className="flex items-center gap-1.5 font-bold"><Smartphone size={16} aria-hidden /> Mobile money or card</span><span className="text-xs text-ink-mute">Opens the secure Pesapal page. Choose mobile money and the customer&apos;s number; they approve the prompt on their phone with their own PIN.</span></span>
                  </label>
                </fieldset>
              </>
            )}
            {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{error}</p>}
            {pending ? (
              <div className="mt-4 rounded-xl border-2 border-sun bg-sun-soft p-3 text-sm">
                <p className="font-extrabold">Waiting for the customer to approve the payment</p>
                <p className="mt-1 text-ink-soft">On the Pesapal page, choose mobile money and enter the customer&apos;s number. The customer enters their PIN on their own phone. The order is placed automatically once the payment is confirmed.</p>
                <a href={pending.paymentUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-1.5 font-bold text-leaf-deep underline"><ExternalLink size={16} aria-hidden /> Open the payment page again</a>
              </div>
            ) : (
              <Button className="mt-4 w-full" disabled={busy || !quote || !lines.length} onClick={() => void placeOrder()}>
                {busy ? 'Working…' : method === 'cash' ? `Place order${quote ? ` · ${formatTZS(total)}` : ''}` : `Take payment${quote ? ` · ${formatTZS(total)}` : ''}`}
              </Button>
            )}
            <p className="mt-2 text-xs text-ink-mute">Never ask for or type the customer&apos;s mobile money PIN.</p>
          </Panel>
        </div>
      </div>
    </>
  );
}
