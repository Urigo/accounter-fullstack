import type { ReactElement } from 'react';
import { Toggle } from '@/components/ui/toggle.js';
import { YearPickerInput } from '../common/inputs/year-picker-input.js';
import { MAX_ENTITY_YEAR, MIN_ENTITY_YEAR, type EntityYear } from './use-entity-year.js';

interface Props {
  year: EntityYear;
  onChange: (year: EntityYear) => void;
}

/**
 * Year filter of an entity page section: a year picker and an "All years" toggle. Picking a year
 * selects it, pressing the toggle selects all years, and releasing it goes to the current year.
 */
export function EntityYearFilter({ year, onChange }: Props): ReactElement {
  const isAll = year === 'all';

  return (
    <div className="flex items-end gap-2" data-testid="entity-year-filter">
      <YearPickerInput
        label="Year"
        className="w-32"
        value={isAll ? null : new Date(year, 0, 1)}
        onChange={date => date && onChange(date.getFullYear())}
        minDate={new Date(MIN_ENTITY_YEAR, 0, 1)}
        maxDate={new Date(MAX_ENTITY_YEAR, 0, 1)}
        defaultDate={isAll ? new Date() : undefined}
      />
      <Toggle
        variant="outline"
        pressed={isAll}
        onPressedChange={pressed => onChange(pressed ? 'all' : new Date().getFullYear())}
      >
        All years
      </Toggle>
    </div>
  );
}
