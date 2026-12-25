import type { SVGProps } from 'react';
import { NAV_ICONS, type NavIconName } from '@/lib/nav-icon-paths';

type Props = Omit<SVGProps<SVGSVGElement>, 'name'> & { size?: number; strokeWidth?: number };

/** Draws one icon from the shared Saplaya line set in the current text colour. */
export function NavIcon({ name, size = 24, strokeWidth = 1.75, ...rest }: Props & { name: NavIconName }) {
  const shape = NAV_ICONS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      {...rest}
    >
      {shape.paths.map((d) => <path key={d} d={d} />)}
      {shape.circles?.map(([cx, cy, r]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />)}
      {shape.fills?.map((d) => <path key={d} d={d} fill="currentColor" stroke="none" />)}
    </svg>
  );
}

/** A component with the same call shape as a lucide icon, for menus that take an icon component. */
export type NavIconComponent = (props: { size?: number; className?: string; 'aria-hidden'?: boolean; strokeWidth?: number }) => JSX.Element;

export function navIcon(name: NavIconName): NavIconComponent {
  const Component: NavIconComponent = (props) => <NavIcon name={name} {...props} />;
  return Component;
}
