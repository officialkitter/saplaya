import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import { NAV_ICONS, type NavIconName } from '../lib/nav-icon-paths';

/** Draws one icon from the shared Saplaya line set (the same drawings the website uses). */
export function NavIcon({ name, size = 24, color, strokeWidth = 1.75 }: { name: NavIconName; size?: number; color: string; strokeWidth?: number }) {
  const shape = NAV_ICONS[name];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {shape.paths.map((d) => (
        <Path key={d} d={d} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ))}
      {shape.circles?.map(([cx, cy, r]) => (
        <Circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} stroke={color} strokeWidth={strokeWidth} fill="none" />
      ))}
      {shape.fills?.map((d) => <Path key={d} d={d} fill={color} />)}
    </Svg>
  );
}
