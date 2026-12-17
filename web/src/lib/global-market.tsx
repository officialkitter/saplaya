'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { deviceTimeZone, localeRegion, suggestCurrency } from './currency-region';

type MarketLocation = { lat: number; lng: number; accuracy: number };
type ExchangeRates = { base: 'TZS'; rates: Record<string, number>; updated_at: string };
type MarketContextValue = {
  location: MarketLocation | null;
  placeName: string | null;
  placeNameStatus: 'idle' | 'loading' | 'ready' | 'unavailable';
  locationError: string;
  requestLocation: () => void;
  clearLocation: () => void;
  setDeliveryLocation: (place: { lat: number; lng: number; label: string }) => void;
  countryName: string | null;
  marketAccent: string;
  currency: string;
  setCurrency: (currency: string) => void;
  currencies: string[];
  formatPrice: (amountTzs: number) => string;
  exchangeUpdatedAt: string | null;
  ratesLoading: boolean;
  ratesUnavailable: boolean;
  exchangeRate: number | null;
};

const LOCATION_KEY = 'saplaya.market.location';
/** Only set when the shopper picks a currency; until then the currency follows their location. */
const CURRENCY_KEY = 'saplaya.market.currency';
const REGION_ACCENTS: Record<string, string> = {
  TZ: '#2E7D32',
  KE: '#1565C0',
  UG: '#C62828',
  RW: '#00838F',
  US: '#1565C0',
  GB: '#3949AB',
  IN: '#EF6C00',
};
const MARKET_ACCENTS = ['#2E7D32', '#1565C0', '#6A1B9A', '#00695C', '#AD1457', '#4E342E', '#283593', '#00838F'];

const MarketContext = createContext<MarketContextValue | null>(null);

function localeAccent(locale: string): string {
  const region = localeRegion(locale);
  if (!region) return '#00695C';
  return regionAccent(region);
}

function regionAccent(region: string): string {
  if (REGION_ACCENTS[region]) return REGION_ACCENTS[region];
  const hash = [...region].reduce((value, character) => value + character.charCodeAt(0), 0);
  return MARKET_ACCENTS[hash % MARKET_ACCENTS.length];
}

async function reverseGeocode(lat: number, lng: number): Promise<{ placeName: string; countryName: string | null; countryCode: string | null }> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!apiUrl) throw new Error('The location-name service is not configured.');
  const response = await fetch(`${apiUrl}/location/reverse-geocode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat, lng }),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`The location-name service returned ${response.status}.`);
  const result: unknown = await response.json();
  if (typeof result !== 'object' || result === null) {
    throw new Error('The location-name response was invalid.');
  }
  const locationName = result as Record<string, unknown>;
  if (
    typeof locationName.place_name !== 'string'
    || !locationName.place_name.trim()
    || !(typeof locationName.country_name === 'string' || locationName.country_name === null)
    || !(typeof locationName.country_code === 'string' || locationName.country_code === null)
  ) {
    throw new Error('The location-name response was invalid.');
  }
  return {
    placeName: locationName.place_name,
    countryName: locationName.country_name,
    countryCode: locationName.country_code,
  };
}

function isExchangeRates(value: unknown): value is ExchangeRates {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.base !== 'TZS' || typeof candidate.updated_at !== 'string'
    || typeof candidate.rates !== 'object' || candidate.rates === null) return false;
  const rates = candidate.rates as Record<string, unknown>;
  return rates.TZS === 1
    && Object.entries(rates).every(([code, rate]) =>
      /^[A-Z]{3}$/.test(code) && typeof rate === 'number' && Number.isFinite(rate) && rate > 0,
    );
}

async function loadExchangeRates(): Promise<ExchangeRates> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!apiUrl) throw new Error('The storefront API is not configured.');
  const response = await fetch(`${apiUrl}/exchange-rates`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Exchange-rate service returned ${response.status}.`);
  const result: unknown = await response.json();
  if (!isExchangeRates(result)) throw new Error('The exchange-rate response was invalid.');
  return result;
}

export function GlobalMarketProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<MarketLocation | null>(null);
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [placeNameStatus, setPlaceNameStatus] = useState<MarketContextValue['placeNameStatus']>('idle');
  const [locationError, setLocationError] = useState('');
  const [currency, setCurrencyState] = useState('TZS');
  const [rates, setRates] = useState<Record<string, number>>({ TZS: 1 });
  const [exchangeUpdatedAt, setExchangeUpdatedAt] = useState<string | null>(null);
  const [ratesLoading, setRatesLoading] = useState(true);
  const [ratesUnavailable, setRatesUnavailable] = useState(false);
  const [locale, setLocale] = useState('en-US');
  const [countryName, setCountryName] = useState<string | null>(null);
  const [countryCode, setCountryCode] = useState<string | null>(null);
  const locationRequestId = useRef(0);
  /** True once the shopper has picked a currency themselves. */
  const chosenCurrency = useRef(false);

  const setDeliveryLocation = useCallback((place: { lat: number; lng: number; label: string }) => {
    locationRequestId.current += 1;
    const next = { lat: place.lat, lng: place.lng, accuracy: 0 };
    setLocation(next);
    setPlaceName(place.label);
    setPlaceNameStatus('ready');
    setLocationError('');
    setCountryName(null);
    setCountryCode(null);
    try {
      window.sessionStorage.setItem(LOCATION_KEY, JSON.stringify(next));
      window.localStorage.setItem(LOCATION_KEY, JSON.stringify({ ...next, placeName: place.label }));
    } catch (error) {
      console.error('Could not save the selected delivery location:', error);
    }
  }, []);

  const setCurrency = useCallback((nextCurrency: string) => {
    if (!/^[A-Z]{3}$/.test(nextCurrency) || typeof rates[nextCurrency] !== 'number') {
      console.error('Cannot select a currency without an available exchange rate:', nextCurrency);
      return;
    }
    chosenCurrency.current = true;
    setCurrencyState(nextCurrency);
    try {
      window.localStorage.setItem(CURRENCY_KEY, nextCurrency);
    } catch (error) {
      console.error('Could not save display currency preference:', error);
    }
  }, [rates]);

  const requestLocation = useCallback(() => {
    const requestId = ++locationRequestId.current;
    setPlaceNameStatus('loading');
    if (!window.isSecureContext || !navigator.geolocation) {
      setLocationError('This browser cannot share your location. Search your delivery address instead.');
      setPlaceNameStatus('unavailable');
      return;
    }
    setLocationError('');
    // The place already chosen stays until a new one is found, so a failed try loses nothing.
    const onPosition = (position: GeolocationPosition) => {
      if (requestId !== locationRequestId.current) return;
      setPlaceName(null);
      setCountryName(null);
      setCountryCode(null);
      const next = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy,
      };
      setLocation(next);
      void reverseGeocode(next.lat, next.lng).then((namedLocation) => {
        if (requestId !== locationRequestId.current) return;
        setPlaceName(namedLocation.placeName);
        setCountryName(namedLocation.countryName);
        setCountryCode(namedLocation.countryCode);
        setPlaceNameStatus('ready');
        try {
          window.localStorage.setItem(LOCATION_KEY, JSON.stringify({ ...next, placeName: namedLocation.placeName }));
        } catch (error) {
          console.error('Could not save the named current location:', error);
        }
      }).catch((error: unknown) => {
        if (requestId !== locationRequestId.current) return;
        console.error('Could not resolve the current location name:', error);
        setPlaceNameStatus('unavailable');
      });
      try {
        window.sessionStorage.setItem(LOCATION_KEY, JSON.stringify(next));
      } catch (error) {
        console.error('Could not save the market location:', error);
      }
    };
    const onFailure = (error: GeolocationPositionError) => {
      if (requestId !== locationRequestId.current) return;
      const message = error.code === error.PERMISSION_DENIED
        ? 'Location is blocked for this site. Allow it in your browser settings, or search your delivery address.'
        : 'Could not find your position on this device. Search your delivery address instead.';
      setLocationError(message);
      setPlaceNameStatus('unavailable');
    };
    // A quick network fix first (works on laptops and phones without GPS), then GPS if that fails.
    navigator.geolocation.getCurrentPosition(
      onPosition,
      (first) => {
        if (requestId !== locationRequestId.current) return;
        if (first.code === first.PERMISSION_DENIED) return onFailure(first);
        navigator.geolocation.getCurrentPosition(onPosition, onFailure, { enableHighAccuracy: true, maximumAge: 10 * 60_000, timeout: 20_000 });
      },
      { enableHighAccuracy: false, maximumAge: 5 * 60_000, timeout: 8_000 },
    );
  }, []);

  const clearLocation = useCallback(() => {
    locationRequestId.current += 1;
    setLocation(null);
    setPlaceName(null);
    setPlaceNameStatus('idle');
    setCountryName(null);
    setCountryCode(null);
    setLocationError('');
    try {
      window.sessionStorage.removeItem(LOCATION_KEY);
      window.localStorage.removeItem(LOCATION_KEY);
    } catch (error) {
      console.error('Could not clear the saved market location:', error);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const detectedLocale = navigator.language || 'en-US';
    setLocale(detectedLocale);
    let savedCurrency: string | null = null;
    try {
      savedCurrency = window.localStorage.getItem(CURRENCY_KEY);
      const savedLocation = window.localStorage.getItem(LOCATION_KEY);
      if (savedLocation) {
        const parsed = JSON.parse(savedLocation) as { lat?: unknown; lng?: unknown; accuracy?: unknown; placeName?: unknown };
        if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number'
          && Number.isFinite(parsed.lat) && Number.isFinite(parsed.lng)) {
          setLocation({ lat: parsed.lat, lng: parsed.lng, accuracy: typeof parsed.accuracy === 'number' ? parsed.accuracy : 0 });
          setPlaceName(typeof parsed.placeName === 'string' ? parsed.placeName : null);
          setPlaceNameStatus(typeof parsed.placeName === 'string' ? 'ready' : 'idle');
          window.sessionStorage.setItem(LOCATION_KEY, JSON.stringify({ lat: parsed.lat, lng: parsed.lng, accuracy: parsed.accuracy }));
        }
      }
    } catch (error) {
      console.error('Could not restore market preferences:', error);
    }
    chosenCurrency.current = Boolean(savedCurrency && /^[A-Z]{3}$/.test(savedCurrency));
    const initialCurrency = chosenCurrency.current
      ? savedCurrency!
      : suggestCurrency({ timeZone: deviceTimeZone(), locale: detectedLocale });
    setCurrencyState(initialCurrency);

    void loadExchangeRates().then((result) => {
      if (!active) return;
      setRates(result.rates);
      if (!chosenCurrency.current) {
        setCurrencyState(suggestCurrency({ timeZone: deviceTimeZone(), locale: detectedLocale, available: result.rates }));
        setRatesUnavailable(false);
      } else if (!result.rates[initialCurrency]) {
        console.error('No exchange rate is available for the saved currency:', initialCurrency);
        setCurrencyState('TZS');
        setRatesUnavailable(true);
      } else {
        setRatesUnavailable(false);
      }
      setExchangeUpdatedAt(result.updated_at);
      setRatesLoading(false);
    }).catch((error: unknown) => {
      if (!active) return;
      console.error('Could not load market display exchange rates:', error);
      setCurrencyState('TZS');
      setRatesUnavailable(true);
      setRatesLoading(false);
    });

    return () => {
      active = false;
    };
  }, [requestLocation]);

  // A detected location is better evidence than the time zone: follow it until the shopper picks.
  useEffect(() => {
    if (!countryCode || chosenCurrency.current) return;
    setCurrencyState(suggestCurrency({ countryCode, available: ratesLoading ? undefined : rates }));
  }, [countryCode, rates, ratesLoading]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === CURRENCY_KEY && event.newValue && rates[event.newValue]) {
        chosenCurrency.current = true;
        setCurrencyState(event.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [rates]);

  const formatPrice = useCallback((amountTzs: number) => {
    const rate = rates[currency];
    if (typeof rate !== 'number' || !Number.isFinite(rate)) {
      return new Intl.NumberFormat('en-TZ', { style: 'currency', currency: 'TZS', maximumFractionDigits: 0 }).format(amountTzs);
    }
    // Shillings are shown without cents.
    return new Intl.NumberFormat(locale, { style: 'currency', currency, ...(currency === 'TZS' ? { maximumFractionDigits: 0 } : {}) }).format(amountTzs * rate);
  }, [currency, locale, rates]);

  const value = useMemo<MarketContextValue>(() => ({
    location,
    placeName,
    placeNameStatus,
    locationError,
    requestLocation,
    clearLocation,
    setDeliveryLocation,
    countryName,
    marketAccent: countryCode ? regionAccent(countryCode) : localeAccent(locale),
    currency,
    setCurrency,
    currencies: Object.keys(rates).sort(),
    formatPrice,
    exchangeUpdatedAt,
    ratesLoading,
    ratesUnavailable,
    exchangeRate: rates[currency] ?? null,
  }), [location, placeName, placeNameStatus, locationError, requestLocation, clearLocation, setDeliveryLocation, countryName, countryCode, locale, currency, setCurrency, rates, formatPrice, exchangeUpdatedAt, ratesLoading, ratesUnavailable]);

  return <MarketContext.Provider value={value}>{children}</MarketContext.Provider>;
}

export function useGlobalMarket() {
  const context = useContext(MarketContext);
  if (!context) throw new Error('useGlobalMarket must be used within GlobalMarketProvider.');
  return context;
}
