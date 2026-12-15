'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isStorefrontProduct, withoutProtectedPrices, type StorefrontProduct } from './storefront';
import { orderMode, type VolumeTier } from './volume';
import { isPackageId, type PackageId, minimumQty } from './product-variants';
import { parseBasketMirror, readSharedCookie, sharedCookieDomain, writeSharedCookie, type BasketMirror, type BasketMirrorLine } from './shared-cookies';

/** pkg is the packaging choice; missing means Essential (the normal price). */
export type StorefrontCartLine = { product: StorefrontProduct; qty: number; pkg?: PackageId };

type StorefrontCartValue = {
  lines: StorefrontCartLine[];
  count: number;
  mode: VolumeTier;
  preferredMode: 'retail' | 'wholesale';
  setPreferredMode: (mode: 'retail' | 'wholesale') => void;
  /** Adds one unit, or exactly qty when given (the product page uses sizes such as 0.25 kg). */
  add: (product: StorefrontProduct, options?: { qty?: number; pkg?: PackageId }) => void;
  /** Add several products at once (e.g. a list or a reorder); quantities add to what is already in the basket. */
  addLines: (lines: StorefrontCartLine[]) => void;
  setQuantity: (productId: string, qty: number) => void;
  setPackage: (productId: string, pkg: PackageId) => void;
  clear: () => void;
};

const STORAGE_KEY = 'saplaya.storefront.cart.v1';
const SAVED_AT_KEY = 'saplaya.storefront.cart.at';
const MIRROR_COOKIE = 'saplaya_basket';

function sameLines(lines: StorefrontCartLine[], mirror: BasketMirror) {
  return lines.length === mirror.lines.length
    && mirror.lines.every(([id, qty, pkg]) => lines.some((line) => line.product.id === id && line.qty === qty && (line.pkg ?? 'essential') === (pkg ?? 'essential')));
}

/** Rebuild basket lines from the cross-subdomain mirror using today's product data. Unknown products are skipped. */
async function linesFromMirror(mirror: BasketMirror, known: StorefrontCartLine[]): Promise<StorefrontCartLine[]> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  const results = await Promise.all(mirror.lines.map(async ([id, qty, rawPkg]): Promise<StorefrontCartLine | null> => {
    const pkg = isPackageId(rawPkg) && rawPkg !== 'essential' ? rawPkg : undefined;
    const local = known.find((line) => line.product.id === id);
    if (local) return { product: local.product, qty, ...(pkg ? { pkg } : {}) };
    if (!apiUrl) return null;
    try {
      const response = await fetch(`${apiUrl}/products/${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (!response.ok) return null;
      const product: unknown = await response.json();
      return isStorefrontProduct(product) ? { product: withoutProtectedPrices(product), qty: Math.min(qty, product.stock, 10000), ...(pkg ? { pkg } : {}) } : null;
    } catch {
      return null;
    }
  }));
  return results.filter((line): line is StorefrontCartLine => line !== null && line.qty > 0);
}
/** Avoids 0.25 + 0.5 = 0.7500000001 style drift for fractional sizes. */
function roundQty(qty: number) {
  return Math.round(qty * 1000) / 1000;
}

const StorefrontCartContext = createContext<StorefrontCartValue | null>(null);

function isCartLine(value: unknown): value is StorefrontCartLine {
  if (typeof value !== 'object' || value === null) return false;
  const line = value as Record<string, unknown>;
  return typeof line.qty === 'number' && Number.isFinite(line.qty) && line.qty > 0 && line.qty <= 10000
    && (line.pkg === undefined || isPackageId(line.pkg))
    && isStorefrontProduct(line.product);
}

export function StorefrontCartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<StorefrontCartLine[]>([]);
  const [preferredMode, setPreferredMode] = useState<'retail' | 'wholesale'>('retail');
  const [ready, setReady] = useState(false);
  const skipSave = useRef(true);

  useEffect(() => {
    let restored: StorefrontCartLine[] = [];
    let savedAt = 0;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      savedAt = Number(window.localStorage.getItem(SAVED_AT_KEY)) || 0;
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.every(isCartLine)) restored = parsed.map((line) => ({ ...line, product: withoutProtectedPrices(line.product) }));
      }
    } catch (error) {
      console.error('Could not restore the web basket:', error);
    }
    setLines(restored);
    // The basket on the other Saplaya host (www/app) may be newer: adopt it.
    const mirror = sharedCookieDomain() ? parseBasketMirror(readSharedCookie(MIRROR_COOKIE)) : null;
    if (mirror && mirror.at > savedAt && !sameLines(restored, mirror)) {
      skipSave.current = false;
      void linesFromMirror(mirror, restored).then((next) => {
        setLines(next);
        setPreferredMode(mirror.mode);
      }).catch((error: unknown) => console.error('Could not bring over your basket:', error)).finally(() => setReady(true));
      return;
    }
    if (mirror) setPreferredMode(mirror.mode);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    try {
      const at = Date.now();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
      window.localStorage.setItem(SAVED_AT_KEY, String(at));
      const mirror: BasketMirror = { v: 1, at, mode: preferredMode, lines: lines.slice(0, 60).map((line): BasketMirrorLine => (line.pkg && line.pkg !== 'essential' ? [line.product.id, line.qty, line.pkg] : [line.product.id, line.qty])) };
      writeSharedCookie(MIRROR_COOKIE, JSON.stringify(mirror), 60 * 60 * 24 * 30);
    } catch (error) {
      console.error('Could not save the web basket:', error);
    }
  }, [lines, preferredMode, ready]);

  const add = useCallback((raw: StorefrontProduct, options?: { qty?: number; pkg?: PackageId }) => {
    const product = withoutProtectedPrices(raw);
    const step = options?.qty !== undefined && Number.isFinite(options.qty) && options.qty > 0 ? options.qty : 1;
    const pkg = options?.pkg && options.pkg !== 'essential' ? options.pkg : undefined;
    setLines((current) => {
      const cap = Math.min(product.stock, 10000);
      const existing = current.find((line) => line.product.id === product.id);
      if (!existing) return [...current, { product, qty: Math.min(cap, Math.max(step, minimumQty(product))), ...(pkg ? { pkg } : {}) }];
      return current.map((line) => line.product.id === product.id
        ? { ...line, product, qty: Math.min(cap, roundQty(line.qty + step)), ...(options?.pkg ? { pkg } : {}) }
        : line);
    });
  }, []);

  const addLines = useCallback((incoming: StorefrontCartLine[]) => {
    setLines((current) => {
      let next = current;
      for (const { product: raw, qty, pkg } of incoming) {
        if (!Number.isFinite(qty) || qty <= 0) continue;
        const product = withoutProtectedPrices(raw);
        const cap = Math.min(product.stock, 10000);
        if (cap <= 0) continue;
        const existing = next.find((line) => line.product.id === product.id);
        next = existing
          ? next.map((line) => (line.product.id === product.id ? { product, qty: Math.min(cap, line.qty + qty) } : line))
          : [...next, { product, qty: Math.min(cap, Math.max(qty, minimumQty(product))), ...(pkg && pkg !== 'essential' ? { pkg } : {}) }];
      }
      return next;
    });
  }, []);

  const setQuantity = useCallback((productId: string, qty: number) => {
    if (!Number.isFinite(qty)) return;
    setLines((current) => {
      const line = current.find((item) => item.product.id === productId);
      // Below a drawer's minimum order: stepping down removes the line, stepping up jumps to the minimum.
      const minimum = line ? minimumQty(line.product) : 0;
      const next = qty > 0 && qty < minimum ? (line && line.qty > qty ? 0 : minimum) : qty;
      return next <= 0
        ? current.filter((item) => item.product.id !== productId)
        : current.map((item) => item.product.id === productId
          ? { ...item, qty: Math.min(item.product.stock, 10000, Math.max(0.01, next)) }
          : item);
    });
  }, []);

  const setPackage = useCallback((productId: string, pkg: PackageId) => {
    setLines((current) => current.map((line) => {
      if (line.product.id !== productId) return line;
      const { pkg: _previous, ...rest } = line;
      return pkg === 'essential' ? rest : { ...rest, pkg };
    }));
  }, []);

  const clear = useCallback(() => setLines([]), []);
  const value = useMemo(() => ({
    lines,
    count: lines.reduce((total, line) => total + line.qty, 0),
    mode: orderMode(lines, preferredMode),
    preferredMode,
    setPreferredMode,
    add,
    addLines,
    setQuantity,
    setPackage,
    clear,
  }), [lines, preferredMode, add, addLines, setQuantity, setPackage, clear]);

  return <StorefrontCartContext.Provider value={value}>{children}</StorefrontCartContext.Provider>;
}

export function useStorefrontCart() {
  const context = useContext(StorefrontCartContext);
  if (!context) throw new Error('useStorefrontCart must be used within StorefrontCartProvider.');
  return context;
}
