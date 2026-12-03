'use client';

import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? 'saplaya-v1',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
};

/** Customer accounts on the web stay off until the Firebase web app is configured. */
export function firebaseWebConfigured() {
  return Boolean(config.apiKey && config.appId && config.authDomain);
}

let appPromise: Promise<FirebaseApp> | null = null;
let authPromise: Promise<Auth> | null = null;

export function getFirebaseApp() {
  appPromise ??= import('firebase/app').then(({ getApps, initializeApp }) => getApps()[0] ?? initializeApp(config));
  return appPromise;
}

/** Lazily loads Firebase Auth so the landing page does not pay for it up front. */
export function getFirebaseAuth() {
  authPromise ??= Promise.all([getFirebaseApp(), import('firebase/auth')]).then(([app, mod]) =>
    mod.initializeAuth(app, {
      persistence: [mod.indexedDBLocalPersistence, mod.browserLocalPersistence],
      popupRedirectResolver: mod.browserPopupRedirectResolver,
    }));
  return authPromise;
}

/** Phones and small screens use redirect sign-in; popups are often blocked there. */
export function preferRedirect() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(max-width: 768px)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}
