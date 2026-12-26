import type { CSSProperties, ReactElement } from 'react';
import { cn } from '@/lib/utils.js';

/**
 * The Accounter abacus, inlined so its six beads can move. Every few seconds the beads nudge along
 * their rods as if counting, and hovering or focusing a brand link makes them do a quick tap.
 * With reduced motion (or without JS, for the page-level effects) it is the static mark.
 */
const BEADS = [
  { cx: 250, cy: 145, nudge: -32 },
  { cx: 400, cy: 145, nudge: 24 },
  { cx: 200, cy: 300, nudge: -22 },
  { cx: 300, cy: 300, nudge: -14 },
  { cx: 400, cy: 300, nudge: 22 },
  { cx: 350, cy: 450, nudge: 30 },
];

export function AccounterMark({ className }: { className?: string }): ReactElement {
  return (
    <svg
      viewBox="0 0 600 600"
      shapeRendering="geometricPrecision"
      textRendering="geometricPrecision"
      aria-hidden="true"
      focusable="false"
      className={cn('pub-mark', className)}
    >
      <rect x="75" y="107" width="50" height="386" fill="#fff" stroke="#000" strokeWidth="14" />
      <rect x="475" y="107" width="50" height="386" fill="#fff" stroke="#000102" strokeWidth="14" />
      <ellipse cx="500" cy="500" rx="25" ry="25" fill="#fff" stroke="#000102" strokeWidth="14" />
      <ellipse cx="500" cy="100" rx="25" ry="25" fill="#fff" stroke="#000102" strokeWidth="14" />
      <rect x="482.5" y="100" width="35" height="400" fill="#fff" stroke="#fff" />
      <ellipse cx="100" cy="500" rx="25" ry="25" fill="#fff" stroke="#000102" strokeWidth="14" />
      <ellipse cx="100" cy="100" rx="25" ry="25" fill="#fff" stroke="#000" strokeWidth="14" />
      <rect x="82.5" y="100" width="35" height="400" fill="#fff" stroke="#fff" />
      <line x1="125" y1="450" x2="475" y2="450" fill="none" stroke="#000102" strokeWidth="14" />
      <line x1="125" y1="300" x2="475" y2="300" fill="none" stroke="#000102" strokeWidth="14" />
      <line x1="125" y1="145" x2="475" y2="145" fill="none" stroke="#000102" strokeWidth="14" />
      {BEADS.map((bead, index) => (
        <ellipse
          key={index}
          cx={bead.cx}
          cy={bead.cy}
          rx="45"
          ry="45"
          fill="#000"
          strokeWidth="0"
          className="pub-mark-bead"
          style={{ '--nudge': `${bead.nudge}px`, '--i': index } as CSSProperties}
        />
      ))}
    </svg>
  );
}
