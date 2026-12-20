import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from '../lib/feel';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useStore } from '../store/StoreContext';
import { colors, volumeTheme } from '../theme';

/**
 * Floating three-tab bar: Market on the left, Highlights raised in a round button that sits in a
 * notch of the bar, Track order on the right. Colours follow the shopping mode.
 */
export const BAR = { height: 66, side: 16, notch: 44, button: 64 };

type TabKey = 'Home' | 'Highlights' | 'Tracking';
const SIDE_TABS: Record<'Home' | 'Tracking', { label: string; icon: keyof typeof Ionicons.glyphMap; active: keyof typeof Ionicons.glyphMap }> = {
  Home: { label: 'Market', icon: 'storefront-outline', active: 'storefront' },
  Tracking: { label: 'Track order', icon: 'navigate-circle-outline', active: 'navigate-circle' },
};

/** The bar's outline: a rounded pill with a smooth dip in the middle for the round button. */
function barPath(width: number, height: number) {
  const r = 26;
  const mid = width / 2;
  const n = BAR.notch;
  const depth = 26;
  return [
    `M${r} 0`,
    `H${mid - n - 14}`,
    `C${mid - n + 2} 0 ${mid - n + 6} ${depth} ${mid} ${depth}`,
    `C${mid + n - 6} ${depth} ${mid + n - 2} 0 ${mid + n + 14} 0`,
    `H${width - r}`,
    `A${r} ${r} 0 0 1 ${width} ${r}`,
    `V${height - r}`,
    `A${r} ${r} 0 0 1 ${width - r} ${height}`,
    `H${r}`,
    `A${r} ${r} 0 0 1 0 ${height - r}`,
    `V${r}`,
    `A${r} ${r} 0 0 1 ${r} 0`,
    'Z',
  ].join(' ');
}

function SideTab({ name, focused, onPress, accent, soft }: { name: 'Home' | 'Tracking'; focused: boolean; onPress: () => void; accent: string; soft: string }) {
  const tab = SIDE_TABS[name];
  const on = useSharedValue(focused ? 1 : 0);
  useEffect(() => { on.value = withSpring(focused ? 1 : 0, { damping: 14, stiffness: 180 }); }, [focused, on]);
  const pill = useAnimatedStyle(() => ({ opacity: on.value, transform: [{ scaleX: interpolate(on.value, [0, 1], [0.4, 1]) }] }));
  const icon = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(on.value, [0, 1], [0, -2]) }, { scale: interpolate(on.value, [0, 1], [1, 1.12]) }] }));
  return (
    <Pressable onPress={onPress} style={styles.side} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={tab.label} hitSlop={6}>
      <View style={styles.iconSlot}>
        <Animated.View style={[styles.pill, { backgroundColor: soft }, pill]} />
        <Animated.View style={icon}>
          <Ionicons name={focused ? tab.active : tab.icon} size={23} color={focused ? accent : colors.muted} />
        </Animated.View>
      </View>
      <Text style={[styles.label, { color: focused ? accent : colors.muted }, focused && styles.labelOn]} numberOfLines={1}>{tab.label}</Text>
    </Pressable>
  );
}

function CenterButton({ focused, onPress, button, buttonText }: { focused: boolean; onPress: () => void; button: string; buttonText: string }) {
  const on = useSharedValue(focused ? 1 : 0);
  const press = useSharedValue(1);
  useEffect(() => { on.value = withSpring(focused ? 1 : 0, { damping: 12, stiffness: 160 }); }, [focused, on]);
  const ring = useAnimatedStyle(() => ({ opacity: interpolate(on.value, [0, 1], [0.35, 1]), transform: [{ scale: interpolate(on.value, [0, 1], [0.92, 1.06]) }] }));
  const body = useAnimatedStyle(() => ({ transform: [{ scale: press.value }, { translateY: interpolate(on.value, [0, 1], [0, -3]) }] }));
  const glyph = useAnimatedStyle(() => ({ transform: [{ rotate: `${interpolate(on.value, [0, 1], [0, 360])}deg` }] }));
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => { press.value = withTiming(0.9, { duration: 90 }); }}
      onPressOut={() => { press.value = withSpring(1, { damping: 8, stiffness: 220 }); }}
      style={styles.centerHit}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel="Highlights"
    >
      <Animated.View style={[styles.centerRing, ring]} />
      <Animated.View style={[styles.centerBody, body]}>
        <LinearGradient colors={[button, shade(button)]} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={styles.centerFill}>
          <Animated.View style={glyph}>
            <Ionicons name={focused ? 'ribbon' : 'ribbon-outline'} size={27} color={buttonText} />
          </Animated.View>
        </LinearGradient>
      </Animated.View>
    </Pressable>
  );
}

/** A deeper tone of a hex colour, for the button's gradient. */
function shade(hex: string) {
  const value = hex.replace('#', '');
  if (value.length !== 6) return hex;
  const part = (index: number) => Math.round(parseInt(value.slice(index, index + 2), 16) * 0.68).toString(16).padStart(2, '0');
  return `#${part(0)}${part(2)}${part(4)}`;
}

export default function FloatingTabBar({ state, navigation }: BottomTabBarProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { mode } = useStore();
  const theme = volumeTheme(mode);
  const barWidth = width - BAR.side * 2;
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
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 8) + 6 }]}>
      <View style={[styles.bar, { width: barWidth }]}>
        <Svg width={barWidth} height={BAR.height + 6} style={StyleSheet.absoluteFill}>
          <Path d={barPath(barWidth, BAR.height)} fill="rgba(19,32,26,0.07)" transform="translate(0 5)" />
          <Path d={barPath(barWidth, BAR.height)} fill="rgba(255,255,255,0.97)" stroke="rgba(19,32,26,0.06)" strokeWidth={1} />
        </Svg>
        <SideTab name="Home" focused={current === 'Home'} onPress={() => go('Home')} accent={theme.accent} soft={theme.soft} />
        <View style={{ width: BAR.notch * 2 + 8 }} />
        <SideTab name="Tracking" focused={current === 'Tracking'} onPress={() => go('Tracking')} accent={theme.accent} soft={theme.soft} />
      </View>
      <View pointerEvents="box-none" style={styles.centerSlot}>
        <CenterButton focused={current === 'Highlights'} onPress={() => go('Highlights')} button={theme.button} buttonText={theme.buttonText} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: { height: BAR.height, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 },
  side: { flex: 1, height: BAR.height, alignItems: 'center', justifyContent: 'center', gap: 3 },
  iconSlot: { width: 58, height: 32, alignItems: 'center', justifyContent: 'center' },
  pill: { position: 'absolute', width: 58, height: 32, borderRadius: 16 },
  label: { fontSize: 12, fontWeight: '700' },
  labelOn: { fontWeight: '900' },
  centerSlot: { position: 'absolute', top: -BAR.button / 2 + 4, alignItems: 'center' },
  centerHit: { width: BAR.button + 16, height: BAR.button + 16, alignItems: 'center', justifyContent: 'center' },
  centerRing: { position: 'absolute', width: BAR.button + 12, height: BAR.button + 12, borderRadius: (BAR.button + 12) / 2, borderWidth: 3, borderColor: '#FFD54F' },
  centerBody: { width: BAR.button, height: BAR.button, borderRadius: BAR.button / 2, shadowColor: '#1B4D22', shadowOpacity: 0.3, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  centerFill: { flex: 1, borderRadius: BAR.button / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#FFFFFF' },
});
