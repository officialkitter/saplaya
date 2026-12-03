'use client';

import { createContext, useCallback, useContext, type ReactNode } from 'react';

/** '' on app.saplaya.org (paths live at the root), '/m' on localhost and preview hosts. */
const MarketBaseContext = createContext<string>('/m');

export function MarketBaseProvider({ base, children }: { base: string; children: ReactNode }) {
  return <MarketBaseContext.Provider value={base}>{children}</MarketBaseContext.Provider>;
}

/** Build an in-app Market path that works on both the app host and the /m fallback. */
export function useMarketPath() {
  const base = useContext(MarketBaseContext);
  return useCallback((path: string) => {
    const clean = path.startsWith('/') ? path : `/${path}`;
    if (!base) return clean;
    return clean === '/' ? base : `${base}${clean}`;
  }, [base]);
}

/** Strip the base from a pathname so active-tab checks work on both hosts. */
export function useMarketRelativePath(pathname: string) {
  const base = useContext(MarketBaseContext);
  if (base && (pathname === base || pathname.startsWith(`${base}/`))) return pathname.slice(base.length) || '/';
  return pathname;
}
