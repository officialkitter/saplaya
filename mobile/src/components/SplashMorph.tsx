import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text as MotiText } from 'moti/build/components/text';
import { View as MotiView } from 'moti/build/components/view';
import { Easing } from 'react-native-reanimated';
import LogoDraw from './LogoDraw';

/**
 * Saplaya's entrance. On a deep field green, the logo builds itself (ring, disc, stem, leaves, sun),
 * a beam of light crosses the screen, the name rises letter by letter with a gold rule drawn beneath,
 * and the motto settles in. Then the app opens behind it.
 */
const NAME = ['S', 'a', 'p', 'l', 'a', 'y', 'a'];
const SPARKS = Array.from({ length: 9 }, (_, index) => ({
  left: `${8 + ((index * 37) % 84)}%` as const,
  size: 3 + (index % 3) * 2,
  delay: 200 + index * 160,
  rise: 140 + (index % 4) * 60,
}));

export default function SplashMorph({ onFinish }: { onFinish: () => void }) {
  const { width, height } = useWindowDimensions();
  const [built, setBuilt] = useState(false);
  const onBuilt = useCallback(() => setBuilt(true), []);

  useEffect(() => {
    if (!built) return;
    const timer = setTimeout(onFinish, 1250);
    return () => clearTimeout(timer);
  }, [built, onFinish]);

  // Never hold the app if the drawing cannot report back.
  useEffect(() => {
    const safety = setTimeout(onFinish, 4200);
    return () => clearTimeout(safety);
  }, [onFinish]);

  return (
    <View style={styles.root}>
      <LinearGradient colors={['#071A0B', '#0F3315', '#1B5E20']} locations={[0, 0.55, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />

      {/* Rising sparks of gold, like pollen in morning light. */}
      {SPARKS.map((spark, index) => (
        <MotiView
          key={index}
          pointerEvents="none"
          from={{ opacity: 0, translateY: 0 }}
          animate={{ opacity: [0, 0.9, 0], translateY: -spark.rise }}
          transition={{ type: 'timing', duration: 2600, delay: spark.delay, loop: true, repeatReverse: false, easing: Easing.out(Easing.quad) }}
          style={[styles.spark, { left: spark.left, top: height * 0.62, width: spark.size, height: spark.size, borderRadius: spark.size }]}
        />
      ))}

      {/* The beam: a soft diagonal light that sweeps once as the logo completes. */}
      <MotiView
        pointerEvents="none"
        from={{ translateX: -width * 1.2, opacity: 0 }}
        animate={{ translateX: width * 1.2, opacity: [0, 1, 1, 0] }}
        transition={{ type: 'timing', duration: 1300, delay: 900, easing: Easing.inOut(Easing.quad) }}
        style={[styles.beam, { height: height * 1.6, top: -height * 0.3 }]}
      >
        <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,236,170,0.22)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
      </MotiView>

      <View style={styles.center}>
        <MotiView
          from={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: built ? 1.25 : 1, opacity: built ? 0.0 : 0.55 }}
          transition={{ type: 'timing', duration: built ? 900 : 1200 }}
          style={styles.glow}
        />
        <MotiView
          from={{ scale: 0.86 }}
          animate={{ scale: built ? 1 : 0.94 }}
          transition={{ type: 'spring', damping: 9, stiffness: 120 }}
        >
          <LogoDraw size={136} mode="intro" onDone={onBuilt} />
        </MotiView>

        <View style={styles.nameRow} accessibilityRole="header" accessibilityLabel="Saplaya">
          {NAME.map((letter, index) => (
            <MotiText
              key={index}
              from={{ opacity: 0, translateY: 22, scale: 0.7 }}
              animate={{ opacity: 1, translateY: 0, scale: 1 }}
              transition={{ type: 'spring', damping: 11, stiffness: 160, delay: 1250 + index * 70 }}
              style={[styles.letter, index >= 5 && styles.letterGold]}
            >
              {letter}
            </MotiText>
          ))}
        </View>
        <MotiView
          from={{ width: 0, opacity: 0 }}
          animate={{ width: 132, opacity: 1 }}
          transition={{ type: 'timing', duration: 650, delay: 1800, easing: Easing.out(Easing.cubic) }}
          style={styles.rule}
        />
        <MotiText
          from={{ opacity: 0, translateY: 8 }}
          animate={{ opacity: 1, translateY: 0 }}
          transition={{ type: 'timing', duration: 900, delay: 2000 }}
          style={styles.motto}
        >
          YOU ORDER, WE DELIVER
        </MotiText>
      </View>

      <Text style={styles.foot}>Fresh from the farm</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#071A0B', overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', top: -42, width: 220, height: 220, borderRadius: 110, backgroundColor: '#4CAF50' },
  spark: { position: 'absolute', backgroundColor: '#FFD54F' },
  beam: { position: 'absolute', width: 160, transform: [{ rotate: '18deg' }] },
  nameRow: { flexDirection: 'row', marginTop: 30 },
  letter: { color: '#FFFFFF', fontSize: 46, fontWeight: '900', letterSpacing: -0.5 },
  letterGold: { color: '#FFD54F' },
  rule: { height: 2, marginTop: 10, borderRadius: 2, backgroundColor: '#FFD54F' },
  motto: { marginTop: 12, color: 'rgba(255,255,255,0.82)', fontSize: 12, fontWeight: '800', letterSpacing: 3.2 },
  foot: { position: 'absolute', bottom: 46, color: 'rgba(255,255,255,0.35)', fontSize: 12, fontWeight: '700', letterSpacing: 1 },
});
