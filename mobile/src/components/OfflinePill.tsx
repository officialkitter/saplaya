import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AnimatePresence } from 'moti/build/core';
import { View as MotiView } from 'moti/build/components/view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOnline } from '../lib/offline';

/** A small, calm sign that the app is showing what it saved, until the signal returns. */
export default function OfflinePill() {
  const online = useOnline();
  const insets = useSafeAreaInsets();
  return (
    <AnimatePresence>
      {!online && (
        <MotiView
          key="offline"
          pointerEvents="none"
          from={{ opacity: 0, translateY: -16 }}
          animate={{ opacity: 1, translateY: 0 }}
          exit={{ opacity: 0, translateY: -16 }}
          transition={{ type: 'timing', duration: 260 }}
          style={[styles.pill, { top: insets.top + 10 }]}
          accessibilityRole="alert"
          accessibilityLabel="Offline"
        >
          <Ionicons name="cloud-offline-outline" size={14} color="#FFD54F" />
          <Text style={styles.text}>Offline</Text>
        </MotiView>
      )}
    </AnimatePresence>
  );
}

const styles = StyleSheet.create({
  pill: { position: 'absolute', alignSelf: 'center', zIndex: 30, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 30, borderRadius: 15, backgroundColor: 'rgba(19,32,26,0.88)' },
  text: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', letterSpacing: 0.3 },
});
