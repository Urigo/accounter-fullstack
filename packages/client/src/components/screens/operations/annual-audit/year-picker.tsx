import type { ReactElement } from 'react';
import { listYearsLatestFirst } from '../../../../hooks/use-business-year-range.js';
import { useReportYearBounds } from '../../../../hooks/use-report-year-bounds.js';
import { t } from '../../../../i18n/index.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';

interface YearPickerProps {
  value?: number;
  onChange: (value: number) => void;
  /** The first year offered; the business's first year when omitted */
  minYear?: number;
  /** The last year offered; the current year when omitted */
  maxYear?: number;
}

/**
 * The annual audit's year select: the business's years, latest first. The selected year is always
 * listed, even outside them (e.g. a linked audit of an earlier year).
 */
export function YearPicker({ value, onChange, minYear, maxYear }: YearPickerProps): ReactElement {
  const bounds = useReportYearBounds({ minYear, maxYear, keepYears: [value] });
  const availableYears = listYearsLatestFirst(bounds).map(String);

  return (
    <Select
      value={typeof value === 'number' ? String(value) : undefined}
      onValueChange={year => onChange(Number(year))}
    >
      <SelectTrigger className="w-full">
        <SelectValue
          placeholder={t('Select year ({min}-{max})', { min: bounds.minYear, max: bounds.maxYear })}
        />
      </SelectTrigger>
      <SelectContent>
        {availableYears.map(year => (
          <SelectItem key={year} value={year}>
            {year}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
