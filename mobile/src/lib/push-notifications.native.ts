import { Alert, PermissionsAndroid, Platform } from 'react-native';
import {
  AuthorizationStatus,
  getMessaging,
  getToken,
  onMessage,
  onTokenRefresh,
  requestPermission,
} from '@react-native-firebase/messaging';
import { registerPushToken } from './api';

export async function registerPushNotifications(): Promise<() => void> {
  const currentMessaging = getMessaging();
  // Android 13+ blocks notifications until the person allows them; Firebase does not ask on Android.
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    if (granted !== PermissionsAndroid.RESULTS.GRANTED) return () => undefined;
  }
  const authorization = await requestPermission(currentMessaging);
  const isAuthorized = authorization === AuthorizationStatus.AUTHORIZED
    || authorization === AuthorizationStatus.PROVISIONAL;
  if (!isAuthorized) return () => undefined;

  const token = await getToken(currentMessaging);
  const platform = Platform.OS;
  if (platform !== 'android' && platform !== 'ios') return () => undefined;
  await registerPushToken(token, platform);

  const unsubscribeMessage = onMessage(currentMessaging, async (message) => {
    const title = message.notification?.title;
    const body = message.notification?.body;
    if (title || body) Alert.alert(title ?? 'Saplaya', body ?? 'Your order has an update.');
  });
  const unsubscribeToken = onTokenRefresh(currentMessaging, async (updatedToken) => {
    try {
      await registerPushToken(updatedToken, platform);
    } catch (error) {
      console.error('Could not refresh the order notification token:', error);
    }
  });
  return () => {
    unsubscribeMessage();
    unsubscribeToken();
  };
}
