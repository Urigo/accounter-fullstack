import { useMemo, type ReactElement } from 'react';
import type { TimelessDateString } from '../../../helpers/dates.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { DatePickerInput } from '../../common/inputs/date-picker-input.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs.js';
import { formatDates } from '../labels.js';
import { EXPENSE_TABS, EXPENSES_PARAMS, type ExpensesFilters, type ExpenseTab } from './filters.js';

const TAB_LABELS: Record<ExpenseTab, string> = {
  waiting: t('Waiting for approval'),
  approved: t('To pay back'),
  paid: t('Paid back'),
  rejected: t('Sent back'),
  all: t('All'),
};

const WHERE_LABELS: Record<ExpensesFilters['where'], string> = {
  all: t('Office and trips'),
  office: t('Office only'),
  trips: t('Trips only'),
};

type Employees = ReadonlyArray<{
  readonly id: string;
  readonly name: string;
  readonly trips: ReadonlyArray<{
    readonly businessTripId: string;
    readonly name: string;
    readonly fromDate: string | null | undefined;
    readonly toDate: string | null | undefined;
  }>;
}>;

/** Changes the address: `onChange` gets the parameters that change, null for one that goes. */
export function ExpensesFilterBar({
  filters,
  employees,
  onChange,
}: {
  filters: ExpensesFilters;
  employees: Employees;
  onChange: (changes: Record<string, string | null>) => void;
}): ReactElement {
  const employeeOptions = useMemo(
    () => employees.map(({ id, name }) => ({ value: id, label: name })),
    [employees],
  );
  const tripOptions = useMemo(() => {
    const trips = employees
      .filter(({ id }) => !filters.employeeId || id === filters.employeeId)
      .flatMap(employee => employee.trips);
    // from the first traveller who leaves to the last who returns
    return [...Map.groupBy(trips, trip => trip.businessTripId)].map(([id, ofTravellers]) => ({
      value: id,
      label: ofTravellers[0].name,
      description: formatDates(
        ofTravellers.flatMap(({ fromDate }) => fromDate ?? []).toSorted()[0] ?? null,
        ofTravellers
          .flatMap(({ toDate }) => toDate ?? [])
          .toSorted()
          .at(-1) ?? null,
      ),
    }));
  }, [employees, filters.employeeId]);

  return (
    <div className="flex flex-col gap-3">
      <Tabs
        value={filters.tab}
        onValueChange={tab => onChange({ [EXPENSES_PARAMS.tab]: tab === 'waiting' ? null : tab })}
      >
        <TabsList className="max-w-full overflow-x-auto">
          {EXPENSE_TABS.map(tab => (
            <TabsTrigger key={tab} value={tab}>
              {TAB_LABELS[tab]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-52">
          <ComboBox
            label={t('Employee')}
            data={employeeOptions}
            value={filters.employeeId}
            onChange={value => onChange({ [EXPENSES_PARAMS.employeeId]: value })}
            placeholder={t('Everyone')}
            clearable
            clearLabel={t('Everyone')}
          />
        </div>
        <div className="w-52">
          <ComboBox
            label={t('Trip')}
            data={tripOptions}
            value={filters.tripId}
            onChange={value => onChange({ [EXPENSES_PARAMS.tripId]: value })}
            placeholder={t('Every trip')}
            clearable
            clearLabel={t('Every trip')}
          />
        </div>
        <div className="flex w-40 flex-col gap-1">
          <Label htmlFor="expenses-where">{t('Office or trips')}</Label>
          <Select
            value={filters.where}
            onValueChange={value =>
              onChange({ [EXPENSES_PARAMS.where]: value === 'all' ? null : value })
            }
          >
            <SelectTrigger id="expenses-where" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(WHERE_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DateField
          id="expenses-from"
          label={t('From')}
          value={filters.from}
          // an empty parameter: cleared by the user, so not the default again
          onChange={from => onChange({ [EXPENSES_PARAMS.from]: from ?? '' })}
        />
        <DateField
          id="expenses-to"
          label={t('To')}
          value={filters.to}
          onChange={to => onChange({ [EXPENSES_PARAMS.to]: to })}
        />
      </div>
    </div>
  );
}

function DateField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: TimelessDateString | null;
  onChange: (value: TimelessDateString | null) => void;
}): ReactElement {
  return (
    <div className="flex w-40 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <DatePickerInput
        id={id}
        value={value ?? undefined}
        onChange={date => onChange(date ?? null)}
      />
    </div>
  );
}
