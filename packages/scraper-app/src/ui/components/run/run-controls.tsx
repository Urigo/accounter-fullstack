import { useId, type ReactElement } from 'react';
import { format, isValid, parseISO, subMonths } from 'date-fns';
import { Play } from 'lucide-react';
import { plural } from '../../lib/format.js';
import { Button, Card, Input, Spinner } from '../accounter.js';
import { SegmentedControl } from '../honeycomb.js';

export type RunRange =
  { kind: 'months'; months: number } | { kind: 'dates'; from: string; to: string };

const isoDay = (date: Date) => format(date, 'yyyy-MM-dd');

/** What is wrong with a range, for a person to correct; null when a run can take it. */
export function rangeProblem(range: RunRange): string | null {
  if (range.kind === 'months') {
    const { months } = range;
    // Too large a number leads to no date at all.
    const usable = Number.isInteger(months) && months > 0 && isValid(subMonths(new Date(), months));
    return usable ? null : 'Give a whole number of months.';
  }
  if (!range.from) return 'Choose the first day to read.';
  if (range.to && range.to < range.from) return 'The last day is before the first.';
  return null;
}

/**
 * The days a range covers, as a run takes them: none for a range with a problem. An open end is
 * left to the server.
 */
export function rangeDates(range: RunRange): { dateFrom?: string; dateTo?: string } {
  if (rangeProblem(range)) return {};
  if (range.kind === 'months') return { dateFrom: isoDay(subMonths(new Date(), range.months)) };
  return { dateFrom: range.from, ...(range.to && { dateTo: range.to }) };
}

const readable = (day: string) => {
  const date = parseISO(day);
  return isValid(date) ? format(date, 'd MMM yyyy') : day;
};

/** What to read, and the button that starts it. */
export function RunControls({
  range,
  defaultMonths,
  onRangeChange,
  selectedCount,
  running,
  progress,
  disabled,
  onRun,
}: {
  range: RunRange;
  defaultMonths: number;
  onRangeChange: (range: RunRange) => void;
  selectedCount: number;
  running: boolean;
  /** How many of the run's sources have ended. */
  progress: { done: number; total: number };
  disabled: boolean;
  onRun: () => void;
}): ReactElement {
  const id = useId();
  const problem = rangeProblem(range);
  const { dateFrom, dateTo } = rangeDates(range);

  return (
    <Card className="flex flex-wrap items-center gap-x-5 gap-y-4 rounded-hc-lg p-4">
      <SegmentedControl
        label="What to read"
        value={range.kind}
        disabled={running}
        options={[
          { value: 'months', label: 'Months' },
          { value: 'dates', label: 'Dates' },
        ]}
        onChange={kind =>
          onRangeChange(
            kind === 'months'
              ? { kind, months: defaultMonths }
              : { kind, from: rangeDates(range).dateFrom ?? '', to: '' },
          )
        }
      />

      {range.kind === 'months' ? (
        <div className="flex items-center gap-2 text-sm">
          <label htmlFor={`${id}-months`}>Last</label>
          <Input
            id={`${id}-months`}
            type="number"
            min={1}
            className="w-16 bg-hc-surface text-center tabular-nums"
            aria-label="Months to read"
            aria-invalid={problem !== null}
            disabled={running}
            value={Number.isNaN(range.months) ? '' : range.months}
            onChange={event =>
              onRangeChange({ kind: 'months', months: event.target.valueAsNumber })
            }
          />
          <span>{range.months === 1 ? 'month' : 'months'}</span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Input
            type="date"
            className="w-40 bg-hc-surface"
            aria-label="First day"
            aria-invalid={problem !== null}
            disabled={running}
            value={range.from}
            onChange={event => onRangeChange({ ...range, from: event.target.value })}
          />
          <span>to</span>
          <Input
            type="date"
            className="w-40 bg-hc-surface"
            aria-label="Last day"
            disabled={running}
            value={range.to}
            onChange={event => onRangeChange({ ...range, to: event.target.value })}
          />
        </div>
      )}

      <p className="min-w-40 flex-1 text-sm text-hc-fg-2">
        {problem ? (
          <span role="alert" className="text-hc-danger">
            {problem}
          </span>
        ) : (
          <>
            {readable(dateFrom!)} to {dateTo ? readable(dateTo) : 'today'}
          </>
        )}
      </p>

      <Button disabled={disabled || running || problem !== null} onClick={onRun}>
        {running ? (
          <>
            <Spinner /> {progress.done} of {progress.total} done
          </>
        ) : (
          <>
            <Play aria-hidden="true" />
            {selectedCount === 0 ? 'Run' : `Run ${plural(selectedCount, 'source')}`}
          </>
        )}
      </Button>
    </Card>
  );
}
