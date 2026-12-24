import { useCallback, useContext, useEffect, useMemo, type ReactElement } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from 'urql';
import { PrintToPdfButton } from '@/components/common/index.js';
import { ProfitAndLossReportDocument } from '../../../gql/graphql.js';
import {
  dedupeFragments,
  parseYearListSearchParam,
  parseYearSearchParam,
} from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import {
  getReportYearsSearchParams,
  REPORT_REFERENCE_YEAR_PARAM,
  REPORT_YEAR_PARAM,
  ROUTES,
} from '../../../router/routes.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { ReportCommentaryRow } from '../shared/report-commentary-row.js';
import { ProfitAndLossXlsxButton } from '../shared/report-xlsx-button.js';
import { ProfitAndLossReportFilter } from './profit-and-loss-report-filters.js';

// Hoisted, matching `vat-monthly-report/index.tsx`: `dedupeFragments` builds a new
// `DocumentNode` on every call, so doing it inline re-printed and re-hashed the
// document on each render just to arrive at the same operation key.
const profitAndLossReportQuery = dedupeFragments(ProfitAndLossReportDocument);

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query ProfitAndLossReport($reportYear: Int!, $referenceYears: [Int!]!) {
    profitAndLossReport(reportYear: $reportYear, referenceYears: $referenceYears) {
      id
      report {
        id
        year
        revenue {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        costOfSales {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        grossProfit {
          formatted
        }
        researchAndDevelopmentExpenses {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        marketingExpenses {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        managementAndGeneralExpenses {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        operatingProfit {
          formatted
        }
        financialExpenses {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        otherIncome {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        profitBeforeTax {
          formatted
        }
        tax {
          formatted
        }
        netProfit {
          formatted
        }
      }
      reference {
        id
        year
        revenue {
          amount {
            formatted
          }
        }
        costOfSales {
          amount {
            formatted
          }
        }
        grossProfit {
          formatted
        }
        researchAndDevelopmentExpenses {
          amount {
            formatted
          }
        }
        marketingExpenses {
          amount {
            formatted
          }
        }
        managementAndGeneralExpenses {
          amount {
            formatted
          }
        }
        operatingProfit {
          formatted
        }
        financialExpenses {
          amount {
            formatted
          }
        }
        otherIncome {
          amount {
            formatted
          }
        }
        profitBeforeTax {
          formatted
        }
        tax {
          formatted
        }
        netProfit {
          formatted
        }
      }
    }
  }
`;

/**
 * `/reports/profit-and-loss/:year`, from before the year moved to the search params: links to it
 * (bookmarks, shared links) land on `/reports/profit-and-loss?year=:year`, keeping any reference
 * years they carry.
 */
export const ProfitAndLossReportYearRedirect = (): ReactElement => {
  const { year: yearFromPath } = useParams<{ year: string }>();
  const [searchParams] = useSearchParams();
  const year = parseYearSearchParam(yearFromPath);
  const referenceYears = parseYearListSearchParam(searchParams.getAll(REPORT_REFERENCE_YEAR_PARAM));
  return <Navigate replace to={ROUTES.REPORTS.PROFIT_AND_LOSS(year, referenceYears)} />;
};

export const ProfitAndLossReport = (): ReactElement => {
  const { setFiltersContext } = useContext(FiltersContext);
  const [searchParams, setSearchParams] = useSearchParams();

  // The report year and the reference years live in the URL, so a report can be shared, reloaded
  // or linked to as is. Without a year, default to the current one. A reference year equal to the
  // report year is ignored: a year is not compared with itself.
  const year =
    parseYearSearchParam(searchParams.get(REPORT_YEAR_PARAM)) ?? new Date().getFullYear();
  // memoized so the query variables keep their identity between renders of the same URL
  const referenceYears = useMemo(
    () =>
      parseYearListSearchParam(searchParams.getAll(REPORT_REFERENCE_YEAR_PARAM)).filter(
        referenceYear => referenceYear !== year,
      ),
    [searchParams, year],
  );

  const setYear = useCallback(
    (newYear: number) =>
      setSearchParams(
        previous =>
          getReportYearsSearchParams(
            newYear,
            // drop a reference year equal to the new report year, so it doesn't silently come
            // back when the report year changes again
            parseYearListSearchParam(previous.getAll(REPORT_REFERENCE_YEAR_PARAM)),
          ),
        { replace: true },
      ),
    [setSearchParams],
  );
  const setReferenceYears = useCallback(
    (newReferenceYears: number[]) =>
      setSearchParams(
        previous =>
          getReportYearsSearchParams(
            parseYearSearchParam(previous.get(REPORT_YEAR_PARAM)),
            parseYearListSearchParam(newReferenceYears.map(String)),
          ),
        { replace: true },
      ),
    [setSearchParams],
  );

  // fetch data
  const [{ data, fetching }] = useQuery({
    query: profitAndLossReportQuery,
    variables: {
      reportYear: year,
      referenceYears,
    },
  });

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-2">
        <ProfitAndLossReportFilter
          year={year}
          setYear={setYear}
          referenceYears={referenceYears}
          setReferenceYears={setReferenceYears}
        />
      </div>,
    );
  }, [year, setYear, setFiltersContext, referenceYears, setReferenceYears]);

  const yearlyReports = data?.profitAndLossReport;
  const report = yearlyReports?.report;
  const referenceYearsData = yearlyReports?.reference ?? [];

  return (
    <PageLayout
      title={t('Profit and Loss Report')}
      headerActions={
        <div className="flex items-center gap-2">
          <ProfitAndLossXlsxButton year={year} referenceYears={referenceYears} />
          <PrintToPdfButton filename={`profit_and_loss_${year}`} />
        </div>
      }
    >
      {fetching ? (
        <AccounterBarSpinner className="self-center" />
      ) : (
        <div className="flex flex-col gap-4">
          {report && (
            <Table className="text-base">
              <TableHeader>
                <TableRow>
                  <TableHead />
                  <TableHead key={year}>{year}</TableHead>
                  <TableHead />
                  {referenceYearsData.map(report => (
                    <TableHead key={report.year}>{report.year}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableHead>{t('Revenue')}</TableHead>
                      <TableHead>{report.revenue.amount.formatted}</TableHead>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableHead key={report.year}>{report.revenue.amount.formatted}</TableHead>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.revenue}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>{t('Cost of Sales')}</TableCell>
                      <TableCell>{report.costOfSales.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          {report.costOfSales.amount.formatted}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.costOfSales}
                />
                <TableRow>
                  <TableHead>{t('Gross Profit')}</TableHead>
                  <TableHead>{report.grossProfit.formatted}</TableHead>
                  <TableHead />
                  {referenceYearsData.map(report => (
                    <TableHead key={report.year}>{report.grossProfit.formatted}</TableHead>
                  ))}
                </TableRow>
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>{t('R&D Expenses')}</TableCell>
                      <TableCell>
                        {report.researchAndDevelopmentExpenses.amount.formatted}
                      </TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          {report.researchAndDevelopmentExpenses.amount.formatted}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.researchAndDevelopmentExpenses}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>{t('Marketing Expenses')}</TableCell>
                      <TableCell>{report.marketingExpenses.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          {report.marketingExpenses.amount.formatted}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.marketingExpenses}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>{t('Management and General Expenses')}</TableCell>
                      <TableCell>{report.managementAndGeneralExpenses.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          {report.managementAndGeneralExpenses.amount.formatted}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.managementAndGeneralExpenses}
                />
                <TableRow>
                  <TableHead>{t('Operating Profit')}</TableHead>
                  <TableHead>{report.operatingProfit.formatted}</TableHead>
                  <TableHead />
                  {referenceYearsData.map(report => (
                    <TableHead key={report.year}>{report.operatingProfit.formatted}</TableHead>
                  ))}
                </TableRow>
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>{t('Financial Expenses')}</TableCell>
                      <TableCell>{report.financialExpenses.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          {report.financialExpenses.amount.formatted}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.financialExpenses}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>{t('Other Income')}</TableCell>
                      <TableCell>{report.otherIncome.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          {report.otherIncome.amount.formatted}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.otherIncome}
                />
                <TableRow>
                  <TableHead>{t('Profit Before Tax')}</TableHead>
                  <TableHead>{report.profitBeforeTax.formatted}</TableHead>
                  <TableHead />
                  {referenceYearsData.map(report => (
                    <TableHead key={report.year}>{report.profitBeforeTax.formatted}</TableHead>
                  ))}
                </TableRow>
                <TableRow>
                  <TableCell>{t('Tax')}</TableCell>
                  <TableCell>{report.tax.formatted}</TableCell>
                  <TableCell />
                  {referenceYearsData.map(report => (
                    <TableCell key={report.year}>{report.tax.formatted}</TableCell>
                  ))}
                </TableRow>
              </TableBody>
              <tfoot>
                <TableRow>
                  <TableHead>{t('Net Profit')}</TableHead>
                  <TableHead>{report.netProfit.formatted}</TableHead>
                  <TableHead />
                  {referenceYearsData.map(report => (
                    <TableHead key={report.year}>{report.netProfit.formatted}</TableHead>
                  ))}
                </TableRow>
              </tfoot>
            </Table>
          )}
        </div>
      )}
    </PageLayout>
  );
};
