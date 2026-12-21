import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { View as MotiView } from 'moti/build/components/view';
import { useReducedMotion } from 'react-native-reanimated';
import { colors } from '../theme';
import type { Product } from '../types';

/**
 * The Highlights stage, as on www.saplaya.org: a market photo slowly drifting under a dark
 * scrim, story bars along the top, a serif headline with its key words lit, and today's
 * products on frosted tiles. Warm neutral scrim and yellow accents, no green wash.
 */
export type StageSlide = {
  id: string;
  eyebrow: string;
  headline: string;
  highlight?: string[];
  body: string;
  image: string;
  /** Short photo credit for the background, shown small when set. */
  credit?: string;
  showcase: Product[];
  ctas: { label: string; target: string; primary?: boolean }[];
  durationMs?: number;
};

const ACCENTS = ['#FFD54F', '#FFE082', '#FFB300'];
const SERIF = Platform.select({ ios: 'Georgia', default: 'serif' });

export default function PromoStage({ slides, width, onAction, onOpen, formatPrice }: {
  slides: StageSlide[];
  width: number;
  onAction: (target: string) => void;
  onOpen: (product: Product) => void;
  formatPrice: (value: number) => string;
}) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = slides.length;
  const slide = slides[Math.min(index, count - 1)];
  const duration = slide?.durationMs ?? 7000;
  const go = (next: number) => setIndex(((next % count) + count) % count);
  const goRef = useRef(go);
  goRef.current = go;
  const indexRef = useRef(index);
  indexRef.current = index;

  useEffect(() => {
    if (paused || reduce || count < 2) return;
    const timer = setTimeout(() => goRef.current(indexRef.current + 1), duration);
    return () => clearTimeout(timer);
  }, [index, paused, reduce, count, duration]);

  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.3,
    onPanResponderGrant: () => setPaused(true),
    onPanResponderRelease: (_, g) => {
      setPaused(false);
      if (Math.abs(g.dx) > 48) goRef.current(indexRef.current + (g.dx < 0 ? 1 : -1));
    },
    onPanResponderTerminate: () => setPaused(false),
  }), []);

  if (!slide) return null;
  const accent = ACCENTS[index % ACCENTS.length];
  const lit = new Set((slide.highlight ?? []).map((word) => word.toLowerCase()));
  const words = slide.headline.split(/\s+/).filter(Boolean);

  return (
    <View style={[styles.stage, { width }]} {...swipe.panHandlers} accessibilityRole="adjustable" accessibilityLabel={`Highlights, ${index + 1} of ${count}: ${slide.eyebrow}`}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => go(index + (event.nativeEvent.actionName === 'increment' ? 1 : -1))}
    >
      {/* Background photo with a slow Ken Burns drift. */}
      <MotiView
        key={`bg-${slide.id}`}
        from={{ opacity: reduce ? 1 : 0, scale: 1 }}
        animate={{ opacity: 1, scale: reduce ? 1 : 1.12 }}
        transition={{ opacity: { type: 'timing', duration: 700 }, scale: { type: 'timing', duration: duration + 4000 } }}
        style={StyleSheet.absoluteFill}
      >
        <Image source={{ uri: slide.image }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} cachePolicy="memory-disk" />
      </MotiView>
      <LinearGradient colors={['rgba(18,14,8,0.25)', 'rgba(18,14,8,0.55)', 'rgba(12,9,5,0.92)']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <LinearGradient colors={['rgba(255,213,79,0.22)', 'transparent']} start={{ x: 0, y: 1 }} end={{ x: 0.7, y: 0.3 }} style={StyleSheet.absoluteFill} pointerEvents="none" />

      {/* Story bars: tap one to jump there. */}
      {count > 1 && (
        <View style={styles.bars}>
          {slides.map((item, position) => (
            <Pressable key={item.id} onPress={() => go(position)} hitSlop={8} style={styles.track} accessibilityRole="button" accessibilityLabel={`Slide ${position + 1}: ${item.eyebrow}`}>
              {position < index && <View style={[styles.fill, { width: '100%' }]} />}
              {position === index && (
                <MotiView
                  key={`run-${index}-${paused}`}
                  from={{ width: reduce ? '100%' : paused ? '100%' : '0%' }}
                  animate={{ width: '100%' }}
                  transition={{ type: 'timing', duration: reduce || paused ? 0 : duration }}
                  style={styles.fill}
                />
              )}
            </Pressable>
          ))}
          <Pressable onPress={() => setPaused((value) => !value)} hitSlop={10} accessibilityRole="button" accessibilityLabel={paused ? 'Play slides' : 'Pause slides'}>
            <View style={styles.pause}>
              {paused ? <View style={styles.playTri} /> : <><View style={styles.pauseBar} /><View style={styles.pauseBar} /></>}
            </View>
          </Pressable>
        </View>
      )}

      <View key={`text-${slide.id}`} style={styles.content}>
        <MotiView from={{ opacity: 0, translateY: reduce ? 0 : 10 }} animate={{ opacity: 1, translateY: 0 }} transition={{ type: 'timing', duration: 500 }}>
          <Text style={[styles.eyebrow, { color: accent }]}>{slide.eyebrow.toUpperCase()}</Text>
        </MotiView>
        <Text style={styles.headline} accessibilityLabel={slide.headline}>
          {words.map((word, position) => (
            <Text key={`${word}-${position}`} style={lit.has(word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '')) ? { color: accent, fontStyle: 'italic' } : null}>
              {word}{position < words.length - 1 ? ' ' : ''}
            </Text>
          ))}
        </Text>
        <MotiView from={{ opacity: 0, translateY: reduce ? 0 : 10 }} animate={{ opacity: 1, translateY: 0 }} transition={{ type: 'timing', duration: 500, delay: reduce ? 0 : 200 }}>
          <Text numberOfLines={3} style={styles.body}>{slide.body}</Text>
          <View style={styles.ctas}>
            {slide.ctas.map((cta) => (
              <Pressable key={cta.label} onPress={() => onAction(cta.target)} accessibilityRole="button"
                style={({ pressed }) => [cta.primary ? [styles.primary, { backgroundColor: accent }] : styles.glass, pressed && { opacity: 0.85 }]}>
                <Text style={[styles.ctaText, cta.primary && { color: colors.ink }]}>{cta.label}</Text>
              </Pressable>
            ))}
          </View>
        </MotiView>
      </View>

      {slide.showcase.length > 0 && (
        <View key={`shelf-${slide.id}`} style={styles.shelf}>
          {slide.showcase.slice(0, 3).map((product, position) => (
            <MotiView key={product.id} style={{ flex: 1 }} from={{ opacity: 0, translateY: reduce ? 0 : 16 }} animate={{ opacity: 1, translateY: 0 }} transition={{ type: 'timing', duration: 450, delay: reduce ? 0 : 300 + position * 110 }}>
              <Pressable onPress={() => onOpen(product)} accessibilityRole="button" accessibilityLabel={`${product.name}, ${formatPrice(product.retail_price)} per ${product.unit}`} style={styles.tile}>
                <View style={styles.tilePhoto}>
                  {product.image_url ? <Image source={{ uri: product.image_url }} style={StyleSheet.absoluteFill} contentFit="contain" /> : null}
                </View>
                <Text numberOfLines={1} style={styles.tileName}>{product.name}</Text>
                <Text numberOfLines={1} style={[styles.tilePrice, { color: accent }]}>{formatPrice(product.retail_price)}<Text style={styles.tileUnit}> / {product.unit}</Text></Text>
              </Pressable>
            </MotiView>
          ))}
        </View>
      )}
      {slide.credit ? <Text style={styles.credit}>{slide.credit}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { alignSelf: 'center', height: 500, borderRadius: 28, overflow: 'hidden', backgroundColor: '#1A140B' },
  bars: { position: 'absolute', left: 14, right: 14, top: 14, flexDirection: 'row', alignItems: 'center', gap: 5, zIndex: 3 },
  track: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  fill: { height: 3, borderRadius: 2, backgroundColor: colors.white },
  pause: { width: 26, height: 26, borderRadius: 13, marginLeft: 4, backgroundColor: 'rgba(255,255,255,0.18)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  pauseBar: { width: 3, height: 10, borderRadius: 1, backgroundColor: colors.white },
  playTri: { marginLeft: 2, width: 0, height: 0, borderTopWidth: 5, borderBottomWidth: 5, borderLeftWidth: 8, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: colors.white },
  content: { position: 'absolute', left: 20, right: 20, top: 44 },
  eyebrow: { fontSize: 11, fontWeight: '900', letterSpacing: 2.2 },
  headline: { marginTop: 8, fontFamily: SERIF, fontSize: 30, lineHeight: 35, color: colors.white },
  body: { marginTop: 10, fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.86)' },
  ctas: { marginTop: 14, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primary: { borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11 },
  glass: { borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11, backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
  ctaText: { fontSize: 14, fontWeight: '900', color: colors.white },
  shelf: { position: 'absolute', left: 12, right: 12, bottom: 12, flexDirection: 'row', gap: 8 },
  tile: { borderRadius: 18, padding: 7, backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  tilePhoto: { height: 62, borderRadius: 12, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.92)' },
  tileName: { marginTop: 6, fontSize: 12, fontWeight: '800', color: colors.white },
  tilePrice: { fontSize: 12, fontWeight: '900' },
  tileUnit: { fontSize: 10, fontWeight: '600', color: 'rgba(255,255,255,0.7)' },
  credit: { position: 'absolute', right: 14, bottom: 4, fontSize: 8, color: 'rgba(255,255,255,0.5)' },
});
