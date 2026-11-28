import { useId } from "react";
import type { ObligationKind } from "./status";

interface RungGlyphProps {
  kind: ObligationKind;
  size?: number;
}

const SIZE = 14;

/**
 * Small SVG glyph indicating obligation/claim standing in the docket rail.
 * - violated: brick X circle
 * - pending: open circle (graphite)
 * - measured: half-filled circle (measured teal, left half solid)
 * - certified-numeric: hatched fill circle (measured teal)
 */
export function RungGlyph({ kind, size = SIZE }: RungGlyphProps): JSX.Element {
  const uid = useId();
  const r = size / 2;
  const cx = r;
  const cy = r;
  const inner = r - 1;

  if (kind === "violated") {
    return (
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-label="violated"
        className="v-rung-glyph v-rung-glyph--violated"
      >
        <circle cx={cx} cy={cy} r={inner} fill="rgba(158,56,44,0.15)" stroke="#9e382c" strokeWidth="1.5" />
        <line x1={r - 2.5} y1={r - 2.5} x2={r + 2.5} y2={r + 2.5} stroke="#9e382c" strokeWidth="1.5" strokeLinecap="round" />
        <line x1={r + 2.5} y1={r - 2.5} x2={r - 2.5} y2={r + 2.5} stroke="#9e382c" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === "pending") {
    return (
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-label="pending"
        className="v-rung-glyph v-rung-glyph--pending"
      >
        <circle cx={cx} cy={cy} r={inner} fill="none" stroke="#586573" strokeWidth="1.5" />
      </svg>
    );
  }

  if (kind === "measured") {
    return (
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-label="measured"
        className="v-rung-glyph v-rung-glyph--measured"
      >
        <circle cx={cx} cy={cy} r={inner} fill="none" stroke="#15706b" strokeWidth="1.5" />
        {/* Left half filled */}
        <path
          d={`M ${cx} ${cy - inner} A ${inner} ${inner} 0 0 0 ${cx} ${cy + inner} Z`}
          fill="#15706b"
        />
      </svg>
    );
  }

  // certified-numeric: hatched fill with unique IDs to avoid defs collisions
  const hatchId = `${uid}-hatch`;
  const clipId = `${uid}-clip`;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-label="certified-numeric"
      className="v-rung-glyph v-rung-glyph--certified"
    >
      <defs>
        <pattern id={hatchId} patternUnits="userSpaceOnUse" width="3" height="3" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="3" stroke="#15706b" strokeWidth="1" />
        </pattern>
        <clipPath id={clipId}>
          <circle cx={cx} cy={cy} r={inner} />
        </clipPath>
      </defs>
      <circle cx={cx} cy={cy} r={inner} fill={`url(#${hatchId})`} clipPath={`url(#${clipId})`} />
      <circle cx={cx} cy={cy} r={inner} fill="none" stroke="#15706b" strokeWidth="1.5" />
    </svg>
  );
}
