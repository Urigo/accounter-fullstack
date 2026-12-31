import type { ReactElement } from 'react';
import { Toggle } from '@/components/ui/toggle.js';
import { t } from '../../i18n/index.js';
import { YearPickerInput } from '../common/inputs/year-picker-input.js';
import { clampYear, type EntityYear } from './use-entity-year.js';

interface Props {
  year: EntityYear;
  onChange: (year: EntityYear) => void;
  /** The first year the picker offers; no lower bound when omitted */
  minYear?: number;
  /** The last year the picker offers; no upper bound when omitted */
  maxYear?: number;
}

/**
 * Year filter of an entity page section: a year picker and an "All years" toggle. Picking a year
 * selects it, pressing the toggle selects all years, and releasing it goes to the current year,
 * clamped to `[minYear, maxYear]`.
 *
 * Pass the bounds `useEntityYear` returns: they already include the selected year.
 */
export function EntityYearFilter({ year, onChange, minYear, maxYear }: Props): ReactElement {
  const isAll = year === 'all';

  const releaseYear = (): number =>
    clampYear(
      new Date().getFullYear(),
      minYear ?? Number.NEGATIVE_INFINITY,
      maxYear ?? Number.POSITIVE_INFINITY,
    );

  return (
    <div className="flex items-end gap-2" data-testid="entity-year-filter">
      <YearPickerInput
        label={t('Year')}
        className="w-32"
        value={isAll ? null : new Date(year, 0, 1)}
        onChange={date => date && onChange(date.getFullYear())}
        minDate={minYear === undefined ? undefined : new Date(minYear, 0, 1)}
        maxDate={maxYear === undefined ? undefined : new Date(maxYear, 0, 1)}
        defaultDate={isAll ? new Date(releaseYear(), 0, 1) : undefined}
      />
      <Toggle
        variant="outline"
        pressed={isAll}
        onPressedChange={pressed => onChange(pressed ? 'all' : releaseYear())}
      >
        {t('All years')}
      </Toggle>
    </div>
  );
}
