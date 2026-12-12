import type { ReactElement } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  addMonths,
  formatMonth,
  isPayrollMonth,
  type PayrollMonth,
} from '../../helpers/payroll.js';
import { Button } from '../ui/button.js';
import { Input } from '../ui/input.js';

type MonthPickerProps = {
  month: PayrollMonth;
  onChange: (month: PayrollMonth) => void;
  label?: string;
};

/** A month with previous / next steps, the way payroll is worked through. */
export function MonthStepper({ month, onChange, label = 'Month' }: MonthPickerProps): ReactElement {
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon"
        className="size-8"
        aria-label="Previous month"
        onClick={() => onChange(addMonths(month, -1))}
      >
        <ChevronLeft className="size-4" />
      </Button>
      <Input
        type="month"
        aria-label={label}
        title={formatMonth(month)}
        className="h-8 w-40"
        value={month}
        onChange={event => {
          if (isPayrollMonth(event.target.value)) {
            onChange(event.target.value);
          }
        }}
      />
      <Button
        variant="outline"
        size="icon"
        className="size-8"
        aria-label="Next month"
        onClick={() => onChange(addMonths(month, 1))}
      >
        <ChevronRight className="size-4" />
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
        aria-label="Previous year"
        onClick={() => onChange(year - 1)}
      >
        <ChevronLeft className="size-4" />
      </Button>
      <span className="w-14 text-center font-medium tabular-nums" aria-live="polite">
        {year}
      </span>
      <Button
        variant="outline"
        size="icon"
        className="size-8"
        aria-label="Next year"
        onClick={() => onChange(year + 1)}
      >
        <ChevronRight className="size-4" />
      </Button>
    </div>
  );
}
