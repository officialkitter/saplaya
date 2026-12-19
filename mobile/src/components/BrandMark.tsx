import { MotiView } from 'moti';
import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import { useOccasion, type OccasionTheme } from '../lib/occasions';

/**
 * Holiday dress-up worn beside the logo, never drawn into it: the Saplaya logo itself is fixed.
 * Same accessories as the website (web/src/components/ui/Logo.tsx).
 */
function Accessory({ theme, size }: { theme: OccasionTheme; size: number }) {
  const box = Math.round(size * 0.72);
  return (
    <MotiView
      pointerEvents="none"
      from={{ scale: 0, rotate: '18deg' }}
      animate={{ scale: 1, rotate: '18deg' }}
      transition={{ type: 'spring', damping: 10, stiffness: 160, delay: 400 }}
      style={[styles.accessory, { width: box, height: box, top: -box * 0.52, right: -box * 0.34 }]}
    >
      <Svg viewBox="0 0 64 64" width={box} height={box}>
        {theme === 'christmas' && (
          <G>
            <Path d="M8 50 C14 30 26 12 44 10 C50 10 56 16 54 26 C52 20 46 18 42 22 C36 30 36 42 38 50 Z" fill="#C62828" />
            <Path d="M38 50 C36 42 36 30 42 22 C40 30 40 40 44 50 Z" fill="#8E1B1B" opacity={0.5} />
            <Rect x="4" y="46" width="42" height="11" rx="5.5" fill="#FFFFFF" />
            <Circle cx="54" cy="28" r="6.5" fill="#FFFFFF" />
          </G>
        )}
        {theme === 'new_year' && (
          <G>
            <Path d="M14 54 L32 8 L50 54 Z" fill="#2E7D32" />
            <Path d="M20 39 L44 39 L46.5 45.5 L17.5 45.5 Z M25.5 25 L38.5 25 L40.5 30.5 L23.5 30.5 Z" fill="#FFD54F" />
            <Rect x="10" y="52" width="44" height="6" rx="3" fill="#FFD54F" />
            <Circle cx="32" cy="8" r="5" fill="#FFB300" />
          </G>
        )}
        {theme === 'national' && (
          <G>
            <Defs><ClipPath id="flag"><Path d="M13.5 8 H56 V38 H13.5 Z" /></ClipPath></Defs>
            <Rect x="10" y="6" width="3.5" height="54" rx="1.75" fill="#5D4037" />
            <G clipPath="url(#flag)">
              <Path d="M13.5 8 H56 V38 H13.5 Z" fill="#1EB53A" />
              <Path d="M13.5 38 L56 8 V38 Z" fill="#00A3DD" />
              <Path d="M13.5 32 L48 8 H56 V12 L21 38 H13.5 Z" fill="#FCD116" />
              <Path d="M13.5 35 L52 8 H56 V9.5 L17 38 H13.5 Z" fill="#000000" />
            </G>
          </G>
        )}
        {theme === 'eid' && (
          <G>
            <Path d="M40 8 A24 24 0 1 0 56 44 A19 19 0 1 1 40 8 Z" fill="#FFD54F" />
            <Path d="M48 18 l2 5 5 .4 -3.8 3.3 1.2 5 -4.4-2.7 -4.4 2.7 1.2-5 -3.8-3.3 5-.4 Z" fill="#FFB300" />
          </G>
        )}
        {theme === 'celebration' && (
          <G>
            <Path d="M22 34 L14 58 L23 52 L28 60 L32 38 Z M42 34 L50 58 L41 52 L36 60 L32 38 Z" fill="#2E7D32" />
            <Circle cx="32" cy="24" r="17" fill="#FFD54F" />
            <Circle cx="32" cy="24" r="11" fill="none" stroke="#FFB300" strokeWidth={3} />
          </G>
        )}
      </Svg>
    </MotiView>
  );
}

export default function BrandMark({ size = 32, dressed = true }: { size?: number; dressed?: boolean }) {
  const occasion = useOccasion();
  return (
    <View style={{ width: size, height: size }}>
      <View style={[styles.frame, { width: size, height: size, borderRadius: size * 0.26 }]}>
        <Image source={require('../../assets/brand-mark.png')} style={{ width: size, height: size }} resizeMode="contain" />
      </View>
      {dressed && occasion ? <Accessory theme={occasion.theme} size={size} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden' },
  accessory: { position: 'absolute', zIndex: 2 },
});
