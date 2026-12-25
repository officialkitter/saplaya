import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import * as Haptics from '../lib/feel';
import Animated, { Easing, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../store/StoreContext';
import { colors, volumeTheme } from '../theme';
import { NavIcon } from './NavIcon';
import type { NavIconName } from '../lib/nav-icon-paths';

/**
 * Docked tab bar in a plain, professional style: a white bar across the bottom, thin line icons,
 * and a short accent line above the tab you are on. Colours follow the shopping mode.
 */
export const BAR = { height: 60 };

type TabKey = 'Home' | 'Highlights' | 'Tracking';
const TABS: { key: TabKey; label: string; icon: NavIconName }[] = [
  { key: 'Home', label: 'Market', icon: 'market' },
  { key: 'Highlights', label: 'Highlights', icon: 'highlights' },
  { key: 'Tracking', label: 'Track order', icon: 'track' },
];

/**
 * The Highlights tag hangs free on its cord and sways gently, pivoting where the cord ends.
 * A livelier swing when the tab is opened; still for people who ask for less motion.
 */
function Swing({ focused, children }: { focused: boolean; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const angle = useSharedValue(0);
  useEffect(() => {
    if (reduce) { angle.value = 0; return; }
    const reach = focused ? 9 : 6;
    const ease = Easing.inOut(Easing.sin);
    angle.value = withSequence(
      withTiming(focused ? 16 : 0, { duration: focused ? 220 : 0 }),
      withRepeat(withSequence(withTiming(-reach, { duration: 1300, easing: ease }), withTiming(reach, { duration: 1300, easing: ease })), -1, false),
    );
  }, [focused, reduce, angle]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value}deg` }] }));
  return <Animated.View style={[{ transformOrigin: [13, 1.5, 0] }, style]}>{children}</Animated.View>;
}

function Tab({ tab, focused, onPress, accent }: { tab: typeof TABS[number]; focused: boolean; onPress: () => void; accent: string }) {
  const on = useSharedValue(focused ? 1 : 0);
  useEffect(() => { on.value = withSpring(focused ? 1 : 0, { damping: 18, stiffness: 220 }); }, [focused, on]);
  const line = useAnimatedStyle(() => ({ opacity: on.value, transform: [{ scaleX: interpolate(on.value, [0, 1], [0.3, 1]) }] }));
  const icon = useAnimatedStyle(() => ({ transform: [{ scale: interpolate(on.value, [0, 1], [1, 1.06]) }] }));
  const tint = focused ? accent : colors.muted;
  return (
    <Pressable onPress={onPress} style={styles.tab} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={tab.label} hitSlop={4}>
      <Animated.View style={[styles.line, { backgroundColor: accent }, line]} />
      <Animated.View style={icon}>
        {tab.icon === 'highlights'
          ? <Swing focused={focused}><NavIcon name={tab.icon} size={26} color={tint} strokeWidth={focused ? 2.1 : 1.75} /></Swing>
          : <NavIcon name={tab.icon} size={26} color={tint} strokeWidth={focused ? 2.1 : 1.75} />}
      </Animated.View>
      <Text style={[styles.label, { color: tint }, focused && styles.labelOn]} numberOfLines={1}>{tab.label}</Text>
    </Pressable>
  );
}

export default function FloatingTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { mode } = useStore();
  const theme = volumeTheme(mode);
  const current = state.routes[state.index]?.name as TabKey | string;
  // The bar hides on screens opened from a tab (product, basket), which have their own actions.
  if (current !== 'Home' && current !== 'Highlights' && current !== 'Tracking') return null;

  const go = (name: TabKey) => {
    const route = state.routes.find((item) => item.name === name);
    if (!route) return;
    Haptics.selectionAsync().catch(() => {});
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (current !== name && !event.defaultPrevented) navigation.navigate(name as never);
  };

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 6) }]}>
      {TABS.map((tab) => (
        <Tab key={tab.key} tab={tab} focused={current === tab.key} onPress={() => go(tab.key)} accent={theme.accent} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(19,32,26,0.16)',
    shadowColor: '#13201A', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: -2 }, elevation: 12,
  },
  tab: { flex: 1, height: BAR.height, alignItems: 'center', justifyContent: 'center', gap: 2 },
  line: { position: 'absolute', top: 0, width: 44, height: 3, borderBottomLeftRadius: 3, borderBottomRightRadius: 3 },
  label: { fontSize: 11.5, fontWeight: '600', letterSpacing: 0.1 },
  labelOn: { fontWeight: '800' },
});
