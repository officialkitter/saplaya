import { withSavedCopy } from './offline';
import { API_URL, supabase } from './supabase';
import { getCustomerApiToken } from './customer-auth';
import { Cabinet, Mode, PackageId, Product, Promo } from '../types';
import { confirmedOrder } from './payment-confirmation';
import { safeHttpErrorMessage, UserFacingError } from './user-facing-error';
import { fetchPublicJson } from './public-request';

const PAGE = 20;

export type ProductFilters = {
  query?: string;
  category?: string;
  minPrice?: string;
  maxPrice?: string;
  fresh?: boolean;
  sort?: 'default' | 'price_asc' | 'price_desc' | 'nearby';
  /** Farm to door or Market to door; both when unset. */
  channel?: 'farm' | 'market';
};

export async function fetchProducts(page: number, location?: { lat: number; lng: number }, filters: ProductFilters = {}): Promise<{ items: Product[]; hasMore: boolean; categories?: string[]; families?: Cabinet[] }> {
  const query = new URLSearchParams({ page: String(page), size: String(PAGE) });
  if (filters.query?.trim()) query.set('q', filters.query.trim());
  if (filters.category) query.set('category', filters.category);
  if (filters.minPrice) query.set('minPrice', filters.minPrice);
  if (filters.maxPrice) query.set('maxPrice', filters.maxPrice);
  if (filters.fresh) query.set('fresh', 'true');
  if (filters.sort && filters.sort !== 'default') query.set('sort', filters.sort);
  if (filters.channel) query.set('channel', filters.channel);
  if (location) {
    query.set('lat', String(location.lat));
    query.set('lng', String(location.lng));
  }
  return fetchPublicJson(`${API_URL}/products?${query.toString()}`);
}

/** Every drawer (option) of a product family that is in stock. */
export async function fetchFamilyDrawers(familyId: string, location?: { lat: number; lng: number }): Promise<Product[]> {
  const query = location ? `?lat=${location.lat}&lng=${location.lng}` : '';
  const result = await fetchPublicJson<{ drawers?: Product[] }>(`${API_URL}/families/${encodeURIComponent(familyId)}${query}`);
  return Array.isArray(result.drawers) ? result.drawers : [];
}

export async function fetchPromos(): Promise<Promo[]> {
  return fetchPublicJson(`${API_URL}/promos`);
}

type AuthenticatedOptions = {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
};

export class ApiRequestError extends UserFacingError {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

async function authenticatedRequest<T>(path: string, options: AuthenticatedOptions = {}): Promise<T> {
  const token = await getCustomerApiToken();
  const response = await fetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      Authorization: 'Bearer ' + token,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const result = await response.json() as T | { error?: string };
  if (!response.ok) {
    const body = result as { error?: unknown; code?: unknown } | null;
    const code = typeof body?.code === 'string' ? body.code : undefined;
    // Promo and location answers are written for shoppers, so they are shown as they come.
    const message = (code === 'promo' || code === 'location_required' || code === 'open_orders' || code === 'staff_account') && typeof body?.error === 'string' && body.error.length <= 200
      ? body.error
      : safeHttpErrorMessage(response.status);
    throw new ApiRequestError(message, response.status, code);
  }
  return result as T;
}

export type CheckoutInput = {
  client_platform?: 'mobile' | 'web';
  mode: Mode;
  delivery_window: DeliveryEta;
  /** The chosen half hour: required for custom delivery, optional for emergency. */
  requested_delivery_at?: string;
  /** Optional note for the rider (emergency delivery). */
  delivery_note?: string;
  delivery_fee_accepted: boolean;
  quoted_delivery_fee: number;
  quoted_subtotal?: number;
  items: { product_id: string; qty: number; package?: PackageId }[];
  lat: number;
  lng: number;
  customer: { name: string; email: string; phone: string };
  payment_phone?: string;
  payment_provider?: 'pesapal' | 'stripe' | 'snippe' | 'paypal';
  currency?: string;
  quoted_payment_amount?: number;
  recipient?: { name: string; phone: string };
  delivery_address?: string;
  /** Where the phone is when the order is placed. Required for every app order. */
  shopper_location?: { lat: number; lng: number; accuracy?: number };
  promo_code?: string;
};

export type DeliveryEta = 'morning' | 'evening' | 'custom' | 'emergency' | '12h' | '24h' | '48h' | '72h' | '7d' | '10d' | '14d';
export function deliveryWindowLabel(value: string): string {
  if (value === 'morning') return 'Morning (07:00–10:00)';
  if (value === 'evening') return 'Evening (15:00–18:00)';
  if (value === 'custom') return 'Custom time (07:00–19:00)';
  if (value === 'emergency') return 'Emergency (24 hours)';
  return `Within ${value}`;
}
export type DeliveryOption = { value: DeliveryEta; title: string; fee: number | null; priced_at_checkout?: boolean };
export type CheckoutQuote = {
  items: {
    requested_product_id: string;
    product_id: string;
    qty: number;
    unit_price: number;
    distance_km: number;
    package?: PackageId;
  }[];
  subtotal: number;
  distance_km: number;
  distance_fee: number;
  speed_fee: number;
  delivery_fee: number;
  /** Promo discount, already taken off amount. */
  discount?: number;
  promo?: { code: string; title?: string; discount?: number; error?: string } | null;
  price_channel?: 'online' | 'office';
  amount: number;
  payment_currency: string;
  payment_amount: number;
  exchange_rate: number;
};

export async function fetchCheckoutQuote(input: {
  currency?: string;
  mode: Mode;
  delivery_window: DeliveryEta;
  requested_delivery_at?: string;
  items: { product_id: string; qty: number; package?: PackageId }[];
  lat: number;
  lng: number;
  client_platform?: 'mobile';
  promo_code?: string;
}): Promise<CheckoutQuote> {
  return authenticatedRequest<CheckoutQuote>('/checkout/quote', { method: 'POST', body: input });
}

export async function fetchDeliveryOptions(): Promise<DeliveryOption[]> {
  const response = await fetch(`${API_URL}/delivery-options`);
  if (!response.ok) throw new Error('Could not load delivery options.');
  return response.json();
}

export type SavedPaymentMethod = {
  id: string;
  label: string;
  phone_e164: string;
  is_default: boolean;
  created_at: string;
};

export type OrderItem = {
  qty: number;
  unit_price: number;
  products: { name: string; unit: string; image_url: string | null } | null;
};

export type CustomerOrder = {
  id: string;
  mode: Mode;
  status: import('../theme').OrderStatus;
  subtotal: number;
  delivery_fee: number;
  discount?: number;
  promo_code?: string | null;
  created_at: string;
  delivery_window?: DeliveryEta;
  requested_delivery_at?: string | null;
  payment_method?: 'pesapal' | 'stripe' | 'snippe' | 'paypal' | 'cash_on_delivery';
  customer_email?: string;
  order_items: OrderItem[];
};

export function initializePayment(input: CheckoutInput) {
  return authenticatedRequest<{
    payment_url: string;
    payment_provider?: 'pesapal' | 'stripe' | 'snippe' | 'paypal';
    tx_ref: string;
    order_tracking_id: string;
    amount: number;
    currency: string;
    payment_currency: string;
    payment_amount: number;
    exchange_rate: number;
    delivery_fee: number;
    distance_km: number;
    subtotal: number;
    discount?: number;
    items: { product_id: string; qty: number; unit_price: number }[];
  }>('/payments/initialize', { method: 'POST', body: input });
}

export function placeCashOrder(input: CheckoutInput & { request_key: string }) {
  return authenticatedRequest<{
    order_id: string;
    subtotal: number;
    delivery_fee: number;
    discount?: number;
    amount: number;
    delivery_window: DeliveryEta;
    created_at: string;
    items: { product_id: string; qty: number; unit_price: number }[];
  }>('/orders/cash', { method: 'POST', body: input });
}

export function fetchPaymentMethods() {
  return authenticatedRequest<SavedPaymentMethod[]>('/payment-methods');
}

export function savePaymentMethod(input: { label: string; phone: string }) {
  return authenticatedRequest<SavedPaymentMethod>('/payment-methods', { method: 'POST', body: input });
}

export async function deletePaymentMethod(id: string) {
  const token = await getCustomerApiToken();
  const response = await fetch(`${API_URL}/payment-methods/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + token },
  });
  if (response.status === 204) return;
  const result = await response.json() as { error?: string };
  throw new ApiRequestError(safeHttpErrorMessage(response.status), response.status);
}

/** Permanently deletes the signed-in account (orders stay for the books without personal details). */
export async function deleteMyAccount() {
  return authenticatedRequest<{ deleted: boolean; orders_kept: number }>('/me', { method: 'DELETE', body: { confirm: 'DELETE', source: 'app' } });
}

export async function registerPushToken(token: string, platform: 'android' | 'ios') {
  await authenticatedRequest<{ registered: boolean }>('/devices/push-token', {
    method: 'POST',
    body: { token, platform },
  });
}

export async function confirmPayment(txRef: string, orderTrackingId: string) {
  const result = await authenticatedRequest<unknown>('/payments/confirm', {
    method: 'POST',
    body: { tx_ref: txRef, order_tracking_id: orderTrackingId },
  });
  return confirmedOrder(result);
}

/** Your orders; the last copy stays on the phone so tracking opens with no signal. */
export function fetchOrderHistory() {
  return withSavedCopy('orders', () => authenticatedRequest<CustomerOrder[]>('/orders'));
}

export type LocationOption = { code: string; name: string };

async function fetchLocationOptions(path: string): Promise<LocationOption[]> {
  const response = await fetch(`${API_URL}${path}`);
  if (!response.ok) throw new Error('Could not load country and region options.');
  return response.json();
}

export function fetchLocationCountries() {
  return fetchLocationOptions('/locations/countries');
}

export function fetchLocationRegions(countryCode: string) {
  return fetchLocationOptions(`/locations/countries/${encodeURIComponent(countryCode)}/regions`);
}

export function fetchLocationDistricts(countryCode: string, regionCode: string) {
  return fetchLocationOptions(`/locations/countries/${encodeURIComponent(countryCode)}/regions/${encodeURIComponent(regionCode)}/districts`);
}

export function submitSupplierApplication(input: {
  farmName: string;
  contactName: string;
  email: string;
  phone: string;
  location: string;
  countryCode: string;
  countryName: string;
  regionCode: string;
  regionName: string;
  districtCode: string | null;
  districtName: string | null;
  products: string;
}) {
  return authenticatedRequest<{ id: string; status: string; created_at: string }>('/supplier-applications', {
    method: 'POST',
    body: {
      farmName: input.farmName,
      contactName: input.contactName,
      email: input.email,
      phone: input.phone,
      location: input.location,
      country_code: input.countryCode,
      country_name: input.countryName,
      region_code: input.regionCode,
      region_name: input.regionName,
      district_code: input.districtCode,
      district_name: input.districtName,
      products: input.products,
    },
  });
}

export { supabase };
