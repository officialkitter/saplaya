'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type CustomerProfile = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  avatar_url: string | null;
};

export type CustomerStatus = 'loading' | 'guest' | 'signed_in' | 'needs_registration';

type CustomerSessionValue = {
  status: CustomerStatus;
  profile: CustomerProfile | null;
  authOpen: boolean;
  authReason: string | null;
  openAuth: (reason?: string) => void;
  closeAuth: () => void;
  signOut: () => Promise<void>;
  /** Firebase ID token for a signed-in customer; null for guests. */
  getIdToken: () => Promise<string | null>;
};

const CustomerSessionContext = createContext<CustomerSessionValue | null>(null);

export function CustomerSessionProvider({ children }: { children: ReactNode }) {
  const [authOpen, setAuthOpen] = useState(false);
  const [authReason, setAuthReason] = useState<string | null>(null);
  const openAuth = useCallback((reason?: string) => {
    setAuthReason(reason ?? null);
    setAuthOpen(true);
  }, []);
  const closeAuth = useCallback(() => setAuthOpen(false), []);
  const value = useMemo<CustomerSessionValue>(() => ({
    status: 'guest',
    profile: null,
    authOpen,
    authReason,
    openAuth,
    closeAuth,
    signOut: async () => {},
    getIdToken: async () => null,
  }), [authOpen, authReason, openAuth, closeAuth]);
  return <CustomerSessionContext.Provider value={value}>{children}</CustomerSessionContext.Provider>;
}

export function useCustomerSession() {
  const context = useContext(CustomerSessionContext);
  if (!context) throw new Error('useCustomerSession must be used within CustomerSessionProvider.');
  return context;
}

export { initialsFor } from './display';
