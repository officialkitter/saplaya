import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from '../lib/feel';
import { colors } from '../theme';
import { NavIcon } from './NavIcon';
import type { NavIconName } from '../lib/nav-icon-paths';

export type ChannelChoice = 'all' | 'farm' | 'market';

const OPTIONS: { value: ChannelChoice; label: string; hint: string; icon: NavIconName }[] = [
  { value: 'all', label: 'Everything', hint: 'Farms and market stalls together', icon: 'market' },
  { value: 'farm', label: 'Farm to door', hint: 'Straight from the farmers', icon: 'farm' },
  { value: 'market', label: 'Market to door', hint: 'From market vendors’ stalls', icon: 'vendor' },
];

/** Chooses where products come from: farms, market vendors, or both. */
export function ChannelSwitch({ value, onChange, accent }: { value: ChannelChoice; onChange: (value: ChannelChoice) => void; accent: string }) {
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Shop from">
      {OPTIONS.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => { Haptics.selectionAsync().catch(() => {}); onChange(option.value); }}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${option.label}. ${option.hint}`}
            style={[styles.option, on && { backgroundColor: accent }]}
          >
            <NavIcon name={option.icon} size={20} color={on ? colors.white : colors.muted} strokeWidth={on ? 2 : 1.75} />
            <Text numberOfLines={1} style={[styles.label, { color: on ? colors.white : colors.ink }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', gap: 4, marginHorizontal: 16, marginTop: 10, padding: 4, borderRadius: 16, backgroundColor: colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(19,32,26,0.16)' },
  option: { flex: 1, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 4 },
  label: { fontSize: 11.5, fontWeight: '700' },
});
