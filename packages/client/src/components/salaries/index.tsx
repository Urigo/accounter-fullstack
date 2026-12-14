import { useCallback, useContext, useMemo, useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from 'urql';
import { z } from 'zod';
import { AllEmployeesByEmployerDocument, SalaryScreenRecordsDocument } from '../../gql/graphql.js';
import type { TimelessDateString } from '../../helpers/dates.js';
import {
  addMonths,
  formatIls,
  isPayrollMonth,
  splitMonth,
  toPayrollMonth,
  type PayrollMonth,
} from '../../helpers/payroll.js';
import { UserContext } from '../../providers/user-provider.js';
import { decodeFilters, encodeFilters, normalizeFilter } from '../../router/routes.js';
import { EditSalaryRecordModal, InsertSalaryRecordModal } from '../common/index.js';
import { NegatableMultiSelect } from '../common/inputs/negatable-multi-select.js';
import { PageLayout } from '../layout/page-layout.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { Button } from '../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card.js';
import { Input } from '../ui/input.js';
import { Label } from '../ui/label.js';
import { SalariesMonthTable, sumFigures, type SalaryRecord } from './salaries-month-table.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query SalaryScreenRecords(
    $fromDate: TimelessDate!
    $toDate: TimelessDate!
    $employeeIDs: [UUID!]
  ) {
    salaryRecordsByDates(fromDate: $fromDate, toDate: $toDate, employeeIDs: $employeeIDs) {
      month
      employee {
        id
        name
      }
      baseAmount {
        formatted
        raw
      }
      directAmount {
        formatted
        raw
      }
      globalAdditionalHoursAmount {
        formatted
        raw
      }
      bonus {
        formatted
        raw
      }
      gift {
        formatted
        raw
      }
      recovery {
        formatted
        raw
      }
      vacationTakeout {
        formatted
        raw
      }
      reserveDutyPay {
        formatted
        raw
      }
      voluntaryDeductions {
        formatted
        raw
      }
      travelAndSubsistence {
        formatted
        raw
      }
      incomeTaxAmount {
        formatted
        raw
      }
      socialSecurityEmployeeAmount {
        formatted
        raw
      }
      socialSecurityEmployerAmount {
        formatted
        raw
      }
      healthInsuranceAmount {
        formatted
        raw
      }
      pensionFund {
        id
        name
      }
      pensionEmployeeAmount {
        formatted
        raw
      }
      pensionEmployeePercentage
      pensionEmployerAmount {
        formatted
        raw
      }
      pensionEmployerPercentage
      compensationsAmount {
        formatted
        raw
      }
      trainingFund {
        id
        name
      }
      trainingFundEmployeeAmount {
        formatted
        raw
      }
      trainingFundEmployerAmount {
        formatted
        raw
      }
    }
  }
`;

/** The URL parameter the filter is kept in, as before the rebuild, so old links still work. */
const FILTER_PARAM = 'salariesFilters';

const filterSchema = z.object({
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  employeeIDs: z.array(z.string()).optional(),
});
type SalariesFilter = z.infer<typeof filterSchema>;

/** From January of this year to the current month. */
export function defaultSalariesRange(today = new Date()): { from: PayrollMonth; to: PayrollMonth } {
  return {
    from: toPayrollMonth(new Date(today.getFullYear(), 0, 1)),
    to: toPayrollMonth(today),
  };
}

export function lastDayOf(month: PayrollMonth): TimelessDateString {
  const [year, monthNumber] = splitMonth(month);
  const day = new Date(year, monthNumber, 0).getDate();
  return `${month}-${String(day).padStart(2, '0')}` as TimelessDateString;
}

export const Salaries = (): ReactElement => {
  const [searchParams, setSearchParams] = useSearchParams();
  const filter = useMemo(
    () => decodeFilters(searchParams.get(FILTER_PARAM), filterSchema),
    [searchParams],
  );
  const defaults = defaultSalariesRange();
  const fromMonth = (filter.fromDate?.slice(0, 7) ?? defaults.from) as PayrollMonth;
  const toMonth = (filter.toDate?.slice(0, 7) ?? defaults.to) as PayrollMonth;
  const employeeIDs = useMemo(() => filter.employeeIDs ?? [], [filter.employeeIDs]);

  const setFilter = useCallback(
    (next: SalariesFilter): void => {
      setSearchParams(
        previous => {
          const params = new URLSearchParams(previous);
          const encoded = encodeFilters(normalizeFilter(next));
          if (encoded) {
            params.set(FILTER_PARAM, encoded);
          } else {
            params.delete(FILTER_PARAM);
          }
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const [{ data, fetching }, refetch] = useQuery({
    query: SalaryScreenRecordsDocument,
    variables: {
      fromDate: `${fromMonth}-01` as TimelessDateString,
      toDate: lastDayOf(toMonth),
      employeeIDs: employeeIDs.length > 0 ? employeeIDs : undefined,
    },
  });
  const refresh = useCallback(() => refetch({ requestPolicy: 'network-only' }), [refetch]);

  const { userContext } = useContext(UserContext);
  const adminBusinessId = userContext?.context.adminBusinessId;
  const [{ data: employeesData, fetching: employeesFetching }] = useQuery({
    query: AllEmployeesByEmployerDocument,
    variables: { employerId: adminBusinessId ?? '' },
    pause: !adminBusinessId,
  });
  const employeeOptions = useMemo(
    () =>
      (employeesData?.employeesByEmployerId ?? [])
        .map(employee => ({ value: employee.id, label: employee.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [employeesData],
  );

  const [editRecord, setEditRecord] = useState<{ month: string; employeeId: string }>();
  const [insertRecord, setInsertRecord] = useState<{ month?: string }>();

  const records = useMemo(() => data?.salaryRecordsByDates ?? [], [data?.salaryRecordsByDates]);
  const months = useMemo(() => {
    const byMonth = new Map<string, SalaryRecord[]>();
    for (const record of records) {
      byMonth.set(record.month, [...(byMonth.get(record.month) ?? []), record]);
    }
    return [...byMonth.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [records]);
  const allTotals = useMemo(() => sumFigures(records), [records]);

  return (
    <PageLayout
      title="Salaries"
      description="The salary records of each month, as booked on the salary charges."
      headerActions={
        <Button onClick={() => setInsertRecord({})}>
          <Plus className="size-4" />
          Add record
        </Button>
      }
    >
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="salaries-from">From</Label>
          <Input
            id="salaries-from"
            type="month"
            className="w-40"
            value={fromMonth}
            onChange={event => {
              if (isPayrollMonth(event.target.value)) {
                setFilter({ ...filter, fromDate: `${event.target.value}-01` });
              }
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="salaries-to">To</Label>
          <Input
            id="salaries-to"
            type="month"
            className="w-40"
            value={toMonth}
            onChange={event => {
              if (isPayrollMonth(event.target.value)) {
                setFilter({ ...filter, toDate: lastDayOf(event.target.value) });
              }
            }}
          />
        </div>
        <div className="flex min-w-72 flex-col gap-1.5">
          <span id="salaries-employees-label" className="text-sm font-medium">
            Employees
          </span>
          <NegatableMultiSelect
            id="salaries-employees"
            options={employeeOptions}
            value={employeeIDs}
            onValueChange={value => setFilter({ ...filter, employeeIDs: value })}
            loading={employeesFetching}
            placeholder="All employees"
            aria-labelledby="salaries-employees-label"
          />
        </div>
        <Button
          variant="ghost"
          onClick={() => setFilter({ ...filter, fromDate: `${addMonths(fromMonth, -12)}-01` })}
        >
          A year earlier
        </Button>
        <Button
          variant="ghost"
          onClick={() => setFilter({})}
          disabled={!searchParams.get(FILTER_PARAM)}
        >
          Reset
        </Button>
      </div>

      {fetching && !data ? (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      ) : months.length === 0 ? (
        <p className="text-gray-500">No salary records in this period.</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <Total label="Gross" value={allTotals.gross} />
            <Total label="Net paid" value={allTotals.net} />
            <Total
              label="Tax, NI and health"
              value={allTotals.incomeTax + allTotals.nationalInsurance + allTotals.health}
            />
            <Total label="Employer cost" value={allTotals.employerCost} />
          </div>
          {months.map(([month, monthRecords]) => (
            <SalariesMonthTable
              key={month}
              month={month}
              records={monthRecords}
              onEdit={employeeId => setEditRecord({ month, employeeId })}
              onInsert={() => setInsertRecord({ month })}
            />
          ))}
        </>
      )}

      <EditSalaryRecordModal
        recordVariables={editRecord}
        onDone={(): void => {
          setEditRecord(undefined);
          refresh();
        }}
      />
      {insertRecord && (
        <InsertSalaryRecordModal
          insertSalaryRecordParams={insertRecord}
          setInsertSalaryRecord={next => {
            setInsertRecord(next);
            refresh();
          }}
        />
      )}
    </PageLayout>
  );
};

function Total({ label, value }: { label: string; value: number }): ReactElement {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-sm font-normal text-gray-500">{label}</CardTitle>
      </CardHeader>
      <CardContent className="text-xl font-semibold tabular-nums">{formatIls(value)}</CardContent>
    </Card>
  );
}
