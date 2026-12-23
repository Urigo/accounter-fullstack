import type { ReactElement, ReactNode } from 'react';
import { getIrsCodeSource } from '../../helpers/irs-codes.js';
import { t } from '../../i18n/index.js';
import { Badge } from '../ui/badge.js';
import { IrsCodeLabel } from './irs-code-label.js';

type IrsCodeWithSourceProps = {
  /** The tax category's or business's own IRS code */
  irsCode: number | null | undefined;
  /** Its sort code's default IRS code */
  defaultIrsCode: number | null | undefined;
  /** Shown when there is neither */
  emptyLabel?: ReactNode;
};

/**
 * The IRS code a tax category or business reports under, for a table cell: its own, or else its
 * sort code's default. A code derived from the sort code (the common case) is muted, and an own
 * code that repeats the sort code's default is marked as a redundant override.
 */
export function IrsCodeWithSource({
  irsCode,
  defaultIrsCode,
  emptyLabel = '—',
}: IrsCodeWithSourceProps): ReactElement {
  switch (getIrsCodeSource(irsCode, defaultIrsCode)) {
    case 'none':
      return <span>{emptyLabel}</span>;
    case 'derived':
      return (
        <span
          className="flex items-center gap-1 text-gray-500"
          data-irs-code-source="derived"
          title={t('Sort code default')}
        >
          <IrsCodeLabel code={defaultIrsCode!} />
        </span>
      );
    case 'redundant':
      return (
        <span className="flex items-center gap-1" data-irs-code-source="redundant">
          <IrsCodeLabel code={irsCode!} />
          <Badge
            variant="outline"
            className="border-amber-500 text-amber-700"
            title={t('The sort code already defaults to this IRS code: the override is redundant')}
          >
            {t('Redundant')}
          </Badge>
        </span>
      );
    case 'override':
      return <IrsCodeLabel code={irsCode!} />;
  }
}
