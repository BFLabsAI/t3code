import type { SVGProps } from "react";

/** The app's mark in icon slots: "BF" set as text, filled with the current color. */
export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <text
        x="12"
        y="12"
        dominantBaseline="central"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="inherit"
        fontSize="13"
        fontWeight="600"
        letterSpacing="-0.5"
      >
        BF
      </text>
    </svg>
  );
}
