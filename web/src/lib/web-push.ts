'use client';

import { accountRequest } from './account-api';
import { firebaseWebConfigured, getFirebaseApp } from './firebase-web';

const TOKEN_KEY = 'saplaya.push.token';
export const PUSH_WORKER_PATH = '/firebase-messaging-sw.js';

export type WebPushState = 'unsupported' | 'default' | 'denied' | 'granted' | 'enabled';

const vapidKey = () => process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;

/** Browser push needs a configured Firebase web app, a VAPID key and the Push API. */
export function webPushSupported() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    firebaseWebConfigured()
    && vapidKey()
    && process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window,
  );
}

export function webPushState(): WebPushState {
  if (!webPushSupported()) return 'unsupported';
  if (Notification.permission === 'granted' && localStorage.getItem(TOKEN_KEY)) return 'enabled';
  return Notification.permission;
}

/** Asks permission, registers the worker and saves this browser's token on the account. */
export async function enableWebPush(getIdToken: () => Promise<string | null>): Promise<WebPushState> {
  if (!webPushSupported()) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission;
  const [app, messagingModule] = await Promise.all([getFirebaseApp(), import('firebase/messaging')]);
  if (!(await messagingModule.isSupported())) return 'unsupported';
  const registration = await navigator.serviceWorker.register(PUSH_WORKER_PATH, { scope: '/' });
  const token = await messagingModule.getToken(messagingModule.getMessaging(app), {
    vapidKey: vapidKey(),
    serviceWorkerRegistration: registration,
  });
  if (!token) throw new Error('This browser did not provide a notification token.');
  const idToken = await getIdToken();
  if (!idToken) throw new Error('Log in to turn on notifications.');
  await accountRequest(idToken, '/devices/push-token', { body: { token, platform: 'web' } });
  localStorage.setItem(TOKEN_KEY, token);
  return 'enabled';
}

/** Stops push on this browser. The server drops the token on its next failed send. */
export async function disableWebPush(): Promise<WebPushState> {
  if (!webPushSupported()) return 'unsupported';
  try {
    const [app, messagingModule] = await Promise.all([getFirebaseApp(), import('firebase/messaging')]);
    if (await messagingModule.isSupported()) await messagingModule.deleteToken(messagingModule.getMessaging(app));
  } catch (error) {
    console.error('Could not remove the notification token:', error instanceof Error ? error.message : error);
  }
  localStorage.removeItem(TOKEN_KEY);
  return Notification.permission;
}
