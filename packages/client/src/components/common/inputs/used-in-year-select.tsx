import type { ReactElement } from 'react';
import { listYearsLatestFirst } from '../../../hooks/use-business-year-range.js';
import { useReportYearBounds } from '../../../hooks/use-report-year-bounds.js';
import { t } from '../../../i18n/index.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';

/** Select value of the "Any year" option, which clears the filter */
const ANY_YEAR = 'any';

interface UsedInYearSelectProps {
  value?: number | null;
  /** Called with `undefined` when "Any year" is picked */
  onChange: (year: number | undefined) => void;
  className?: string;
  ariaLabel?: string;
}

/**
 * Picks the year for a "used in year" filter: the business's years, latest first, after an "Any
 * year" option. The selected year is always listed, even outside them (e.g. from a pasted link).
 */
export function UsedInYearSelect({
  value,
  onChange,
  className,
  ariaLabel = t('Used in year'),
}: UsedInYearSelectProps): ReactElement {
  const bounds = useReportYearBounds({ keepYears: [value] });
  const years = listYearsLatestFirst(bounds);

  return (
    <Select
      value={value == null ? ANY_YEAR : String(value)}
      onValueChange={next => onChange(next === ANY_YEAR ? undefined : Number(next))}
    >
      <SelectTrigger className={className} aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY_YEAR}>{t('Any year')}</SelectItem>
        {years.map(year => (
          <SelectItem key={year} value={String(year)}>
            {year}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
