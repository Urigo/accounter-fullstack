import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { graphql } from 'react-relay';
import { useSearchParams } from 'react-router';
import type { TimelessDateString } from '../../helpers/dates.js';
import { addMonths, formatIls } from '../../helpers/payroll.js';
import { useGetEmployees } from '../../hooks/use-get-employees.js';
import { t } from '../../i18n/index.js';
import type { SalariesQuery } from '../../relay/__generated__/SalariesQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { encodeFilters, normalizeFilter } from '../../router/routes.js';
import { EditSalaryRecordModal, InsertSalaryRecordModal } from '../common/index.js';
import { NegatableMultiSelect } from '../common/inputs/negatable-multi-select.js';
import { PageLayout } from '../layout/page-layout.js';
import { PayrollErrorAlert } from '../payroll/payroll-error.js';
import { PayrollMonthInput } from '../payroll/period-pickers.js';
import { SalaryCostXlsxButton } from '../reports/shared/report-xlsx-button.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { Button } from '../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card.js';
import {
  lastDayOf,
  readSalariesFilter,
  SALARIES_FILTER_PARAM,
  salariesMonths,
  salariesVariables,
  type SalariesFilter,
} from './salaries-filter.js';
import { SalariesMonthTable, sumFigures, type SalaryRecord } from './salaries-month-table.js';

const salariesQuery = graphql`
  query SalariesQuery($fromDate: TimelessDate!, $toDate: TimelessDate!, $employeeIDs: [UUID!]) {
    salaryRecordsByDates(fromDate: $fromDate, toDate: $toDate, employeeIDs: $employeeIDs) {
      month
      employee {
        id
        name
      }
      baseAmount {
        raw
      }
      directAmount {
        raw
      }
      globalAdditionalHoursAmount {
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
        raw
      }
      socialSecurityEmployeeAmount {
        raw
      }
      socialSecurityEmployerAmount {
        raw
      }
      healthInsuranceAmount {
        raw
      }
      pensionFund {
        id
        name
      }
      pensionEmployeeAmount {
        raw
      }
      pensionEmployeePercentage
      pensionEmployerAmount {
        raw
      }
      pensionEmployerPercentage
      compensationsAmount {
        raw
      }
      trainingFund {
        id
        name
      }
      trainingFundEmployeeAmount {
        raw
      }
      trainingFundEmployerAmount {
        raw
      }
    }
  }
`;

export const Salaries = (): ReactElement => {
  const [searchParams, setSearchParams] = useSearchParams();
  const filter = useMemo(() => readSalariesFilter(searchParams), [searchParams]);
  const { fromMonth, toMonth } = salariesMonths(filter);
  const employeeIDs = useMemo(() => filter.employeeIDs ?? [], [filter.employeeIDs]);

  const setFilter = useCallback(
    (next: SalariesFilter): void => {
      setSearchParams(
        previous => {
          const params = new URLSearchParams(previous);
          const encoded = encodeFilters(normalizeFilter(next));
          if (encoded) {
            params.set(SALARIES_FILTER_PARAM, encoded);
          } else {
            params.delete(SALARIES_FILTER_PARAM);
          }
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const [{ data, fetching, error }, refresh] = useSectionQuery<SalariesQuery>(
    salariesQuery,
    salariesVariables(filter),
    { keepPreviousData: true, quiet: true },
  );

  const { employees, fetching: employeesFetching } = useGetEmployees();
  const employeeOptions = useMemo(
    () => employees.map(({ id, name }) => ({ value: id, label: name })),
    [employees],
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
      title={t('Salaries')}
      description={t('The salary records of each month, as booked on the salary charges.')}
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <SalaryCostXlsxButton year={Number(toMonth.slice(0, 4))} />
          <Button onClick={() => setInsertRecord({})}>
            <Plus className="size-4" />
            {t('Add record')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-wrap items-end gap-4">
        <PayrollMonthInput
          id="salaries-from"
          label={t('From')}
          month={fromMonth}
          onChange={month =>
            setFilter({ ...filter, fromDate: `${month}-01` as TimelessDateString })
          }
        />
        <PayrollMonthInput
          id="salaries-to"
          label={t('To')}
          month={toMonth}
          onChange={month => setFilter({ ...filter, toDate: lastDayOf(month) })}
        />
        <div className="flex min-w-72 flex-col gap-1.5">
          <span id="salaries-employees-label" className="text-sm font-medium">
            {t('Employees')}
          </span>
          <NegatableMultiSelect
            id="salaries-employees"
            options={employeeOptions}
            value={employeeIDs}
            onValueChange={value => setFilter({ ...filter, employeeIDs: value })}
            loading={employeesFetching}
            placeholder={t('All employees')}
            aria-labelledby="salaries-employees-label"
          />
        </div>
        <Button
          variant="ghost"
          onClick={() => setFilter({ ...filter, fromDate: `${addMonths(fromMonth, -12)}-01` })}
        >
          {t('A year earlier')}
        </Button>
        <Button
          variant="ghost"
          onClick={() => setFilter({})}
          disabled={!searchParams.get(SALARIES_FILTER_PARAM)}
        >
          {t('Reset')}
        </Button>
      </div>

      <PayrollErrorAlert error={error} subject={t('the salary records')} />

      {fetching && !data ? (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      ) : months.length === 0 ? (
        !error && <p className="text-gray-500">{t('No salary records in this period.')}</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <Total label={t('Gross')} value={allTotals.gross} />
            <Total label={t('Net paid')} value={allTotals.net} />
            <Total
              label={t('Tax, NI and health')}
              value={allTotals.incomeTax + allTotals.nationalInsurance + allTotals.health}
            />
            <Total label={t('Employer cost')} value={allTotals.employerCost} />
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
          void refresh();
        }}
      />
      {insertRecord && (
        <InsertSalaryRecordModal
          insertSalaryRecordParams={insertRecord}
          setInsertSalaryRecord={next => {
            setInsertRecord(next);
            void refresh();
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
      <CardContent className="text-xl font-semibold tabular-nums">
        <bdi dir="ltr">{formatIls(value)}</bdi>
      </CardContent>
    </Card>
  );
}
