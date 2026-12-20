import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

/**
 * The Saplaya logo, built stroke by stroke from its own artwork (web/public/saplaya-round.svg):
 * the gold ring, the green disc, the stem, both leaves and the sun-dot. Nothing is redrawn;
 * the same paths simply appear in order.
 *
 * mode "intro": plays once (splash). mode "loop": the strokes grow and settle again (loading).
 */
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

const RING = 2 * Math.PI * 460;
const STEM = 438;
const LEAF_LEFT = 560;
const LEAF_RIGHT = 580;

const GREEN = '#2E7D32';
const GOLD = '#FFD54F';
const SUN = '#FFB300';
const CREAM = '#F9FBF7';

const clamp = (value: number) => {
  'worklet';
  return Math.min(1, Math.max(0, value));
};

export default function LogoDraw({ size = 120, mode = 'intro', onDone }: { size?: number; mode?: 'intro' | 'loop'; onDone?: () => void }) {
  // One clock drives every part, so the parts always stay in step.
  const t = useSharedValue(0);
  const pop = useSharedValue(0);

  useEffect(() => {
    if (mode === 'intro') {
      t.value = withTiming(1, { duration: 1500, easing: Easing.bezier(0.33, 0, 0.2, 1) }, (finished) => {
        if (finished && onDone) runOnJS(onDone)();
      });
      pop.value = withDelay(1150, withSpring(1, { damping: 7, stiffness: 170, mass: 0.7 }));
    } else {
      t.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.cubic) }),
          withTiming(1, { duration: 250 }),
          withTiming(0, { duration: 650, easing: Easing.inOut(Easing.cubic) }),
        ),
        -1,
        false,
      );
      pop.value = withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0.82, { duration: 700 })), -1, true);
    }
    return () => { cancelAnimation(t); cancelAnimation(pop); };
  }, [mode, onDone, pop, t]);

  const loop = mode === 'loop';
  const ring = useAnimatedProps(() => ({ strokeDashoffset: loop ? 0 : RING * (1 - clamp(t.value / 0.45)) }));
  const disc = useAnimatedProps(() => ({ r: loop ? 460 : 460 * clamp(interpolate(t.value, [0.12, 0.5], [0, 1])) }));
  const stem = useAnimatedProps(() => ({ strokeDashoffset: STEM * (1 - clamp(interpolate(t.value, loop ? [0, 0.45] : [0.42, 0.66], [0, 1]))) }));
  const leafLeft = useAnimatedProps(() => ({ strokeDashoffset: LEAF_LEFT * (1 - clamp(interpolate(t.value, loop ? [0.3, 0.75] : [0.58, 0.84], [0, 1]))) }));
  const leafRight = useAnimatedProps(() => ({ strokeDashoffset: LEAF_RIGHT * (1 - clamp(interpolate(t.value, loop ? [0.5, 1] : [0.68, 0.95], [0, 1]))) }));
  const dot = useAnimatedProps(() => ({ r: 88 * pop.value }));

  return (
    <View style={{ width: size, height: size }} accessibilityRole="image" accessibilityLabel="Saplaya">
      <Svg width={size} height={size} viewBox="0 0 1024 1024">
        <AnimatedCircle cx={512} cy={512} fill={GREEN} animatedProps={disc} />
        <AnimatedCircle cx={512} cy={512} r={460} fill="none" stroke={GOLD} strokeWidth={18} strokeDasharray={`${RING} ${RING}`} strokeLinecap="round" rotation={-90} origin="512, 512" animatedProps={ring} />
        <AnimatedPath d="M512 756V318" fill="none" stroke="#FFFFFF" strokeWidth={42} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${STEM} ${STEM}`} animatedProps={stem} />
        <AnimatedPath d="M512 604C414 604 346 535 346 426c99 0 166 69 166 178Z" fill="none" stroke="#FFFFFF" strokeWidth={42} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${LEAF_LEFT} ${LEAF_LEFT}`} animatedProps={leafLeft} />
        <AnimatedPath d="M512 496c0-103 73-176 176-176 0 103-73 176-176 176Z" fill="none" stroke="#FFFFFF" strokeWidth={42} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${LEAF_RIGHT} ${LEAF_RIGHT}`} animatedProps={leafRight} />
        <AnimatedCircle cx={758} cy={752} fill={SUN} stroke={CREAM} strokeWidth={22} animatedProps={dot} />
      </Svg>
    </View>
  );
}
