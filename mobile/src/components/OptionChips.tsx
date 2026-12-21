import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { View as MotiView } from 'moti/build/components/view';
import { useReducedMotion } from 'react-native-reanimated';
import { colors } from '../theme';
import type { OptionSwatch } from '../lib/variants';

/**
 * The options of one product family on its card, kept small: colour dots, or "A B C" and
 * "S M L" codes. A few show at once; "+N" opens the rest in the same row.
 */
export default function OptionChips({ swatches, heading, activeId, onPick, narrow }: {
  swatches: OptionSwatch[];
  heading: string;
  activeId: string;
  onPick: (id: string) => void;
  narrow?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const [all, setAll] = useState(false);
  const limit = narrow ? 3 : 5;
  const activeIndex = swatches.findIndex((swatch) => swatch.id === activeId);
  // The chosen option always stays in view, even when it sits past the first few.
  const firstFew = swatches.slice(0, limit);
  const shown = all || swatches.length <= limit + 1
    ? swatches
    : activeIndex >= limit ? [...firstFew.slice(0, limit - 1), swatches[activeIndex]] : firstFew;
  const hidden = swatches.length - shown.length;

  return (
    <View style={[styles.row, all && styles.rowOpen]} accessibilityRole="radiogroup" accessibilityLabel={`${heading} options`}>
      {shown.map((swatch) => {
        const active = swatch.id === activeId;
        const dot = swatch.colors;
        return (
          <Pressable
            key={swatch.id}
            onPress={() => { onPick(swatch.id); setAll(false); }}
            hitSlop={5}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${swatch.full}${swatch.soldOut ? ', sold out' : ''}`}
            style={[styles.chip, dot && !swatch.short ? styles.dotChip : null, active && styles.chipActive, swatch.soldOut && styles.soldOut]}
          >
            {dot && (
              <View style={styles.dotWrap}>
                {dot.map((color, index) => (
                  <View key={`${color}-${index}`} style={[styles.dot, dot.length > 1 && styles.dotSmall, index > 0 && styles.dotOverlap, { backgroundColor: color }, color === '#FFFFFF' && styles.dotLight]} />
                ))}
              </View>
            )}
            {swatch.short ? <Text numberOfLines={1} style={[styles.short, active && styles.shortActive]}>{swatch.short}</Text> : null}
            {active && !reduceMotion && (
              <MotiView
                pointerEvents="none"
                from={{ opacity: 0.7, scale: 0.8 }}
                animate={{ opacity: 0, scale: 1.5 }}
                transition={{ type: 'timing', duration: 520 }}
                style={styles.ring}
              />
            )}
          </Pressable>
        );
      })}
      {hidden > 0 && (
        <Pressable
          onPress={() => setAll(true)}
          hitSlop={5}
          accessibilityRole="button"
          accessibilityLabel={`Show ${hidden} more ${heading.toLowerCase()} options`}
          style={[styles.chip, styles.more]}
        >
          <Text style={styles.moreText}>+{hidden}</Text>
        </Pressable>
      )}
    </View>
  );
}

const shadow = { shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 3 };

const styles = StyleSheet.create({
  row: { position: 'absolute', left: 8, bottom: 14, right: 62, zIndex: 2, flexDirection: 'row', alignItems: 'center', gap: 5 },
  rowOpen: { flexWrap: 'wrap', bottom: 10 },
  chip: { minWidth: 28, height: 28, borderRadius: 14, paddingHorizontal: 7, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.95)', borderWidth: 1.5, borderColor: 'transparent', ...shadow },
  dotChip: { paddingHorizontal: 0, width: 28 },
  chipActive: { backgroundColor: colors.green, borderColor: colors.yellow },
  soldOut: { opacity: 0.45 },
  dotWrap: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: colors.white },
  dotSmall: { width: 11, height: 11, borderRadius: 6 },
  dotOverlap: { marginLeft: -4 },
  dotLight: { borderColor: '#CFD8DC' },
  short: { fontSize: 11, fontWeight: '900', color: colors.ink, maxWidth: 54 },
  shortActive: { color: colors.white },
  ring: { position: 'absolute', left: -2, right: -2, top: -2, bottom: -2, borderRadius: 16, borderWidth: 2, borderColor: colors.yellow },
  more: { backgroundColor: colors.yellow },
  moreText: { fontSize: 11, fontWeight: '900', color: colors.ink },
});
