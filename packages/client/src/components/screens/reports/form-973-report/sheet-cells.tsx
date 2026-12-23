import type { ReactElement, ReactNode } from 'react';
import { cn } from '../../../../lib/utils.js';
import { CheckBox } from '../tax-form-print-kit/index.js';
import { CellMarker } from './cell-marker.js';
import { isChecked, type CellView } from './helpers.js';

/** Pieces of the sheet shared by its parts: a value with its on-screen marking, a ticked box */

export const NBSP = <>&nbsp;</>;

/** A value of the form, with the on-screen marking of where it came from and the override click */
export function Value({
  cell,
  className,
  children,
}: {
  cell: CellView;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <span className={cn('relative inline-block', className)}>
      {children}
      <span className="print:hidden">
        <CellMarker cell={cell} />
      </span>
    </span>
  );
}

/** The box of a checkbox cell with its caption */
export function BoxOption({ cell, label }: { cell: CellView; label: string }): ReactElement {
  return (
    <Value cell={cell} className="flex items-center gap-1">
      <CheckBox checked={isChecked(cell)} /> {label}
    </Value>
  );
}
