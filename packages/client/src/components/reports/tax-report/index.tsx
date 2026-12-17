import { useCallback, useContext, useEffect, useMemo, type ReactElement } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from 'urql';
import { TaxReportDocument } from '../../../gql/graphql.js';
import {
  dedupeFragments,
  parseYearListSearchParam,
  parseYearSearchParam,
} from '../../../helpers/index.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import {
  getTaxReportSearchParams,
  ROUTES,
  TAX_REPORT_REFERENCE_YEAR_PARAM,
  TAX_REPORT_YEAR_PARAM,
} from '../../../router/routes.js';
import { PrintToPdfButton } from '../../common/index.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { ReportCommentaryRow } from '../shared/report-commentary-row.js';
import { TaxReportFilter } from './tax-report-filters.js';

// Hoisted, matching `vat-monthly-report/index.tsx`: `dedupeFragments` builds a new
// `DocumentNode` on every call, so doing it inline re-printed and re-hashed the
// document on each render just to arrive at the same operation key.
const taxReportQuery = dedupeFragments(TaxReportDocument);

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query TaxReport($reportYear: Int!, $referenceYears: [Int!]!) {
    taxReport(reportYear: $reportYear, referenceYears: $referenceYears) {
      id
      report {
        id
        year
        profitBeforeTax {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        researchAndDevelopmentExpensesByRecords {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        researchAndDevelopmentExpensesForTax {
          formatted
        }
        fines {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        untaxableGifts {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        donations {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        businessTripsExcessExpensesAmount {
          formatted
        }
        salaryExcessExpensesAmount {
          formatted
        }
        reserves {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        nontaxableLinkage {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        securitiesFairValue {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        taxableIncome {
          formatted
        }
        taxRate
        specialTaxableIncome {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        specialTaxRate
        annualTaxExpense {
          formatted
        }
        taxableLoss {
          raw
          formatted
        }
        mixedRateLoss
      }
      reference {
        id
        year
        profitBeforeTax {
          amount {
            formatted
          }
        }
        researchAndDevelopmentExpensesByRecords {
          amount {
            formatted
          }
        }
        researchAndDevelopmentExpensesForTax {
          formatted
        }
        fines {
          amount {
            formatted
          }
        }
        untaxableGifts {
          amount {
            formatted
          }
        }
        donations {
          amount {
            formatted
          }
        }
        businessTripsExcessExpensesAmount {
          formatted
        }
        salaryExcessExpensesAmount {
          formatted
        }
        reserves {
          amount {
            formatted
          }
        }
        nontaxableLinkage {
          amount {
            formatted
          }
        }
        securitiesFairValue {
          amount {
            formatted
          }
        }
        taxableIncome {
          formatted
        }
        taxRate
        specialTaxableIncome {
          amount {
            formatted
          }
          ...ReportCommentaryTableFields
        }
        specialTaxRate
        annualTaxExpense {
          formatted
        }
        taxableLoss {
          raw
          formatted
        }
        mixedRateLoss
      }
    }
  }
`;

/**
 * `/reports/tax/:year`, from before the year moved to the search params: links to it (bookmarks,
 * shared links) land on `/reports/tax?year=:year`, keeping any reference years they carry.
 */
export const TaxReportYearRedirect = (): ReactElement => {
  const { year: yearFromPath } = useParams<{ year: string }>();
  const [searchParams] = useSearchParams();
  const year = parseYearSearchParam(yearFromPath);
  const referenceYears = parseYearListSearchParam(
    searchParams.getAll(TAX_REPORT_REFERENCE_YEAR_PARAM),
  );
  return <Navigate replace to={ROUTES.REPORTS.TAX(year, referenceYears)} />;
};

export const TaxReport = (): ReactElement => {
  const { setFiltersContext } = useContext(FiltersContext);
  const [searchParams, setSearchParams] = useSearchParams();

  // The report year and the reference years live in the URL, so a report can be shared, reloaded
  // or linked to as is. Without a year, default to the current one. A reference year equal to the
  // report year is ignored: a year is not compared with itself.
  const year =
    parseYearSearchParam(searchParams.get(TAX_REPORT_YEAR_PARAM)) ?? new Date().getFullYear();
  // memoized so the query variables keep their identity between renders of the same URL
  const referenceYears = useMemo(
    () =>
      parseYearListSearchParam(searchParams.getAll(TAX_REPORT_REFERENCE_YEAR_PARAM)).filter(
        referenceYear => referenceYear !== year,
      ),
    [searchParams, year],
  );

  const setYear = useCallback(
    (newYear: number) =>
      setSearchParams(
        previous =>
          getTaxReportSearchParams(
            newYear,
            // drop a reference year equal to the new report year, so it doesn't silently come
            // back when the report year changes again
            parseYearListSearchParam(previous.getAll(TAX_REPORT_REFERENCE_YEAR_PARAM)),
          ),
        { replace: true },
      ),
    [setSearchParams],
  );
  const setReferenceYears = useCallback(
    (newReferenceYears: number[]) =>
      setSearchParams(
        previous =>
          getTaxReportSearchParams(
            parseYearSearchParam(previous.get(TAX_REPORT_YEAR_PARAM)),
            parseYearListSearchParam(newReferenceYears.map(String)),
          ),
        { replace: true },
      ),
    [setSearchParams],
  );

  // fetch data
  const [{ data, fetching }] = useQuery({
    query: taxReportQuery,
    variables: {
      reportYear: year,
      referenceYears,
    },
  });

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-2">
        <TaxReportFilter
          year={year}
          setYear={setYear}
          referenceYears={referenceYears}
          setReferenceYears={setReferenceYears}
        />
      </div>,
    );
  }, [year, setYear, setFiltersContext, referenceYears, setReferenceYears]);

  const yearlyReports = data?.taxReport;
  const report = yearlyReports?.report;
  const referenceYearsData = yearlyReports?.reference ?? [];

  return (
    <PageLayout
      title="Tax Report"
      headerActions={<PrintToPdfButton filename={`tax_report_${year}`} />}
    >
      {fetching ? (
        <AccounterBarSpinner className="self-center" />
      ) : (
        <div className="flex flex-col gap-4">
          {report &&
            [report, ...referenceYearsData]
              .filter(yearReport => yearReport.mixedRateLoss)
              .map(yearReport => (
                <div
                  key={yearReport.year}
                  className="rounded-md border border-yellow-400 bg-yellow-50 p-3 text-sm text-yellow-900"
                >
                  {yearReport.year}: the taxable income outside sort code 991 (taxed at the tax
                  rate) and the sort code 991 income (taxed at the regular rate) have opposite
                  signs, so the tax nets a loss against a profit at different rates. Confirm the
                  loss-offset order with the accountant.
                </div>
              ))}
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
                      <TableHead>Profit Before Tax</TableHead>
                      <TableHead>{report.profitBeforeTax.amount.formatted}</TableHead>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableHead key={report.year}>
                          {report.profitBeforeTax.amount.formatted}
                        </TableHead>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.profitBeforeTax}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>R&D Expenses By Records</TableCell>
                      <TableCell>
                        {report.researchAndDevelopmentExpensesByRecords.amount.formatted}
                      </TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          {report.researchAndDevelopmentExpensesByRecords.amount.formatted}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.researchAndDevelopmentExpensesByRecords}
                />
                <TableRow>
                  <TableCell>R&D Expenses For Tax</TableCell>
                  <TableCell>{report.researchAndDevelopmentExpensesForTax.formatted}</TableCell>
                  <TableCell />
                  {referenceYearsData.map(report => (
                    <TableCell key={report.year}>
                      {report.researchAndDevelopmentExpensesForTax.formatted}
                    </TableCell>
                  ))}
                  <TableCell />
                </TableRow>
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>Fines</TableCell>
                      <TableCell>{report.fines.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>{report.fines.amount.formatted}</TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.fines}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>Untaxable Gifts</TableCell>
                      <TableCell>{report.untaxableGifts.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          {report.untaxableGifts.amount.formatted}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.untaxableGifts}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>Donations</TableCell>
                      <TableCell>{report.donations.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>{report.donations.amount.formatted}</TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.donations}
                />
                <TableRow>
                  <TableCell>Business Trips Excess Expenses</TableCell>
                  <TableCell>{report.businessTripsExcessExpensesAmount.formatted}</TableCell>
                  <TableCell />
                  {referenceYearsData.map(report => (
                    <TableCell key={report.year}>
                      {report.businessTripsExcessExpensesAmount.formatted}
                    </TableCell>
                  ))}
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableCell>Salary Excess Expenses</TableCell>
                  <TableCell>{report.salaryExcessExpensesAmount.formatted}</TableCell>
                  <TableCell />
                  {referenceYearsData.map(report => (
                    <TableCell key={report.year}>
                      {report.salaryExcessExpensesAmount.formatted}
                    </TableCell>
                  ))}
                  <TableCell />
                </TableRow>
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>Reserves</TableCell>
                      <TableCell>{report.reserves.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>{report.reserves.amount.formatted}</TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.reserves}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>Nontaxable Linkage</TableCell>
                      <TableCell>{report.nontaxableLinkage.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          {report.nontaxableLinkage.amount.formatted}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.nontaxableLinkage}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>Securities Fair Value (unrealized)</TableCell>
                      <TableCell>{report.securitiesFairValue.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          {report.securitiesFairValue.amount.formatted}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.securitiesFairValue}
                />
                <TableRow>
                  <TableHead>Taxable Income</TableHead>
                  <TableHead>{report.taxableIncome.formatted}</TableHead>
                  <TableHead />
                  {referenceYearsData.map(report => (
                    <TableHead key={report.year}>{report.taxableIncome.formatted}</TableHead>
                  ))}
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableCell>Tax Rate</TableCell>
                  <TableCell>{(report.taxRate * 100).toFixed(1)}%</TableCell>
                  <TableCell />
                  {referenceYearsData.map(report => (
                    <TableCell key={report.year}>{(report.taxRate * 100).toFixed(1)}%</TableCell>
                  ))}
                  <TableCell />
                </TableRow>

                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>Income with Special Tax Rate</TableCell>
                      <TableCell>{report.specialTaxableIncome.amount.formatted}</TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          {report.specialTaxableIncome.amount.formatted}
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.specialTaxableIncome}
                />
                <TableRow>
                  <TableCell>Special Tax Rate</TableCell>
                  <TableCell>{(report.specialTaxRate * 100).toFixed(1)}%</TableCell>
                  <TableCell />
                  {referenceYearsData.map(report => (
                    <TableCell key={report.year}>
                      {(report.specialTaxRate * 100).toFixed(1)}%
                    </TableCell>
                  ))}
                  <TableCell />
                </TableRow>
              </TableBody>
              <tfoot>
                {[report, ...referenceYearsData].some(
                  yearReport => yearReport.taxableLoss.raw > 0,
                ) && (
                  <TableRow>
                    <TableHead>Taxable Loss</TableHead>
                    <TableHead>{report.taxableLoss.formatted}</TableHead>
                    <TableHead />
                    {referenceYearsData.map(report => (
                      <TableHead key={report.year}>{report.taxableLoss.formatted}</TableHead>
                    ))}
                    <TableCell />
                  </TableRow>
                )}
                <TableRow>
                  <TableHead>Annual Tax Expense</TableHead>
                  <TableHead>{report.annualTaxExpense.formatted}</TableHead>
                  <TableHead />
                  {referenceYearsData.map(report => (
                    <TableHead key={report.year}>{report.annualTaxExpense.formatted}</TableHead>
                  ))}
                  <TableCell />
                </TableRow>
              </tfoot>
            </Table>
          )}
        </div>
      )}
    </PageLayout>
  );
};
