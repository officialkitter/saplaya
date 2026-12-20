import { userFacingMessage } from '../lib/user-facing-error';
import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from '../lib/feel';
import { Image } from 'expo-image';
import { AnimatePresence } from 'moti/build/core';
import { View as MotiView } from 'moti/build/components/view';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import GoogleMark from '../components/GoogleMark';
import BrandMark from '../components/BrandMark';
import { useAccount } from '../store/AccountContext';
import { useStore } from '../store/StoreContext';
import { useOnline } from '../lib/offline';
import { colors, volumeTheme } from '../theme';

const PHOTOS = [
  'https://images.unsplash.com/photo-1540420773420-3366772f4999?auto=format&fit=crop&w=500&q=70',
  'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=600&q=72',
  'https://images.unsplash.com/photo-1518843875459-f738682238a6?auto=format&fit=crop&w=500&q=70',
];

/** Sign in, create an account, or shop as a guest. Google first, email one tap away. */
export default function AuthenticationScreen({ navigation }: any) {
  const { signIn, register, signInWithProvider, continueAsGuest, requestPasswordReset } = useAccount();
  const { mode } = useStore();
  const online = useOnline();
  const theme = volumeTheme(mode);
  const [creating, setCreating] = useState(false);
  const [useEmail, setUseEmail] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [segmentWidth, setSegmentWidth] = useState(0);
  const slide = useSharedValue(0);

  useEffect(() => { slide.value = withSpring(creating ? 1 : 0, { damping: 16, stiffness: 190 }); }, [creating, slide]);
  const indicator = useAnimatedStyle(() => ({ transform: [{ translateX: slide.value * (segmentWidth / 2) }] }));

  const finish = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    navigation.reset({ index: 0, routes: [{ name: 'Tabs' }] });
  };
  const requireTerms = () => {
    if (acceptedTerms) return true;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    Alert.alert('One more step', 'Turn on the switch to accept the Terms and Privacy Policy.');
    return false;
  };
  const requireSignal = () => {
    if (online) return true;
    Alert.alert('You are offline', 'Connect to the internet to sign in. You can keep browsing in the meantime.');
    return false;
  };
  const friendlyError = (error: unknown, provider?: 'google' | 'apple') => {
    const message = userFacingMessage(error, '');
    if (provider === 'google' && /access_denied|user_cancelled|user canceled/i.test(message)) {
      return 'Google sign-in was cancelled. You can try again whenever you are ready.';
    }
    if (provider === 'google' && /already registered|identity.*already|account.*exists/i.test(message)) {
      return 'An account already uses this email. Sign in with that account’s original method, or contact support to connect Google sign-in.';
    }
    if (/unsupported provider|operation-not-allowed|provider is disabled|provider.*not enabled/i.test(message)) {
      if (provider) return `${provider === 'google' ? 'Google' : 'Apple'} sign-in is not configured yet. Try email or phone sign-in.`;
      return 'This sign-in option is not available right now. Try another sign-in method.';
    }
    if (/redirect.*(not allowed|invalid)|redirect_uri_not_allowed/i.test(message)) {
      return 'Sign-in could not return to Saplaya. Please try again later.';
    }
    if (/anonymous_provider_disabled|anonymous.*disabled|anonymous sign-ins are disabled/i.test(message)) {
      return 'We could not start guest access. Try again, or sign in to your account.';
    }
    if (!provider && /invalid-credential|wrong-password|user-not-found/i.test(message)) {
      return 'Those sign-in details do not match an account. Check them and try again.';
    }
    if (/too-many-requests|quota-exceeded|resource-exhausted/i.test(message)) {
      return 'Please wait a little before trying again.';
    }
    if (provider === 'google' && /network|fetch|timeout|connection/i.test(message)) {
      return 'We could not reach Google sign-in. Check your internet connection and try again.';
    }
    if (provider === 'google') {
      if (/code verifier|pkce|exchange.*code/i.test(message)) {
        return 'Google returned to Saplaya, but the secure sign-in could not be completed. Update the app and try again.';
      }
      if (/email.*(already|registered)|user.*already/i.test(message)) {
        return 'That Google email already has a Saplaya account. Sign in with its original method first; verified matching emails are linked automatically.';
      }
      if (message) return `Google sign-in failed: ${message}`;
      return 'Google could not complete sign-in. Check that you selected the right Google account and try again. New Google accounts are created automatically.';
    }
    return 'Please check your details and try again.';
  };


  const submit = async () => {
    if (!requireSignal() || (creating && !requireTerms())) return;
    if (!email.trim() || !password) {
      Alert.alert('Missing details', 'Enter your email and password.');
      return;
    }
    if (creating && !name.trim()) {
      Alert.alert('Add your name', 'Enter the name to show on your account.');
      return;
    }
    setBusy('email');
    try {
      if (creating) {
        const confirmationRequired = await register(email.trim(), password, name);
        if (confirmationRequired) {
          Alert.alert('Check your email', 'Open the link we sent to finish creating your account.');
          return;
        }
      } else {
        await signIn(email.trim(), password);
      }
      finish();
    } catch (error) {
      Alert.alert(creating ? 'Could not create account' : 'Could not sign in', friendlyError(error));
    } finally {
      setBusy(null);
    }
  };

  const submitSocial = async (provider: 'google' | 'apple') => {
    if (!requireSignal() || !requireTerms()) return;
    setBusy(provider);
    try {
      if (await signInWithProvider(provider)) finish();
    } catch (error) {
      Alert.alert(`Could not sign in with ${provider === 'google' ? 'Google' : 'Apple'}`, friendlyError(error, provider));
    } finally {
      setBusy(null);
    }
  };

  const resetPassword = async () => {
    if (!requireSignal()) return;
    if (!email.trim()) {
      Alert.alert('Enter your email', 'Add the email linked to your account first.');
      return;
    }
    setBusy('reset');
    try {
      await requestPasswordReset(email.trim());
      Alert.alert('Check your email', 'We sent a secure link to reset your password.');
    } catch (error) {
      Alert.alert('Could not send reset link', friendlyError(error));
    } finally {
      setBusy(null);
    }
  };

  const guest = async () => {
    if (!requireTerms()) return;
    setBusy('guest');
    try {
      await continueAsGuest();
      finish();
    } catch (error) {
      Alert.alert('Could not continue as guest', friendlyError(error));
    } finally {
      setBusy(null);
    }
  };

  const openLegal = () => navigation.navigate('AccountDetail', { section: 'legal' });
  const choose = (value: boolean) => { if (value !== creating) { Haptics.selectionAsync().catch(() => {}); setCreating(value); } };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {navigation.canGoBack() && (
            <Pressable onPress={() => navigation.goBack()} style={styles.close} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}>
              <Ionicons name="close" size={22} color={colors.ink} />
            </Pressable>
          )}

          <View style={styles.fan}>
            {PHOTOS.map((uri, index) => (
              <MotiView
                key={uri}
                from={{ opacity: 0, translateY: 30, rotate: '0deg' }}
                animate={{ opacity: 1, translateY: index === 1 ? 0 : 14, rotate: `${(index - 1) * 9}deg` }}
                transition={{ type: 'spring', damping: 14, stiffness: 120, delay: 120 + index * 110 }}
                style={[styles.photo, index === 1 ? styles.photoMain : styles.photoSide, { zIndex: index === 1 ? 2 : 1, marginHorizontal: index === 1 ? -18 : 0 }]}
              >
                <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} cachePolicy="memory-disk" />
              </MotiView>
            ))}
            <MotiView from={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', damping: 9, stiffness: 160, delay: 520 }} style={styles.badge}>
              <BrandMark size={44} />
            </MotiView>
          </View>

          <Text style={styles.heading}>{creating ? 'Join Saplaya' : 'Welcome to Saplaya'}</Text>
          <Text style={styles.motto}>You order, We deliver</Text>

          <View style={styles.segment} onLayout={(event) => setSegmentWidth(event.nativeEvent.layout.width - 8)}>
            <Animated.View style={[styles.segmentPill, { width: segmentWidth / 2 }, indicator]} />
            {[false, true].map((value) => (
              <Pressable key={String(value)} onPress={() => choose(value)} style={styles.segmentItem} accessibilityRole="tab" accessibilityState={{ selected: creating === value }}>
                <Text style={[styles.segmentText, creating === value && { color: theme.accent }]}>{value ? 'Create account' : 'Sign in'}</Text>
              </Pressable>
            ))}
          </View>

          <Pressable style={[styles.google, busy === 'google' && styles.dim]} onPress={() => void submitSocial('google')} disabled={!!busy} accessibilityRole="button">
            <GoogleMark size={22} />
            <Text style={styles.googleText}>{busy === 'google' ? 'Opening Google…' : 'Continue with Google'}</Text>
          </Pressable>
          {Platform.OS === 'ios' && (
            <Pressable style={[styles.apple, busy === 'apple' && styles.dim]} onPress={() => void submitSocial('apple')} disabled={!!busy} accessibilityRole="button">
              <Ionicons name="logo-apple" size={21} color={colors.white} />
              <Text style={styles.appleText}>Continue with Apple</Text>
            </Pressable>
          )}

          <Pressable onPress={() => setUseEmail((value) => !value)} style={styles.emailToggle} accessibilityRole="button" accessibilityState={{ expanded: useEmail }}>
            <View style={styles.orLine} />
            <Text style={styles.orText}>{useEmail ? 'Hide email' : 'Use email instead'}</Text>
            <Ionicons name={useEmail ? 'chevron-up' : 'chevron-down'} size={14} color={colors.muted} />
            <View style={styles.orLine} />
          </Pressable>

          <AnimatePresence>
            {useEmail && (
              <MotiView key="email" from={{ opacity: 0, translateY: -10 }} animate={{ opacity: 1, translateY: 0 }} exit={{ opacity: 0, translateY: -10 }} transition={{ type: 'timing', duration: 240 }}>
                {creating && <Field icon="person-outline" value={name} onChangeText={setName} autoComplete="name" placeholder="Full name" />}
                <Field icon="mail-outline" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="Email" />
                <Field icon="lock-closed-outline" value={password} onChangeText={setPassword} secureTextEntry autoComplete={creating ? 'new-password' : 'current-password'} placeholder="Password" />
                {!creating && (
                  <Pressable style={styles.forgot} onPress={() => void resetPassword()} disabled={!!busy}>
                    <Text style={[styles.link, { color: theme.accent }]}>Forgot password?</Text>
                  </Pressable>
                )}
                <Pressable style={[styles.primary, { backgroundColor: theme.button }, !!busy && styles.dim]} onPress={() => void submit()} disabled={!!busy} accessibilityRole="button">
                  <Text style={[styles.primaryText, { color: theme.buttonText }]}>{busy === 'email' ? 'Please wait…' : creating ? 'Create account' : 'Sign in'}</Text>
                  {busy !== 'email' && <Ionicons name="arrow-forward" size={18} color={theme.buttonText} />}
                </Pressable>
              </MotiView>
            )}
          </AnimatePresence>

          <View style={styles.terms}>
            <Switch
              value={acceptedTerms}
              onValueChange={(value) => { Haptics.selectionAsync().catch(() => {}); setAcceptedTerms(value); }}
              trackColor={{ false: '#D9E2D6', true: theme.button }}
              thumbColor={colors.white}
              accessibilityLabel="I agree to the Terms and Privacy Policy"
            />
            <Text style={styles.termsText}>I agree to the <Text style={[styles.link, { color: theme.accent }]} onPress={openLegal}>Terms & Privacy Policy</Text></Text>
          </View>

          <Pressable style={styles.guest} onPress={() => void guest()} disabled={!!busy} accessibilityRole="button">
            <Text style={[styles.guestText, { color: theme.accent }]}>{busy === 'guest' ? 'Opening the market…' : 'Continue as guest'}</Text>
            <Ionicons name="arrow-forward" size={16} color={theme.accent} />
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({ icon, ...props }: { icon: keyof typeof Ionicons.glyphMap } & React.ComponentProps<typeof TextInput>) {
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const isPassword = Boolean(props.secureTextEntry);
  return (
    <View style={[styles.field, focused && styles.fieldFocused]}>
      <Ionicons name={icon} size={19} color={focused ? colors.green : colors.muted} />
      <TextInput
        {...props}
        secureTextEntry={isPassword && !visible}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.input}
        placeholderTextColor="#8C988D"
      />
      {isPassword && (
        <Pressable onPress={() => setVisible((value) => !value)} hitSlop={10} accessibilityRole="button" accessibilityLabel={visible ? 'Hide password' : 'Show password'}>
          <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.muted} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: colors.cream },
  content: { paddingHorizontal: 22, paddingTop: 6, paddingBottom: 28 },
  close: { alignSelf: 'flex-end', width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.9)' },
  fan: { height: 214, marginTop: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  photo: { borderRadius: 26, overflow: 'hidden', borderWidth: 5, borderColor: colors.white, backgroundColor: colors.line, shadowColor: '#1B4D22', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  photoMain: { width: 150, height: 190 },
  photoSide: { width: 112, height: 148 },
  badge: { position: 'absolute', bottom: -6, zIndex: 3, padding: 5, borderRadius: 18, backgroundColor: colors.white, shadowColor: '#1B4D22', shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  heading: { marginTop: 26, textAlign: 'center', color: colors.ink, fontSize: 28, fontWeight: '900', letterSpacing: -0.7 },
  motto: { marginTop: 4, textAlign: 'center', color: colors.muted, fontSize: 15, fontWeight: '600' },
  segment: { marginTop: 22, height: 50, padding: 4, borderRadius: 25, backgroundColor: '#EAF1E7', flexDirection: 'row' },
  segmentPill: { position: 'absolute', top: 4, left: 4, bottom: 4, borderRadius: 21, backgroundColor: colors.white, shadowColor: '#1B4D22', shadowOpacity: 0.1, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  segmentItem: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  segmentText: { color: colors.muted, fontWeight: '900', fontSize: 14 },
  google: { marginTop: 18, height: 56, borderRadius: 28, backgroundColor: colors.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, borderWidth: 1, borderColor: colors.line, shadowColor: '#1B4D22', shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  googleText: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  apple: { marginTop: 10, height: 56, borderRadius: 28, backgroundColor: '#111111', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  appleText: { color: colors.white, fontSize: 16, fontWeight: '800' },
  emailToggle: { marginTop: 18, marginBottom: 12, minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 8 },
  orLine: { flex: 1, height: 1, backgroundColor: colors.line },
  orText: { color: colors.muted, fontSize: 13, fontWeight: '800' },
  field: { minHeight: 54, marginBottom: 10, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white, flexDirection: 'row', alignItems: 'center', gap: 10 },
  fieldFocused: { borderColor: colors.green },
  input: { flex: 1, minHeight: 50, color: colors.ink, fontSize: 16 },
  forgot: { alignSelf: 'flex-end', paddingVertical: 6, marginBottom: 4 },
  link: { fontWeight: '900' },
  primary: { height: 54, marginTop: 4, borderRadius: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  primaryText: { fontWeight: '900', fontSize: 16 },
  dim: { opacity: 0.6 },
  terms: { marginTop: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  termsText: { flex: 1, color: colors.muted, fontSize: 13, lineHeight: 18 },
  guest: { marginTop: 14, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  guestText: { fontSize: 15, fontWeight: '900' },
});
