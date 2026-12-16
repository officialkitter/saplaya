import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { CartLine, Mode, PackageId, Product } from '../types';
import { orderMode, volumePrice, volumeTier, type BaseMode } from '../lib/volume';
import { minimumQty, packagedPrice, smallestWorthwhile } from '../lib/variants';

type Ctx = {
  mode: Mode;
  baseMode: BaseMode;
  setMode: (m: BaseMode) => void;
  lines: CartLine[];
  /** Adds to the basket; a given packaging level replaces the line's current one. */
  add: (p: Product, qty: number, pkg?: PackageId) => void;
  setQty: (id: string, qty: number) => void;
  setPackage: (id: string, pkg: PackageId) => void;
  clear: () => void;
  count: number;
  priceOf: (p: Product, qty?: number) => number | null;
  /** Unit price of a basket line, packaging included. */
  linePrice: (line: CartLine) => number | null;
  tierOf: (p: Product, qty: number) => ReturnType<typeof volumeTier>;
  subtotal: number | null;
  lastOrderId: string | null;
  setLastOrderId: (id: string | null) => void;
};

const StoreCtx = createContext<Ctx>(null as unknown as Ctx);
export const useStore = () => useContext(StoreCtx);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [baseMode, setMode] = useState<BaseMode>('retail');
  const [lines, setLines] = useState<CartLine[]>([]);
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);

  const mode = useMemo(() => orderMode(lines, baseMode), [lines, baseMode]);
  const priceOf = useCallback((p: Product, qty = 1) => volumePrice(p, qty, baseMode), [baseMode]);
  const tierOf = useCallback((p: Product, qty: number) => volumeTier(p, qty, baseMode), [baseMode]);

  const linePrice = useCallback((line: CartLine) => {
    const base = priceOf(line.product, line.qty);
    return base === null ? null : packagedPrice(line.product, base, line.pkg);
  }, [priceOf]);

  const withPackage = (line: CartLine, pkg: PackageId | undefined): CartLine => {
    if (pkg === undefined) return line;
    const { pkg: _old, ...rest } = line;
    return pkg === 'essential' ? rest : { ...rest, pkg };
  };

  const add = useCallback((product: Product, qty: number, pkg?: PackageId) => {
    setLines((prev) => {
      const found = prev.find((l) => l.product.id === product.id);
      if (found) return prev.map((l) => (l.product.id === product.id
        ? withPackage({ ...l, qty: Math.min(product.stock, 10000, l.qty + qty) }, pkg)
        : l));
      // The first add starts at an amount worth TZS 1,000, and at any minimum order.
      return [...prev, withPackage({ product, qty: Math.min(product.stock, 10000, Math.max(qty, minimumQty(product), smallestWorthwhile(product))) }, pkg)];
    });
  }, []);

  const setPackage = useCallback((id: string, pkg: PackageId) => {
    setLines((prev) => prev.map((l) => (l.product.id === id ? withPackage(l, pkg) : l)));
  }, []);

  const setQty = useCallback((id: string, qty: number) => {
    setLines((prev) => {
      const line = prev.find((l) => l.product.id === id);
      // Below the minimum order: stepping down removes the line, stepping up jumps to the minimum.
      const minimum = line ? minimumQty(line.product) : 0;
      const next = qty > 0 && qty < minimum ? (line && line.qty > qty ? 0 : minimum) : qty;
      return next <= 0 ? prev.filter((l) => l.product.id !== id) : prev.map((l) => (l.product.id === id ? { ...l, qty: next } : l));
    });
  }, []);

  const clear = useCallback(() => setLines([]), []);

  const value = useMemo<Ctx>(
    () => ({
      mode,
      baseMode,
      setMode,
      lines,
      add,
      setQty,
      setPackage,
      clear,
      priceOf,
      linePrice,
      lastOrderId,
      setLastOrderId,
      count: lines.reduce((n, l) => n + l.qty, 0),
      tierOf,
      subtotal: lines.reduce<number | null>((total, line) => {
        const price = linePrice(line);
        return total === null || price === null ? null : total + price * line.qty;
      }, 0),
    }),
    [mode, baseMode, lines, add, setQty, setPackage, clear, priceOf, linePrice, tierOf, lastOrderId]
  );

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}
