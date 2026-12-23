import type { ReactElement, ReactNode } from 'react';
import { t } from '../../../../i18n/index.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';

type Props = {
  year: number;
  onYearChange: (year: number) => void;
  /** The years to pick from, latest first (each form has its own first year) */
  years: readonly number[];
  /** Further controls of the report, after the year */
  children?: ReactNode;
};

/**
 * The tax year to report on, and any further controls of the report. On screen only. The forms of
 * the kit run on the active business, so there is no company picker.
 */
export function ReportControls({ year, onYearChange, years, children }: Props): ReactElement {
  return (
    <div
      data-testid="report-controls"
      className="flex flex-wrap items-end gap-6 rounded-xl border bg-white p-4 shadow-sm print:hidden"
    >
      <div className="space-y-1.5">
        <Label>{t('Tax year')}</Label>
        <Select value={String(year)} onValueChange={value => onYearChange(Number(value))}>
          <SelectTrigger className="w-28">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {years.map(option => (
              <SelectItem key={option} value={String(option)}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {children}
    </div>
  );
}
