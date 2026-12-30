import { useMemo, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { z } from 'zod';
import { TIMELESS_DATE_REGEX, type TimelessDateString } from '../../../../helpers/index.js';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import { useUrlFilterState } from '../../../../hooks/use-url-filter-state.js';
import { t } from '../../../../i18n/index.js';
import type { IrsCodesReportQuery } from '../../../../relay/__generated__/IrsCodesReportQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { normalizeFilter } from '../../../../router/routes.js';
import { DatePickerInput } from '../../../common/inputs/date-picker-input.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { ReportSubCommentaryRow } from '../../../reports/shared/report-sub-commentary-row.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Label } from '../../../ui/label.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';

const irsCodesReportQuery = graphql`
  query IrsCodesReportQuery($fromDate: TimelessDate!, $toDate: TimelessDate!) {
    irsCodesReport(fromDate: $fromDate, toDate: $toDate) {
      id
      irsCode
      label
      amount {
        formatted
      }
      entities {
        ...ReportSubCommentaryRow_records
      }
    }
  }
`;

/** URL query parameter the report's filter is persisted under */
const IRS_CODES_REPORT_PARAM = 'irsCodesReportFilters';

type IrsCodesReportFilter = {
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
};

const timelessDateString = z.custom<TimelessDateString>(
  value => typeof value === 'string' && TIMELESS_DATE_REGEX.test(value),
);

const filterSchema: z.ZodType<IrsCodesReportFilter> = z.object({
  fromDate: timelessDateString,
  toDate: timelessDateString,
});

/** The previous calendar year, the usual period for annual report review */
function defaultFilter(): IrsCodesReportFilter {
  const year = new Date().getFullYear() - 1;
  return {
    fromDate: `${year}-01-01` as TimelessDateString,
    toDate: `${year}-12-31` as TimelessDateString,
  };
}

/**
 * Ledger sums for a period, grouped by IRS code, then by the financial entities assigned to the
 * code (entities without one are grouped under Misc), with each entity's ledger records.
 */
export const IrsCodesReport = (): ReactElement => (
  <RelayProvider>
    <IrsCodesReportScreen />
  </RelayProvider>
);

function IrsCodesReportScreen(): ReactElement {
  const [storedFilter, setFilter] = useUrlFilterState<IrsCodesReportFilter>(
    IRS_CODES_REPORT_PARAM,
    filterSchema,
  );
  const filter = useMemo<IrsCodesReportFilter>(
    () => ({ ...defaultFilter(), ...storedFilter }),
    [storedFilter],
  );

  const [{ data, fetching, error }] = useSectionQuery<IrsCodesReportQuery>(
    irsCodesReportQuery,
    { fromDate: filter.fromDate, toDate: filter.toDate },
    { pause: filter.fromDate > filter.toDate, keepPreviousData: true },
  );
  const records = data?.irsCodesReport;

  const onDateChange = (key: keyof IrsCodesReportFilter, date?: TimelessDateString | null) => {
    if (date && date !== filter[key]) {
      setFilter(normalizeFilter({ ...filter, [key]: date }));
    }
  };

  return (
    <PageLayout
      title={t('IRS Codes Report')}
      description={t(
        'Ledger sums by IRS code for a period, with the financial entities assigned to each code',
      )}
    >
      <div className="flex flex-col gap-6 pb-10">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="irs-codes-from-date">{t('From Date')}</Label>
            <DatePickerInput
              id="irs-codes-from-date"
              value={filter.fromDate}
              onChange={date => onDateChange('fromDate', date)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="irs-codes-to-date">{t('To Date')}</Label>
            <DatePickerInput
              id="irs-codes-to-date"
              value={filter.toDate}
              onChange={date => onDateChange('toDate', date)}
            />
          </div>
        </div>

        {filter.fromDate > filter.toDate && (
          <Alert variant="destructive">
            <AlertTitle>{t('Invalid period')}</AlertTitle>
            <AlertDescription>
              {t('From date must be before or equal to to date.')}
            </AlertDescription>
          </Alert>
        )}

        {fetching && !records && <AccounterBarSpinner className="mx-auto h-12 w-40" />}

        {error && (
          <Alert variant="destructive">
            <AlertTitle>{t('Could not load the report')}</AlertTitle>
            <AlertDescription>{requestErrorMessage(error)}</AlertDescription>
          </Alert>
        )}

        {records && (
          <div className={fetching ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
            <Table className="[&>tbody>tr:nth-child(odd)]:bg-gray-50">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('IRS Code')}</TableHead>
                  <TableHead>{t('Label')}</TableHead>
                  <TableHead>{t('Amount')}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {records.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-muted-foreground">
                      {t('No ledger records in this period')}
                    </TableCell>
                  </TableRow>
                )}
                {records.map(record => (
                  <ReportSubCommentaryRow
                    key={record.id}
                    subCommentaryData={record.entities}
                    dataRow={button => (
                      <TableRow>
                        <TableCell className="font-medium">{record.irsCode ?? t('Misc')}</TableCell>
                        <TableCell>
                          {record.irsCode === null ? t('No IRS code') : record.label}
                        </TableCell>
                        <TableCell>
                          <bdi dir="ltr">{record.amount.formatted}</bdi>
                        </TableCell>
                        <TableCell>{button}</TableCell>
                      </TableRow>
                    )}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
