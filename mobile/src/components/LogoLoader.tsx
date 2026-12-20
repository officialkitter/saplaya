import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { View as MotiView } from 'moti/build/components/view';
import LogoDraw from './LogoDraw';
import { colors } from '../theme';

/** Saplaya's own loading mark: the logo drawing itself, again and again. */
export default function LogoLoader({ size = 64, label, fill = false }: { size?: number; label?: string; fill?: boolean }) {
  return (
    <View style={[styles.wrap, fill && styles.fill]} accessibilityRole="progressbar" accessibilityLabel={label ?? 'Loading'}>
      <MotiView
        from={{ scale: 0.92, opacity: 0.6 }}
        animate={{ scale: 1.25, opacity: 0 }}
        transition={{ type: 'timing', duration: 1400, loop: true, repeatReverse: false }}
        style={[styles.halo, { width: size, height: size, borderRadius: size / 2 }]}
      />
      <LogoDraw size={size} mode="loop" />
      {label ? <Text style={styles.label}>{label}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
  fill: { flex: 1 },
  halo: { position: 'absolute', borderWidth: 2, borderColor: colors.greenLight },
  label: { marginTop: 14, color: colors.muted, fontSize: 14, fontWeight: '700' },
});
