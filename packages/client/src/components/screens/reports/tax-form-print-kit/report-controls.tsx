import type { ReactElement, ReactNode } from 'react';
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
  /**
   * The companies the report can be run for. The picker shows only when there is more than one
   * and `onOwnerChange` is set; a report that always runs for the active business omits both.
   */
  owners?: readonly { id: string; name: string }[];
  ownerId?: string;
  onOwnerChange?: (ownerId: string) => void;
  /** Further controls of the report, after the year */
  children?: ReactNode;
};

/** The company (when there is a choice) and the tax year to report on. On screen only */
export function ReportControls({
  year,
  onYearChange,
  years,
  owners,
  ownerId,
  onOwnerChange,
  children,
}: Props): ReactElement {
  const showOwners = onOwnerChange != null && owners != null && owners.length > 1;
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
            {years.map(option => (
              <SelectItem key={option} value={String(option)}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {showOwners && (
        <div className="space-y-1.5">
          <Label>Company</Label>
          <Select value={ownerId} onValueChange={onOwnerChange}>
            <SelectTrigger className="w-56">
              <SelectValue placeholder="Select a company" />
            </SelectTrigger>
            <SelectContent>
              {owners.map(owner => (
                <SelectItem key={owner.id} value={owner.id}>
                  {owner.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {children}
    </div>
  );
}
