import type { ReactElement } from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { t } from '../../../i18n/index.js';
import type { VatReportFilter } from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';
import { PCNGenerator } from './pcn-generator.js';

/**
 * Whether the month can be filed: the number of charges to fix first, or "ready", and the PCN874
 * file beside it. The file can be generated either way; the count says what it would leave out.
 */
export function FilingStatus({
  toFix,
  filter,
  isLoading,
}: {
  toFix: number;
  filter: VatReportFilter;
  isLoading: boolean;
}): ReactElement {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3">
      {toFix > 0 ? (
        <a href="#to-fix-before-filing" className="flex items-center gap-2 text-sm font-medium">
          <CircleAlert className="size-5 text-destructive" />
          {toFix === 1
            ? t('1 charge to fix before filing')
            : t('{count} charges to fix before filing', { count: toFix })}
        </a>
      ) : (
        <span className="flex items-center gap-2 text-sm font-medium">
          <CircleCheck className="size-5 text-green-600" />
          {t('Ready to file')}
        </span>
      )}
      <PCNGenerator filter={filter} isLoading={isLoading} labelled />
    </div>
  );
}
