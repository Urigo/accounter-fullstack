import type { ReactElement, ReactNode } from 'react';
import { formatMonthYear } from '../../../helpers/dates.js';

/** How a series is drawn, for its mark beside its name. A block, unless one of the others is set. */
interface SeriesLook {
  color: string;
  /** Set for a line: its dash pattern, empty when it is solid */
  dash?: string;
  /** Set for a triangle: where it points */
  shape?: 'up' | 'down';
}

export function SeriesMark({ color, dash, shape }: SeriesLook): ReactElement {
  if (shape) {
    return (
      <svg aria-hidden className="size-2.5 shrink-0" viewBox="0 0 10 10">
        <path d={shape === 'up' ? 'M5 0 L10 10 L0 10 Z' : 'M5 10 L10 0 L0 0 Z'} fill={color} />
      </svg>
    );
  }
  return dash === undefined ? (
    <span
      aria-hidden
      className="inline-block size-2.5 shrink-0 rounded-sm"
      style={{ backgroundColor: color }}
    />
  ) : (
    <svg aria-hidden className="h-0.5 w-4 shrink-0" viewBox="0 0 16 2">
      <line x1="0" y1="1" x2="16" y2="1" stroke={color} strokeWidth="2" strokeDasharray={dash} />
    </svg>
  );
}

export interface LegendItem extends SeriesLook {
  key: string;
  label: string;
}

/** An amount inside a sentence: kept left to right, or its minus sign moves in Hebrew. */
export const isolated = (amount: string): string => `\u2066${amount}\u2069`;

/** A chart with its main finding in words, its legend and a line on what it counts. */
export function ChartFigure({
  testId,
  finding,
  note,
  legend,
  children,
}: {
  testId: string;
  finding?: string | null;
  note: string;
  legend: readonly LegendItem[];
  children: ReactNode;
}): ReactElement {
  return (
    <figure className="space-y-3" data-testid={testId}>
      <figcaption className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          {finding && <span className="text-lg font-semibold">{finding}</span>}
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {legend.map(({ key, label, ...look }) => (
              <li key={key} className="inline-flex items-center gap-2">
                <SeriesMark {...look} />
                {label}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-muted-foreground">{note}</p>
      </figcaption>
      {children}
    </figure>
  );
}

/** One series in a tooltip: its mark, its name and its value. */
export function TooltipRow({
  label,
  value,
  ...look
}: SeriesLook & {
  label: string;
  value: string;
}): ReactElement {
  return (
    <div className="flex w-full items-center gap-2">
      <SeriesMark {...look} />
      <span className="text-muted-foreground">{label}</span>
      <span className="ms-auto ps-4 font-mono font-medium tabular-nums">
        <bdi>{value}</bdi>
      </span>
    </div>
  );
}

/** `2026-07` as a month to read */
export function monthLabel(key: string, style: 'long' | 'compact'): string {
  const [year, month] = key.split('-').map(Number);
  return formatMonthYear(new Date(year, month - 1, 1), style);
}
