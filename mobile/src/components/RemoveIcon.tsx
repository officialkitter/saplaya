import Svg, { Path } from 'react-native-svg';

/** Saplaya's delete / remove mark: the same straight-sided bin as the website, in outline. */
export function RemoveIcon({ size = 18, color, strokeWidth = 1.75 }: { size?: number; color: string; strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d="M9.75 3.75h4.5" />
      <Path d="M4.5 6.75h15" />
      <Path d="M6.75 6.75v11.5a2 2 0 0 0 2 2h6.5a2 2 0 0 0 2-2V6.75" />
      <Path d="M10.25 10.75v5.5M13.75 10.75v5.5" />
    </Svg>
  );
}
