'use client';

import type { ConfirmationResult, User } from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { firebaseWebConfigured, getFirebaseAuth, preferRedirect } from './firebase-web';
import { SIGNED_IN_HINT_COOKIE } from './session-cookie';
import { forgetGuestSession, peekGuestToken, setAccountTokenProvider } from './storefront-auth';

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
  /** False until the Firebase web app is configured; the UI then offers guest only. */
  available: boolean;
  status: CustomerStatus;
  profile: CustomerProfile | null;
  defaultAddress: DefaultAddress | null;
  authOpen: boolean;
  authReason: string | null;
  openAuth: (reason?: string) => void;
  closeAuth: () => void;
  signInWithGoogle: () => Promise<void>;
  sendSmsCode: (phone: string, recaptchaContainerId: string) => Promise<void>;
  verifySmsCode: (code: string) => Promise<void>;
  saveRegistration: (input: RegistrationInput) => Promise<void>;
  uploadAvatar: (file: File) => Promise<string>;
  signOut: () => Promise<void>;
  /** Firebase ID token for a signed-in customer; null for guests. */
  getIdToken: () => Promise<string | null>;
};

const CustomerSessionContext = createContext<CustomerSessionValue | null>(null);
const REDIRECT_PENDING_KEY = 'saplaya.auth.redirect';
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

function hasSignedInHint() {
  return typeof document !== 'undefined' && document.cookie.split(';').some((part) => part.trim().startsWith(`${SIGNED_IN_HINT_COOKIE}=1`));
}

function redirectPending() {
  try { return window.sessionStorage.getItem(REDIRECT_PENDING_KEY) === '1'; } catch { return false; }
}

export function CustomerSessionProvider({ children }: { children: ReactNode }) {
  const available = firebaseWebConfigured();
  const [status, setStatus] = useState<CustomerStatus>('loading');
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [defaultAddress, setDefaultAddress] = useState<DefaultAddress | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authReason, setAuthReason] = useState<string | null>(null);
  const [firebaseWanted, setFirebaseWanted] = useState(false);
  const userRef = useRef<User | null>(null);
  const statusRef = useRef<CustomerStatus>('loading');
  const settledWaiters = useRef<(() => void)[]>([]);
  const confirmation = useRef<ConfirmationResult | null>(null);
  const freshSignIn = useRef(false);

  const updateStatus = useCallback((next: CustomerStatus) => {
    statusRef.current = next;
    setStatus(next);
    if (next !== 'loading') {
      settledWaiters.current.splice(0).forEach((resolve) => resolve());
    }
  }, []);

  const getIdToken = useCallback(async () => {
    if (statusRef.current === 'loading') {
      await new Promise<void>((resolve) => {
        settledWaiters.current.push(resolve);
        window.setTimeout(resolve, SETTLE_TIMEOUT_MS);
      });
    }
    const user = userRef.current;
    if (!user || (statusRef.current !== 'signed_in' && statusRef.current !== 'needs_registration')) return null;
    return user.getIdToken();
  }, []);

  // Registered during render (not in an effect) because child effects such as checkout's first
  // request run before this provider's effects; they must already wait for the account session.
  if (typeof window !== 'undefined') setAccountTokenProvider(getIdToken);
  useEffect(() => () => setAccountTokenProvider(null), []);

  const loadProfile = useCallback(async (user: User) => {
    const token = await user.getIdToken();
    const result = await accountFetch<{
      customer_id: string;
      profile: { full_name: string; phone: string; avatar_url: string | null } | null;
      default_address: DefaultAddress | null;
      needs_registration: boolean;
    }>(token, '/me/profile');
    setProfile({
      id: result.customer_id,
      full_name: result.profile?.full_name || user.displayName,
      phone: result.profile?.phone || user.phoneNumber,
      email: user.email,
      avatar_url: result.profile?.avatar_url ?? user.photoURL,
    });
    setDefaultAddress(result.default_address);
    return result.needs_registration;
  }, []);

  /** Runs once per Firebase user: link the account, share the session, merge guest data, load the profile. */
  const establish = useCallback(async (user: User) => {
    let token = await user.getIdToken();
    const bootstrap = await accountFetch<{ customer_id: string; requires_token_refresh: boolean }>(token, '/auth/firebase/bootstrap', { body: {} });
    if (bootstrap.requires_token_refresh) token = await user.getIdToken(true);

    if (freshSignIn.current) {
      freshSignIn.current = false;
      void fetch('/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id_token: token }) })
        .catch((error: unknown) => console.error('Could not share the session with other Saplaya pages:', error));
    }

    const guestToken = await peekGuestToken();
    if (guestToken) {
      try {
        await accountFetch(token, '/me/merge-guest', { body: { guest_token: guestToken } });
        await forgetGuestSession();
      } catch (error) {
        console.error('Guest orders could not be moved to this account yet:', error instanceof Error ? error.message : error);
      }
    }
    return loadProfile(user);
  }, [loadProfile]);

  useEffect(() => {
    if (!available) {
      updateStatus('guest');
      return;
    }
    if (!firebaseWanted && !hasSignedInHint() && !redirectPending()) {
      updateStatus('guest');
      return;
    }
    let active = true;
    let unsubscribe: (() => void) | undefined;
    let triedHandoff = false;
    updateStatus('loading');
    void (async () => {
      try {
        const auth = await getFirebaseAuth();
        const mod = await import('firebase/auth');
        if (redirectPending()) {
          try {
            const result = await mod.getRedirectResult(auth);
            if (result?.user) freshSignIn.current = true;
          } finally {
            window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
          }
        }
        unsubscribe = mod.onAuthStateChanged(auth, (user) => {
          if (!active) return;
          userRef.current = user;
          if (!user) {
            setProfile(null);
            if (!triedHandoff && hasSignedInHint()) {
              triedHandoff = true;
              void fetch('/api/session/handoff', { method: 'POST' })
                .then((response) => response.json() as Promise<{ custom_token: string | null }>)
                .then(async ({ custom_token }) => {
                  if (custom_token) await mod.signInWithCustomToken(auth, custom_token);
                  else if (active) updateStatus('guest');
                })
                .catch(() => { if (active) updateStatus('guest'); });
              return;
            }
            updateStatus('guest');
            return;
          }
          void establish(user).then((needs) => {
            if (!active) return;
            updateStatus(needs ? 'needs_registration' : 'signed_in');
            if (needs) {
              setAuthReason(null);
              setAuthOpen(true);
            }
          }).catch((error: unknown) => {
            console.error('Could not finish signing in:', error instanceof Error ? error.message : error);
            if (active) updateStatus('guest');
          });
        });
      } catch (error) {
        console.error('Customer sign-in is unavailable; continuing as guest.', error);
        if (active) updateStatus('guest');
      }
    })();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [available, firebaseWanted, establish, updateStatus]);

  const openAuth = useCallback((reason?: string) => {
    setAuthReason(reason ?? null);
    setAuthOpen(true);
    if (available) setFirebaseWanted(true);
  }, [available]);
  const closeAuth = useCallback(() => setAuthOpen(false), []);

  const signInWithGoogle = useCallback(async () => {
    const auth = await getFirebaseAuth();
    const mod = await import('firebase/auth');
    const provider = new mod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    freshSignIn.current = true;
    if (preferRedirect()) {
      window.sessionStorage.setItem(REDIRECT_PENDING_KEY, '1');
      await mod.signInWithRedirect(auth, provider);
      return;
    }
    try {
      await mod.signInWithPopup(auth, provider);
    } catch (error) {
      freshSignIn.current = false;
      throw error;
    }
  }, []);

  const sendSmsCode = useCallback(async (phone: string, recaptchaContainerId: string) => {
    const auth = await getFirebaseAuth();
    const mod = await import('firebase/auth');
    const verifier = new mod.RecaptchaVerifier(auth, recaptchaContainerId, { size: 'invisible' });
    try {
      confirmation.current = await mod.signInWithPhoneNumber(auth, phone, verifier);
    } catch (error) {
      verifier.clear();
      throw error;
    }
  }, []);

  const verifySmsCode = useCallback(async (code: string) => {
    if (!confirmation.current) throw new Error('Request a new SMS code first.');
    freshSignIn.current = true;
    try {
      await confirmation.current.confirm(code);
      confirmation.current = null;
    } catch (error) {
      freshSignIn.current = false;
      throw error;
    }
  }, []);

  const saveRegistration = useCallback(async (input: RegistrationInput) => {
    const user = userRef.current;
    if (!user) throw new Error('Log in first.');
    await accountFetch(await user.getIdToken(), '/me/profile', { method: 'PUT', body: input });
    const needs = await loadProfile(user);
    updateStatus(needs ? 'needs_registration' : 'signed_in');
  }, [loadProfile, updateStatus]);

  const uploadAvatar = useCallback(async (file: File) => {
    const user = userRef.current;
    if (!user) throw new Error('Log in first.');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP photo.');
    if (file.size > 10 * 1024 * 1024) throw new Error('Choose a photo smaller than 10 MB.');
    const upload = await accountFetch<{ path: string; token: string; public_url: string }>(await user.getIdToken(), '/me/avatar-upload', { body: { content_type: file.type } });
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
    if (!supabaseUrl) throw new Error('Photo uploads are not configured.');
    const response = await fetch(`${supabaseUrl}/storage/v1/object/upload/sign/customer-avatars/${upload.path}?token=${encodeURIComponent(upload.token)}`, {
      method: 'PUT',
      headers: { 'Content-Type': file.type, 'x-upsert': 'false' },
      body: file,
    });
    if (!response.ok) throw new Error('Could not upload your photo.');
    return upload.public_url;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await fetch('/api/session', { method: 'DELETE' });
    } catch (error) {
      console.error('Could not clear the shared session:', error);
    }
    if (available && userRef.current) {
      const auth = await getFirebaseAuth();
      const mod = await import('firebase/auth');
      await mod.signOut(auth);
    }
    userRef.current = null;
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
