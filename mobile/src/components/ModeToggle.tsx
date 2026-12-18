import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { View as MotiView } from 'moti/build/components/view';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useStore } from '../store/StoreContext';
import { colors, glass, radius, volumeTheme } from '../theme';
import Atmosphere from './Atmosphere';
import { BASE_MODES, type BaseMode } from '../lib/volume';

const H = 64;

const ICONS: Record<BaseMode, { name: string; family: 'ion' | 'mci' }> = {
  retail: { name: 'basket', family: 'ion' },
  wholesale: { name: 'package-variant-closed', family: 'mci' },
  mixed: { name: 'layers-triple', family: 'mci' },
};
const THUMB: Record<BaseMode, string> = { retail: colors.green, wholesale: colors.yellow, mixed: '#1B5E20' };

/** Big, obvious three-option slide: Retail, Wholesale or Mixed (both together). */
export function ModeToggle() {
  const { baseMode, setMode } = useStore();
  const [w, setW] = React.useState(0);
  const third = (w - 6) / 3;
  const index = Math.max(0, BASE_MODES.findIndex((option) => option.value === baseMode));

  return (
    <View
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      accessibilityRole="radiogroup"
      accessibilityLabel="Shopping mode"
      style={[styles.track, baseMode !== 'retail' && { borderColor: baseMode === 'wholesale' ? colors.yellow : '#1B5E20' }]}
    >
      <MotiView
        style={[styles.thumb, { width: Math.max(0, third) }]}
        animate={{ translateX: index * third, backgroundColor: THUMB[baseMode] }}
        transition={{ type: 'spring', damping: 14, stiffness: 160 }}
      />
      {BASE_MODES.map((option) => {
        const active = option.value === baseMode;
        const tint = active ? (option.value === 'wholesale' ? colors.ink : colors.white) : colors.muted;
        const icon = ICONS[option.value];
        return (
          <Pressable
            key={option.value}
            style={styles.label}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={option.value === 'mixed' ? 'Mixed: retail and wholesale together' : option.label}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setMode(option.value);
            }}
          >
            {icon.family === 'ion'
              ? <Ionicons name={icon.name as any} size={18} color={tint} />
              : <MaterialCommunityIcons name={icon.name as any} size={18} color={tint} />}
            <Text numberOfLines={1} style={[styles.text, { color: tint }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Slow, low-contrast color movement keeps the shop background calm behind product cards. */
export function ModeBackdrop() {
  const { mode } = useStore();
  return (
    <View style={styles.backdrop} pointerEvents="none"><Atmosphere accent={volumeTheme(mode).button} /></View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: H,
    marginHorizontal: 20,
    borderRadius: radius.xl,
    ...glass,
    borderWidth: 2,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 3,
  },
  thumb: { position: 'absolute', left: 3, top: 3, height: H - 10, borderRadius: radius.xl - 4 },
  label: { flex: 1, minWidth: 0, height: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  text: { flexShrink: 1, fontSize: 14, fontWeight: '800' },
  backdrop: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
});
