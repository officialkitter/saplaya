import React from 'react';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';

/** Saplaya Intelligence mark: green disc, yellow ring, white sprout and "AI". Same as the website. */
export default function IntelligenceMark({ size = 32 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx="50" cy="50" r="47" fill="#2E7D32" stroke="#FFD54F" strokeWidth="3.5" />
      <Circle cx="50" cy="50" r="41" fill="none" stroke="#FFD54F" strokeOpacity="0.55" strokeWidth="1" />
      <G fill="none" stroke="#FFFFFF" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round">
        <Path d="M45 29 V71" />
        <Path d="M45.6 45.5 C46.2 36 52.5 30.2 61 29.8 C60.5 38.4 54 44.7 45.6 45.5 Z" />
        <Path d="M44.4 56.5 C44 48.2 38.6 41.9 30 41 C30.5 49.2 36 55.7 44.4 56.5 Z" />
      </G>
      <SvgText x="66.5" y="71" textAnchor="middle" fontSize="14.5" fontWeight="700" fill="#FFD54F" fontFamily="Georgia" letterSpacing="1">AI</SvgText>
    </Svg>
  );
}
