import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from '../lib/feel';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFly } from '../store/FlyContext';
import { useStore } from '../store/StoreContext';
import { colors, volumeTheme } from '../theme';

export const TOP_BASKET = { size: 48, right: 14, top: 6 };

/**
 * The basket, top right like on the website. Out of sight while it is empty; the moment something
 * is added it springs in where the item flew, with the count on it.
 */
export default function TopBasket({ visible, onOpen }: { visible: boolean; onOpen: () => void }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { count, mode } = useStore();
  const { setCartTarget, jiggleKey } = useFly();
  const theme = volumeTheme(mode);
  const shown = visible && count > 0;
  const appear = useSharedValue(shown ? 1 : 0);
  const tilt = useSharedValue(0);
  const bump = useSharedValue(1);

  // Items always fly to this corner, even before the basket shows.
  useEffect(() => {
    setCartTarget({ x: width - TOP_BASKET.right - TOP_BASKET.size / 2, y: insets.top + TOP_BASKET.top + TOP_BASKET.size / 2 });
  }, [insets.top, setCartTarget, width]);

  useEffect(() => { appear.value = withSpring(shown ? 1 : 0, { damping: 11, stiffness: 190 }); }, [appear, shown]);

  useEffect(() => {
    if (jiggleKey === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    tilt.value = withSequence(withTiming(-16, { duration: 70 }), withTiming(13, { duration: 90 }), withTiming(-8, { duration: 90 }), withTiming(0, { duration: 80 }));
    bump.value = withSequence(withTiming(1.35, { duration: 120 }), withSpring(1, { damping: 6, stiffness: 240 }));
  }, [bump, jiggleKey, tilt]);

  const body = useAnimatedStyle(() => ({ opacity: appear.value, transform: [{ scale: 0.3 + appear.value * 0.7 }, { rotate: `${tilt.value}deg` }] }));
  const badge = useAnimatedStyle(() => ({ transform: [{ scale: bump.value }] }));

  return (
    <Animated.View pointerEvents={shown ? 'auto' : 'none'} style={[styles.wrap, { top: insets.top + TOP_BASKET.top, right: TOP_BASKET.right }, body]}>
      <Pressable onPress={onOpen} style={styles.button} accessibilityRole="button" accessibilityLabel={`Basket, ${Math.round(count)} item${count === 1 ? '' : 's'}`}>
        <Ionicons name="basket" size={24} color={theme.accent} />
        <Animated.View style={[styles.badge, badge]}>
          <Text style={styles.badgeText}>{count > 99 ? '99+' : Math.round(count)}</Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', zIndex: 20 },
  button: {
    width: TOP_BASKET.size, height: TOP_BASKET.size, borderRadius: TOP_BASKET.size / 2, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.96)', borderWidth: 1, borderColor: 'rgba(19,32,26,0.06)',
    shadowColor: '#1B4D22', shadowOpacity: 0.18, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.yellowDeep, borderWidth: 2, borderColor: colors.white },
  badgeText: { fontSize: 11, fontWeight: '900', color: colors.ink },
});
