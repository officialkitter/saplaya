import type { SVGProps } from 'react';

type Props = Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> & { size?: number; strokeWidth?: number };

/**
 * Saplaya's delete / remove mark: a straight-sided bin with a flat lid and a small handle, drawn
 * in the same outline weight as the rest of the icon set. Takes the colour of the text around it,
 * so it reads as a calm action and only turns red where the surrounding control says so.
 */
export function RemoveIcon({ size = 18, strokeWidth = 1.75, ...rest }: Props) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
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
      <path d="M9.75 3.75h4.5" />
      <path d="M4.5 6.75h15" />
      <path d="M6.75 6.75v11.5a2 2 0 0 0 2 2h6.5a2 2 0 0 0 2-2V6.75" />
      <path d="M10.25 10.75v5.5M13.75 10.75v5.5" />
    </svg>
  );
}
