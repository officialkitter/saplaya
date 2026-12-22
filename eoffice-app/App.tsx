import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';

/** The eOffice in its own app: the live office, full screen, with phone calls and messages handed to the phone. */
const OFFICE = 'https://www.saplaya.org/e-office';
const OWN_HOSTS = ['www.saplaya.org', 'saplaya.org'];
/** Sign-in pages the office may pass through. Everything else opens outside the app. */
const SIGN_IN_HOSTS = [/\.supabase\.co$/, /^accounts\.google\.com$/];

const GREEN = '#1B5E20';
const PAPER = '#FAF8F1';
const INK = '#13201A';

SplashScreen.preventAutoHideAsync().catch(() => {});

function stays(url: string) {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol === 'about:' || protocol === 'blob:' || protocol === 'data:') return true;
    if (protocol !== 'https:') return false;
    return OWN_HOSTS.includes(hostname) || SIGN_IN_HOSTS.some((pattern) => pattern.test(hostname));
  } catch {
    return false;
  }
}

function Offline({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.offline}>
      <Image source={require('./assets/icon.png')} style={styles.logo} />
      <Text style={styles.offlineTitle}>The office could not open</Text>
      <Text style={styles.offlineText}>Open it once with internet and it will work offline after that.</Text>
      <Pressable onPress={onRetry} style={styles.retry} accessibilityRole="button">
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  );
}

// Show new-order alerts even while the office is on screen.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** The office page asks for a phone notification when a new order arrives. */
async function notify(title: string, body: string, tab: string) {
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') return;
  await Notifications.scheduleNotificationAsync({
    content: { title: title.slice(0, 80), body: body.slice(0, 240), data: { tab }, sound: 'default' },
    trigger: { channelId: 'orders' } as Notifications.NotificationTriggerInput,
  });
}

function Office() {
  const web = useRef<WebView>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const [key, setKey] = useState(0);
  // With no signal, open the copy saved on the phone (the office keeps its own data offline too).
  const [fromCache, setFromCache] = useState(false);

  // Ask for location once so the office can open the nearest mall.
  useEffect(() => { Location.requestForegroundPermissionsAsync().catch(() => {}); }, []);

  // New orders: a loud channel, permission once, and a tap opens the right tab.
  const [startUrl, setStartUrl] = useState(OFFICE);
  useEffect(() => {
    Notifications.setNotificationChannelAsync('orders', {
      name: 'New orders', importance: Notifications.AndroidImportance.HIGH, vibrationPattern: [0, 220, 120, 220], lightColor: '#FFD54F',
    }).catch(() => {});
    Notifications.requestPermissionsAsync().catch(() => {});
    const open = (tab: unknown) => {
      const target = `${OFFICE}?tab=${typeof tab === 'string' && /^[a-z]+$/.test(tab) ? tab : 'quotes'}`;
      if (web.current) web.current.injectJavaScript(`window.location.href = ${JSON.stringify(target)}; true;`);
      else setStartUrl(target);
    };
    const last = Notifications.getLastNotificationResponse();
    if (last) open(last.notification.request.content.data?.tab);
    const sub = Notifications.addNotificationResponseReceivedListener((response) => open(response.notification.request.content.data?.tab));
    return () => sub.remove();
  }, []);

  const onMessage = useCallback((event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data) as { type?: string; title?: unknown; body?: unknown; tab?: unknown; text?: unknown };
      // Daily reports and other text: the phone's own share sheet (WhatsApp groups, email, Drive...).
      if (message.type === 'share' && typeof message.text === 'string' && message.text.trim()) {
        Share.share({ message: message.text.slice(0, 20000), title: typeof message.title === 'string' ? message.title.slice(0, 120) : 'Saplaya' }).catch(() => {});
        return;
      }
      if (message.type === 'notify' && typeof message.title === 'string' && typeof message.body === 'string') {
        notify(message.title, message.body, typeof message.tab === 'string' ? message.tab : 'quotes').catch(() => {});
      }
    } catch {
      // Not ours; ignore.
    }
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack) { web.current?.goBack(); return true; }
      return false;
    });
    return () => sub.remove();
  }, [canGoBack]);

  const onRequest = useCallback((request: ShouldStartLoadRequest) => {
    // Maps and other frames inside the office page load in place; only whole-page moves are checked.
    if (request.isTopFrame === false) return true;
    if (stays(request.url)) return true;
    // Calls, SMS, WhatsApp, email and outside pages go to the phone's own apps.
    Linking.openURL(request.url).catch(() => {});
    return false;
  }, []);

  const retry = () => { setFailed(false); setFromCache(false); setKey((value) => value + 1); };
  const loadFailed = () => {
    if (!fromCache) { setFromCache(true); setKey((value) => value + 1); return; }
    setFailed(true);
    SplashScreen.hideAsync().catch(() => {});
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <StatusBar style="dark" />
      {progress > 0 && progress < 1 && <View style={[styles.bar, { width: `${Math.round(progress * 100)}%` }]} />}
      {fromCache && !failed && (
        <Pressable onPress={retry} style={styles.offlineBar} accessibilityRole="button">
          <Text style={styles.offlineBarText}>Offline · saved copy · tap to refresh</Text>
        </Pressable>
      )}
      {failed ? <Offline onRetry={retry} /> : (
        <WebView
          key={key}
          ref={web}
          source={{ uri: startUrl }}
          onMessage={onMessage}
          style={styles.web}
          applicationNameForUserAgent="SaplayaEOfficeApp/1.3"
          originWhitelist={['https://*', 'about:*', 'blob:*', 'data:*', 'tel:*', 'sms:*', 'mailto:*', 'whatsapp:*', 'intent:*']}
          onShouldStartLoadWithRequest={onRequest}
          onNavigationStateChange={(state: WebViewNavigation) => setCanGoBack(state.canGoBack)}
          onLoadProgress={({ nativeEvent }) => setProgress(nativeEvent.progress)}
          onLoadEnd={() => { SplashScreen.hideAsync().catch(() => {}); }}
          onError={loadFailed}
          onHttpError={({ nativeEvent }) => { if (nativeEvent.statusCode >= 500 && nativeEvent.url.startsWith(OFFICE)) setFailed(true); }}
          onRenderProcessGone={() => retry()}
          onContentProcessDidTerminate={() => web.current?.reload()}
          renderLoading={() => <View style={styles.loading}><ActivityIndicator color={GREEN} size="large" /></View>}
          startInLoadingState
          javaScriptEnabled
          domStorageEnabled
          cacheEnabled
          cacheMode={fromCache ? 'LOAD_CACHE_ELSE_NETWORK' : 'LOAD_DEFAULT'}
          geolocationEnabled
          pullToRefreshEnabled
          allowsBackForwardNavigationGestures
          setSupportMultipleWindows={false}
          javaScriptCanOpenWindowsAutomatically={false}
          allowFileAccess={false}
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          mixedContentMode="never"
          thirdPartyCookiesEnabled={false}
          webviewDebuggingEnabled={false}
          textZoom={100}
          overScrollMode="never"
        />
      )}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Office />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: PAPER },
  web: { flex: 1, backgroundColor: PAPER },
  offlineBar: { backgroundColor: INK, paddingVertical: 6, alignItems: 'center' },
  offlineBarText: { color: '#FFD54F', fontSize: 13, fontWeight: '700' },
  bar: { position: 'absolute', top: 0, left: 0, height: 3, backgroundColor: GREEN, zIndex: 2 },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: PAPER },
  offline: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, backgroundColor: PAPER },
  logo: { width: 84, height: 84, borderRadius: 42, marginBottom: 20 },
  offlineTitle: { fontSize: 24, fontWeight: '800', color: INK, textAlign: 'center' },
  offlineText: { fontSize: 16, lineHeight: 23, color: '#3D4A42', textAlign: 'center', marginTop: 10, maxWidth: 340 },
  retry: { marginTop: 24, minHeight: 52, paddingHorizontal: 28, borderRadius: 16, backgroundColor: '#2E7D32', alignItems: 'center', justifyContent: 'center' },
  retryText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
});
