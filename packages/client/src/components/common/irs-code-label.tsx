import type { ReactElement } from 'react';
import { formatIrsCode } from '../../helpers/irs-codes.js';
import { cn } from '../../lib/utils.js';

type IrsCodeLabelProps = {
  code: number;
  className?: string;
};

/**
 * Read-only IRS code, shown as `name (code)` from the SHAAM 6111 code lists (`Unknown (code)` for a
 * code outside them). Long names are truncated; the full label is in the tooltip.
 */
export function IrsCodeLabel({ code, className }: IrsCodeLabelProps): ReactElement {
  const label = formatIrsCode(code);
  return (
    <span className={cn('block max-w-64 truncate', className)} title={label}>
      {label}
    </span>
  );
}
