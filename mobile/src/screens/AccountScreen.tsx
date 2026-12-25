import React from 'react';
import { Image, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import * as StoreReview from 'expo-store-review';
import * as Haptics from '../lib/feel';
import { setPref, usePrefs } from '../lib/prefs';
import { forgetAllCopies } from '../lib/offline';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import { View as MotiView } from 'moti/build/components/view';
import ScreenHeader from '../components/ScreenHeader';
import { useAccount } from '../store/AccountContext';
import { useStore } from '../store/StoreContext';
import { colors, glass, radius, shadow, volumeTheme } from '../theme';

const sections = [
  { key: 'profile', title: 'Personal details', subtitle: 'Your name, phone and profile photo', icon: 'person-outline' as const },
  { key: 'security', title: 'Password & security', subtitle: 'Change your account password', icon: 'lock-closed-outline' as const },
  { key: 'addresses', title: 'Saved addresses', subtitle: 'Choose where your fresh order goes', icon: 'location-outline' as const },
  { key: 'payments', title: 'Payment methods', subtitle: 'Secure online and delivery options', icon: 'card-outline' as const },
  { key: 'supplier', title: 'Become a supplier', subtitle: 'Register your farm with Saplaya', icon: 'storefront-outline' as const },
  { key: 'help', title: 'Help center', subtitle: 'FAQs and customer support', icon: 'help-circle-outline' as const },
  { key: 'legal', title: 'Terms & privacy', subtitle: 'How Saplaya protects your information', icon: 'shield-checkmark-outline' as const },
  { key: 'about', title: 'About Saplaya', subtitle: 'Farm to door and Market to door', icon: 'information-circle-outline' as const },
];

export default function AccountScreen({ navigation }: any) {
  const { user, isSignedIn, profile } = useAccount();
  const { mode, baseMode, setMode } = useStore();
  const theme = volumeTheme(mode);
  const prefs = usePrefs();

  const rate = async () => {
    Haptics.selectionAsync().catch(() => {});
    try {
      if (await StoreReview.isAvailableAsync()) { await StoreReview.requestReview(); return; }
    } catch { /* fall through to the store page */ }
    Linking.openURL('market://details?id=com.saplaya.app&showAllReviews=true')
      .catch(() => Linking.openURL('https://play.google.com/store/apps/details?id=com.saplaya.app&showAllReviews=true'));
  };
  const toggles = [
    { key: 'wholesale', title: 'Wholesale prices', subtitle: 'Bulk prices across the market', icon: 'cube-outline' as const, value: baseMode === 'wholesale',
      set: (on: boolean) => setMode(on ? 'wholesale' : 'retail') },
    { key: 'haptics', title: 'Vibration', subtitle: 'A gentle tap when you act', icon: 'pulse-outline' as const, value: prefs.haptics,
      set: (on: boolean) => setPref('haptics', on) },
    { key: 'offline', title: 'Keep pages for offline', subtitle: 'Browse the market with no signal', icon: 'cloud-download-outline' as const, value: prefs.offline,
      set: (on: boolean) => { setPref('offline', on); if (!on) void forgetAllCopies(); } },
  ];

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={['top']}>
      <ScreenHeader title="Your account" onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <MotiView from={{ opacity: 0, translateY: 12 }} animate={{ opacity: 1, translateY: 0 }} transition={{ type: 'timing', duration: 260 }}>
          <View style={[styles.identity, shadow]}>
            {profile.avatarUrl ? (
              <Image source={{ uri: profile.avatarUrl }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatarFallback, { backgroundColor: theme.soft }]}><Icon name="person" size={30} color={theme.icon} /></View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{profile.fullName || (isSignedIn ? 'Welcome to Saplaya' : 'Welcome, shopper')}</Text>
              <Text style={styles.email}>{isSignedIn ? user?.email : 'Create an account to save your details'}</Text>
            </View>
          </View>
        </MotiView>

        <Pressable style={[styles.orderShortcut, { backgroundColor: theme.soft }]} onPress={() => navigation.navigate('Tabs', { screen: 'Tracking' })}>
          <View style={styles.shortcutIcon}><Icon name="receipt-outline" size={22} color={theme.icon} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>My orders</Text>
            <Text style={styles.rowSubtitle}>{isSignedIn ? 'Track deliveries and view your order history' : 'Track a delivery in this session'}</Text>
          </View>
          <Icon name="chevron-forward" size={20} color={colors.muted} />
        </Pressable>

        <Text style={styles.sectionTitle}>Preferences</Text>
        <View style={styles.menu}>
          {toggles.map((item, index) => (
            <MotiView key={item.key} from={{ opacity: 0, translateX: -10 }} animate={{ opacity: 1, translateX: 0 }} transition={{ type: 'timing', duration: 240, delay: index * 50 }}>
              <View style={[styles.row, index < toggles.length - 1 && styles.rowBorder]}>
                <MotiView animate={{ scale: item.value ? 1 : 0.9, backgroundColor: item.value ? theme.soft : '#F1F3F0' }} transition={{ type: 'spring', damping: 14 }} style={styles.rowIcon}>
                  <Icon name={item.icon} size={20} color={item.value ? theme.icon : colors.muted} />
                </MotiView>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{item.title}</Text>
                  <Text style={styles.rowSubtitle}>{item.subtitle}</Text>
                </View>
                <Switch
                  value={item.value}
                  onValueChange={(on) => { item.set(on); if (item.key !== 'haptics' || on) Haptics.selectionAsync().catch(() => {}); }}
                  trackColor={{ false: '#D9E2D6', true: theme.button }}
                  thumbColor={colors.white}
                  accessibilityLabel={item.title}
                />
              </View>
            </MotiView>
          ))}
        </View>

        <Pressable style={[styles.rate, shadow]} onPress={() => void rate()} accessibilityRole="button">
          <View style={styles.stars}>
            {[0, 1, 2, 3, 4].map((star) => (
              <MotiView key={star} from={{ scale: 0, rotate: '-40deg' }} animate={{ scale: 1, rotate: '0deg' }} transition={{ type: 'spring', damping: 9, delay: 300 + star * 80 }}>
                <Icon name="star" size={18} color={colors.yellowDeep} />
              </MotiView>
            ))}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>Rate Saplaya</Text>
            <Text style={styles.rowSubtitle}>Tell others on Google Play</Text>
          </View>
          <Icon name="open-outline" size={18} color={colors.muted} />
        </Pressable>

        <Text style={styles.sectionTitle}>Manage your account</Text>
        <View style={styles.menu}>
          {sections.filter((section) => (section.key !== 'payments' || isSignedIn)
            && (section.key !== 'security' || isSignedIn)).map((section, index, visibleSections) => (
            <MotiView
              key={section.key}
              from={{ opacity: 0, translateY: 8 }}
              animate={{ opacity: 1, translateY: 0 }}
              transition={{ type: 'timing', duration: 220, delay: index * 30 }}
            >
              <Pressable
                style={[styles.row, index < visibleSections.length - 1 && styles.rowBorder]}
                onPress={() => navigation.navigate('AccountDetail', { section: section.key })}
                accessibilityRole="button"
              >
                <View style={[styles.rowIcon, { backgroundColor: theme.soft }]}><Icon name={section.icon} size={21} color={theme.icon} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{section.title}</Text>
                  <Text style={styles.rowSubtitle}>{section.subtitle}</Text>
                </View>
                <Icon name="chevron-forward" size={19} color={colors.muted} />
              </Pressable>
            </MotiView>
          ))}
        </View>

        <Pressable
          style={[styles.authButton, { backgroundColor: theme.button }, isSignedIn && styles.signOutButton]}
          onPress={() => isSignedIn
            ? navigation.navigate('AccountDetail', { section: 'signout' })
            : navigation.navigate('Authentication')}
        >
          <Icon name={isSignedIn ? 'log-out-outline' : 'log-in-outline'} size={20} color={isSignedIn ? '#C62828' : theme.buttonText} />
          <Text style={[styles.authText, { color: theme.buttonText }, isSignedIn && { color: '#C62828' }]}>
            {isSignedIn ? 'Sign out' : 'Sign in or create an account'}
          </Text>
        </Pressable>
        {isSignedIn ? (
          <Pressable onPress={() => navigation.navigate('AccountDetail', { section: 'delete' })} accessibilityRole='button' style={styles.deleteLink}>
            <Text style={styles.deleteText}>Delete account</Text>
          </Pressable>
        ) : null}
        <Text style={styles.version}>Saplaya · You order, We deliver</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  content: { padding: 20, paddingBottom: 36 },
  identity: { ...glass, flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: radius.lg, padding: 18 },
  avatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: colors.line },
  avatarFallback: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#E8F5E9', alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 19, fontWeight: '900', color: colors.ink },
  email: { marginTop: 3, fontSize: 13, color: colors.muted },
  orderShortcut: { marginTop: 14, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radius.md, backgroundColor: '#EFF7EC' },
  shortcutIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { marginTop: 26, marginBottom: 10, color: colors.muted, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
  menu: { ...glass, overflow: 'hidden', borderRadius: radius.lg, paddingHorizontal: 15 },
  row: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.line },
  rowIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#EFF7EC', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, color: colors.ink, fontWeight: '800' },
  rowSubtitle: { marginTop: 2, fontSize: 12, color: colors.muted },
  authButton: { minHeight: 54, marginTop: 22, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, backgroundColor: colors.green },
  signOutButton: { backgroundColor: '#FDECEC' },
  authText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  rate: { ...glass, marginTop: 14, padding: 16, borderRadius: radius.lg, flexDirection: 'row', alignItems: 'center', gap: 12 },
  stars: { flexDirection: 'row', gap: 1 },
  deleteLink: { marginTop: 14, alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 12 },
  deleteText: { color: '#C62828', fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' },
  version: { marginTop: 18, textAlign: 'center', color: colors.muted, fontSize: 12 },
});
