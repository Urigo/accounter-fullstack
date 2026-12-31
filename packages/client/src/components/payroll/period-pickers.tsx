import type { ReactElement } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addMonths, toPayrollMonth, type PayrollMonth } from '../../helpers/payroll.js';
import { t } from '../../i18n/index.js';
import { MonthPickerInput } from '../common/inputs/month-picker-input.js';
import { Button } from '../ui/button.js';

type PayrollMonthInputProps = {
  /** Null while no month is picked yet. */
  month: PayrollMonth | null;
  onChange: (month: PayrollMonth) => void;
  label?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
};

/**
 * A month picked from a grid, the app's common month input. Not a native month input: typing a
 * year there reports each partial value ("0002") as a month, which moved the screen mid-typing.
 */
export function PayrollMonthInput({
  month,
  onChange,
  label,
  id,
  className = 'w-40',
  disabled,
}: PayrollMonthInputProps): ReactElement {
  const [year, monthNumber] = month?.split('-').map(Number) ?? [];
  return (
    <MonthPickerInput
      id={id}
      label={label}
      className={className}
      disabled={disabled}
      value={month ? new Date(year, monthNumber - 1, 1) : null}
      onChange={date => {
        if (date) {
          onChange(toPayrollMonth(date));
        }
      }}
    />
  );
}

type MonthPickerProps = {
  month: PayrollMonth;
  onChange: (month: PayrollMonth) => void;
  label?: string;
};

/** A month with previous / next steps, the way payroll is worked through. */
export function MonthStepper({
  month,
  onChange,
  label = t('Month'),
}: MonthPickerProps): ReactElement {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon"
        className="size-8"
        aria-label={t('Previous month')}
        onClick={() => onChange(addMonths(month, -1))}
      >
        <ChevronLeft className="size-4 rtl:rotate-180" />
      </Button>
      <PayrollMonthInput month={month} onChange={onChange} />
      <Button
        variant="outline"
        size="icon"
        className="size-8"
        aria-label={t('Next month')}
        onClick={() => onChange(addMonths(month, 1))}
      >
        <ChevronRight className="size-4 rtl:rotate-180" />
      </Button>
    </div>
  );
}

type YearPickerProps = {
  year: number;
  onChange: (year: number) => void;
};

export function YearStepper({ year, onChange }: YearPickerProps): ReactElement {
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon"
        className="size-8"
        aria-label={t('Previous year')}
        onClick={() => onChange(year - 1)}
      >
        <ChevronLeft className="size-4 rtl:rotate-180" />
      </Button>
      <span className="w-14 text-center font-medium tabular-nums" aria-live="polite">
        {year}
      </span>
      <Button
        variant="outline"
        size="icon"
        className="size-8"
        aria-label={t('Next year')}
        onClick={() => onChange(year + 1)}
      >
        <ChevronRight className="size-4 rtl:rotate-180" />
      </Button>
    </div>
  );
}
