'use client';

import type { Session, User } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { customerCallbackUrl, forgetRememberedGuestToken, rememberGuestToken, takeRememberedGuestToken } from './customer-auth-flow';
import { customerAuthConfigured, getCustomerClient, setAccountTokenProvider } from './storefront-auth';

export type CustomerProfile = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  avatar_url: string | null;
};

export type DefaultAddress = { label: string; address: string; lat: number; lng: number };
export type RegistrationInput = { full_name: string; phone: string; avatar_url?: string | null; default_address?: DefaultAddress | null };
export type CustomerStatus = 'loading' | 'guest' | 'signed_in' | 'needs_registration';

type CustomerSessionValue = {
  /** False until the public Supabase settings are present; the UI then offers guest only. */
  available: boolean;
  status: CustomerStatus;
  profile: CustomerProfile | null;
  defaultAddress: DefaultAddress | null;
  authOpen: boolean;
  authReason: string | null;
  openAuth: (reason?: string) => void;
  closeAuth: () => void;
  signInWithGoogle: () => Promise<void>;
  /** The second argument is kept for compatibility (it was Firebase's reCAPTCHA container). */
  sendSmsCode: (phone: string, recaptchaContainerId?: string) => Promise<void>;
  verifySmsCode: (code: string) => Promise<void>;
  saveRegistration: (input: RegistrationInput) => Promise<void>;
  uploadAvatar: (file: File) => Promise<string>;
  signOut: () => Promise<void>;
  /** Supabase access token for a signed-in customer; null for guests. */
  getIdToken: () => Promise<string | null>;
};

const CustomerSessionContext = createContext<CustomerSessionValue | null>(null);
const SETTLE_TIMEOUT_MS = 4000;

function apiUrl() {
  const url = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!url) throw new Error('The storefront API is not configured.');
  return url;
}

async function accountFetch<T>(token: string, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(`${apiUrl()}${path}`, {
    method: init?.method ?? (init?.body === undefined ? 'GET' : 'POST'),
    headers: { Authorization: `Bearer ${token}`, ...(init?.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    cache: 'no-store',
  });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'We could not complete this request.');
  return result;
}

function metadataText(user: User, ...keys: string[]) {
  for (const key of keys) {
    const value = user.user_metadata?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** Supabase stores phones without the leading +. */
function userPhone(user: User) {
  return user.phone ? `+${user.phone.replace(/^\+/, '')}` : null;
}

function isAccount(session: Session | null): session is Session {
  return Boolean(session?.user && !session.user.is_anonymous);
}

export function CustomerSessionProvider({ children }: { children: ReactNode }) {
  const available = customerAuthConfigured();
  const [status, setStatus] = useState<CustomerStatus>('loading');
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [defaultAddress, setDefaultAddress] = useState<DefaultAddress | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authReason, setAuthReason] = useState<string | null>(null);
  const statusRef = useRef<CustomerStatus>('loading');
  const userIdRef = useRef<string | null>(null);
  const settledWaiters = useRef<(() => void)[]>([]);
  const pendingPhone = useRef<string | null>(null);

  const updateStatus = useCallback((next: CustomerStatus) => {
    statusRef.current = next;
    setStatus(next);
    if (next !== 'loading') {
      settledWaiters.current.splice(0).forEach((resolve) => resolve());
    }
  }, []);

  const accountToken = useCallback(async () => {
    const { data } = await getCustomerClient().auth.getSession();
    return isAccount(data.session) ? data.session.access_token : null;
  }, []);

  const getIdToken = useCallback(async () => {
    if (!available) return null;
    if (statusRef.current === 'loading') {
      await new Promise<void>((resolve) => {
        settledWaiters.current.push(resolve);
        window.setTimeout(resolve, SETTLE_TIMEOUT_MS);
      });
    }
    if (statusRef.current !== 'signed_in' && statusRef.current !== 'needs_registration') return null;
    return accountToken();
  }, [available, accountToken]);

  // Registered during render (not in an effect) because child effects such as checkout's first
  // request run before this provider's effects; they must already wait for the account session.
  if (typeof window !== 'undefined') setAccountTokenProvider(getIdToken);
  useEffect(() => () => setAccountTokenProvider(null), []);

  const loadProfile = useCallback(async (session: Session) => {
    const { user } = session;
    const result = await accountFetch<{
      customer_id: string;
      profile: { full_name: string; phone: string; avatar_url: string | null } | null;
      default_address: DefaultAddress | null;
      needs_registration: boolean;
    }>(session.access_token, '/me/profile');
    setProfile({
      id: result.customer_id,
      full_name: result.profile?.full_name || metadataText(user, 'full_name', 'name'),
      phone: result.profile?.phone || userPhone(user),
      email: user.email ?? null,
      avatar_url: result.profile?.avatar_url ?? metadataText(user, 'avatar_url', 'picture'),
    });
    setDefaultAddress(result.default_address);
    return result.needs_registration;
  }, []);

  /** Runs once per signed-in account: move the guest's basket, lists and orders in, then load the profile. */
  const establish = useCallback(async (session: Session) => {
    const guestToken = takeRememberedGuestToken();
    if (guestToken) {
      try {
        await accountFetch(session.access_token, '/me/merge-guest', { body: { guest_token: guestToken } });
        forgetRememberedGuestToken();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('Guest orders could not be moved to this account yet:', message);
        // An expired or already-merged guest cannot be retried usefully.
        if (/expired|nothing to merge|Only guest|another account/i.test(message)) forgetRememberedGuestToken();
      }
    }
    return loadProfile(session);
  }, [loadProfile]);

  useEffect(() => {
    if (!available) {
      updateStatus('guest');
      return;
    }
    const client = getCustomerClient();
    let active = true;

    const apply = (session: Session | null) => {
      if (!active) return;
      if (!isAccount(session)) {
        userIdRef.current = null;
        setProfile(null);
        setDefaultAddress(null);
        updateStatus('guest');
        return;
      }
      // Token refreshes for the same person need no new profile load.
      if (userIdRef.current === session.user.id && statusRef.current !== 'loading') return;
      userIdRef.current = session.user.id;
      updateStatus('loading');
      void establish(session).then((needs) => {
        if (!active || userIdRef.current !== session.user.id) return;
        updateStatus(needs ? 'needs_registration' : 'signed_in');
        if (needs) {
          setAuthReason(null);
          setAuthOpen(true);
        }
      }).catch((error: unknown) => {
        console.error('Could not finish signing in:', error instanceof Error ? error.message : error);
        if (active) updateStatus('guest');
      });
    };

    void client.auth.getSession()
      .then(({ data }) => apply(data.session))
      .catch(() => apply(null));
    const { data: listener } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      // Supabase advises against awaiting its own calls inside this callback; defer the work.
      window.setTimeout(() => apply(session), 0);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [available, establish, updateStatus]);

  const openAuth = useCallback((reason?: string) => {
    setAuthReason(reason ?? null);
    setAuthOpen(true);
  }, []);
  const closeAuth = useCallback(() => setAuthOpen(false), []);

  /** Before switching from guest to an account, keep the guest token so its data can be merged. */
  const keepGuestForMerge = useCallback(async () => {
    const { data } = await getCustomerClient().auth.getSession();
    if (data.session?.user.is_anonymous) rememberGuestToken(data.session.access_token);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    await keepGuestForMerge();
    const { error } = await getCustomerClient().auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: customerCallbackUrl(window.location.href),
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) throw error;
  }, [keepGuestForMerge]);

  const sendSmsCode = useCallback(async (phone: string) => {
    await keepGuestForMerge();
    const { error } = await getCustomerClient().auth.signInWithOtp({ phone, options: { shouldCreateUser: true } });
    if (error) throw error;
    pendingPhone.current = phone;
  }, [keepGuestForMerge]);

  const verifySmsCode = useCallback(async (code: string) => {
    const phone = pendingPhone.current;
    if (!phone) throw new Error('Request a new SMS code first.');
    const { error } = await getCustomerClient().auth.verifyOtp({ phone, token: code, type: 'sms' });
    if (error) throw error;
    pendingPhone.current = null;
  }, []);

  const saveRegistration = useCallback(async (input: RegistrationInput) => {
    const { data } = await getCustomerClient().auth.getSession();
    if (!isAccount(data.session)) throw new Error('Log in first.');
    await accountFetch(data.session.access_token, '/me/profile', { method: 'PUT', body: input });
    const needs = await loadProfile(data.session);
    updateStatus(needs ? 'needs_registration' : 'signed_in');
  }, [loadProfile, updateStatus]);

  const uploadAvatar = useCallback(async (file: File) => {
    const token = await accountToken();
    if (!token) throw new Error('Log in first.');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP photo.');
    if (file.size > 10 * 1024 * 1024) throw new Error('Choose a photo smaller than 10 MB.');
    const upload = await accountFetch<{ path: string; token: string; public_url: string }>(token, '/me/avatar-upload', { body: { content_type: file.type } });
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
    if (!supabaseUrl) throw new Error('Photo uploads are not configured.');
    const response = await fetch(`${supabaseUrl}/storage/v1/object/upload/sign/customer-avatars/${upload.path}?token=${encodeURIComponent(upload.token)}`, {
      method: 'PUT',
      headers: { 'Content-Type': file.type, 'x-upsert': 'false' },
      body: file,
    });
    if (!response.ok) throw new Error('Could not upload your photo.');
    return upload.public_url;
  }, [accountToken]);

  const signOut = useCallback(async () => {
    // Clears any older shared-session cookie from the Firebase setup; harmless when absent.
    void fetch('/api/session', { method: 'DELETE' }).catch(() => undefined);
    if (available) {
      const { error } = await getCustomerClient().auth.signOut({ scope: 'local' });
      if (error) console.error('Could not sign out cleanly:', error.message);
    }
    userIdRef.current = null;
    setProfile(null);
    setDefaultAddress(null);
    updateStatus('guest');
  }, [available, updateStatus]);

  const value = useMemo<CustomerSessionValue>(() => ({
    available, status, profile, defaultAddress, authOpen, authReason, openAuth, closeAuth,
    signInWithGoogle, sendSmsCode, verifySmsCode, saveRegistration, uploadAvatar, signOut, getIdToken,
  }), [available, status, profile, defaultAddress, authOpen, authReason, openAuth, closeAuth, signInWithGoogle, sendSmsCode, verifySmsCode, saveRegistration, uploadAvatar, signOut, getIdToken]);
  return <CustomerSessionContext.Provider value={value}>{children}</CustomerSessionContext.Provider>;
}

export function useCustomerSession() {
  const context = useContext(CustomerSessionContext);
  if (!context) throw new Error('useCustomerSession must be used within CustomerSessionProvider.');
  return context;
}

export { initialsFor } from './display';
