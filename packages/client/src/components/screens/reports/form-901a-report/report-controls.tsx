import type { ReactElement } from 'react';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { selectableForm901aYears } from './helpers.js';

type Props = {
  year: number;
  onYearChange: (year: number) => void;
};

/** The tax year to report on. On screen only */
export function ReportControls({ year, onYearChange }: Props): ReactElement {
  return (
    <div
      data-testid="report-controls"
      className="flex flex-wrap items-end gap-6 rounded-xl border bg-white p-4 shadow-sm print:hidden"
    >
      <div className="space-y-1.5">
        <Label>Tax year</Label>
        <Select value={String(year)} onValueChange={value => onYearChange(Number(value))}>
          <SelectTrigger className="w-28">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {selectableForm901aYears().map(option => (
              <SelectItem key={option} value={String(option)}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
