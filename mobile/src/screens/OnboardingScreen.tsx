import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from '../lib/feel';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { View as MotiView } from 'moti/build/components/view';
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import BrandMark from '../components/BrandMark';
import { colors } from '../theme';

const slides = [
  {
    image: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=900&q=72',
    tint: '#E8F5E9',
    title: 'Fresh from\nnearby farms',
    body: 'Seasonal food from local growers, brought to your door.',
  },
  {
    image: 'https://images.unsplash.com/photo-1540420773420-3366772f4999?auto=format&fit=crop&w=900&q=72',
    tint: '#FFF8E1',
    title: 'A little\nor a lot',
    body: 'Everyday portions or wholesale, one tap apart.',
  },
  {
    image: 'https://images.unsplash.com/photo-1518843875459-f738682238a6?auto=format&fit=crop&w=900&q=72',
    tint: '#E3F2E6',
    title: 'You order,\nWe deliver',
    body: 'Pick a time and follow your basket to the door.',
  },
];
type Slide = (typeof slides)[number];

const RING = 2 * Math.PI * 30;

function Frame({ slide, index, scrollX, width }: { slide: Slide; index: number; scrollX: SharedValue<number>; width: number }) {
  const range = [(index - 1) * width, index * width, (index + 1) * width];
  const photo = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(scrollX.value, range, [width * 0.25, 0, -width * 0.25], Extrapolation.CLAMP) },
      { rotate: `${interpolate(scrollX.value, range, [8, 0, -8], Extrapolation.CLAMP)}deg` },
      { scale: interpolate(scrollX.value, range, [0.86, 1, 0.86], Extrapolation.CLAMP) },
    ],
    opacity: interpolate(scrollX.value, range, [0.2, 1, 0.2], Extrapolation.CLAMP),
  }));
  const words = useAnimatedStyle(() => ({
    opacity: interpolate(scrollX.value, range, [0, 1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(scrollX.value, range, [24, 0, 24], Extrapolation.CLAMP) }],
  }));
  const frameW = Math.min(width - 72, 340);
  return (
    <View style={[styles.slide, { width }]}>
      <View style={[styles.stack, { width: frameW, height: frameW * 1.12 }]}>
        <View style={[styles.ghost, { backgroundColor: slide.tint, transform: [{ rotate: '-7deg' }, { translateX: -14 }] }]} />
        <View style={[styles.ghost, { backgroundColor: '#FFFFFF', transform: [{ rotate: '5deg' }, { translateX: 12 }] }]} />
        <Animated.View style={[styles.frame, photo]}>
          <Image source={{ uri: slide.image }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} cachePolicy="memory-disk" />
          <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(8,25,11,0.35)']} style={StyleSheet.absoluteFill} />
        </Animated.View>
      </View>
      <Animated.View style={[styles.copy, words]}>
        <Text style={styles.title}>{slide.title}</Text>
        <Text style={styles.body}>{slide.body}</Text>
      </Animated.View>
    </View>
  );
}

function Dot({ index, scrollX, width }: { index: number; scrollX: SharedValue<number>; width: number }) {
  const style = useAnimatedStyle(() => {
    const range = [(index - 1) * width, index * width, (index + 1) * width];
    return {
      width: interpolate(scrollX.value, range, [8, 26, 8], Extrapolation.CLAMP),
      opacity: interpolate(scrollX.value, range, [0.3, 1, 0.3], Extrapolation.CLAMP),
    };
  });
  return <Animated.View style={[styles.dot, style]} />;
}

export default function OnboardingScreen({ navigation }: { navigation: { replace: (name: string) => void } }) {
  const { width } = useWindowDimensions();
  const list = useRef<Animated.FlatList<Slide>>(null);
  const scrollX = useSharedValue(0);
  const [page, setPage] = useState(0);
  const last = page === slides.length - 1;

  const onScroll = useAnimatedScrollHandler((event) => { scrollX.value = event.contentOffset.x; });

  const finish = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    await AsyncStorage.setItem('saplaya.onboarding.complete', 'true').catch(() => {});
    navigation.replace('Authentication');
  };
  const next = () => {
    if (last) { void finish(); return; }
    Haptics.selectionAsync().catch(() => {});
    list.current?.scrollToIndex({ index: page + 1, animated: true });
  };

  return (
    <View style={styles.root}>
      <MotiView pointerEvents="none" from={{ scale: 0.9 }} animate={{ scale: 1.1 }} transition={{ type: 'timing', duration: 5200, loop: true }} style={[styles.blob, { top: -90, right: -70, backgroundColor: '#E8F5E9' }]} />
      <MotiView pointerEvents="none" from={{ scale: 1.1 }} animate={{ scale: 0.92 }} transition={{ type: 'timing', duration: 6100, loop: true }} style={[styles.blob, { bottom: 60, left: -110, backgroundColor: '#FFF6D6' }]} />
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={styles.brand}>
            <BrandMark size={34} />
            <Text style={styles.brandName}>Sapla<Text style={styles.brandAccent}>ya</Text></Text>
          </View>
          {!last && (
            <Pressable onPress={() => void finish()} hitSlop={12} accessibilityRole="button">
              <Text style={styles.skip}>Skip</Text>
            </Pressable>
          )}
        </View>

        <Animated.FlatList
          ref={list}
          data={slides}
          horizontal
          pagingEnabled
          bounces={false}
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onMomentumScrollEnd={(event) => setPage(Math.round(event.nativeEvent.contentOffset.x / width))}
          getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
          keyExtractor={(slide) => slide.image}
          renderItem={({ item, index }) => <Frame slide={item} index={index} scrollX={scrollX} width={width} />}
          style={styles.flex}
        />

        <View style={styles.footer}>
          <View style={styles.dots} accessibilityLabel={`Page ${page + 1} of ${slides.length}`}>
            {slides.map((slide, index) => <Dot key={slide.image} index={index} scrollX={scrollX} width={width} />)}
          </View>
          <MotiView animate={{ width: last ? 196 : 76 }} transition={{ type: 'spring', damping: 15, stiffness: 160 }} style={styles.nextWrap}>
            <Pressable onPress={next} style={styles.next} accessibilityRole="button" accessibilityLabel={last ? 'Get started' : 'Next'}>
              {!last && (
                <Svg width={76} height={76} style={StyleSheet.absoluteFill}>
                  <Circle cx={38} cy={38} r={30} stroke="rgba(46,125,50,0.15)" strokeWidth={3} fill="none" />
                  <Circle cx={38} cy={38} r={30} stroke={colors.green} strokeWidth={3} fill="none" strokeLinecap="round" strokeDasharray={`${RING} ${RING}`} strokeDashoffset={RING * (1 - (page + 1) / slides.length)} rotation={-90} origin="38, 38" />
                </Svg>
              )}
              <View style={[styles.nextInner, last && styles.nextInnerWide]}>
                {last && <Text style={styles.nextText}>Get started</Text>}
                <Ionicons name="arrow-forward" size={22} color={colors.white} />
              </View>
            </Pressable>
          </MotiView>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: colors.cream, overflow: 'hidden' },
  blob: { position: 'absolute', width: 280, height: 280, borderRadius: 140 },
  header: { paddingHorizontal: 22, paddingTop: 6, height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandName: { color: colors.green, fontSize: 22, fontWeight: '900', letterSpacing: -0.6 },
  brandAccent: { color: colors.yellowDeep },
  skip: { color: colors.muted, fontWeight: '800', fontSize: 15, padding: 8 },
  slide: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  stack: { alignItems: 'center', justifyContent: 'center' },
  ghost: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 36, borderWidth: 1, borderColor: 'rgba(19,32,26,0.06)' },
  frame: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 36, overflow: 'hidden', borderWidth: 7, borderColor: '#FFFFFF', backgroundColor: colors.line,
    shadowColor: '#1B4D22', shadowOpacity: 0.2, shadowRadius: 24, shadowOffset: { width: 0, height: 14 }, elevation: 10,
  },
  copy: { marginTop: 34, paddingHorizontal: 32, alignSelf: 'stretch' },
  title: { color: colors.ink, fontSize: 36, lineHeight: 40, fontWeight: '900', letterSpacing: -1 },
  body: { marginTop: 10, color: colors.muted, fontSize: 16, lineHeight: 23 },
  footer: { paddingHorizontal: 28, paddingBottom: 14, paddingTop: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { height: 8, borderRadius: 4, backgroundColor: colors.green },
  nextWrap: { height: 76, alignItems: 'flex-end', justifyContent: 'center' },
  next: { width: '100%', height: 76, alignItems: 'center', justifyContent: 'center' },
  nextInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 },
  nextInnerWide: { width: '100%', height: 60, borderRadius: 30 },
  nextText: { color: colors.white, fontSize: 17, fontWeight: '900' },
});
