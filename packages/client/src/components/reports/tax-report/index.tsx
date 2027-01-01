import { useCallback, useContext, useEffect, useMemo, type ReactElement } from 'react';
import { FileSignature } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { parseYearListSearchParam, parseYearSearchParam } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import type { TaxReportQuery } from '../../../relay/__generated__/TaxReportQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import {
  getReportYearsSearchParams,
  REPORT_REFERENCE_YEAR_PARAM,
  REPORT_YEAR_PARAM,
  ROUTES,
} from '../../../router/routes.js';
import { PrintToPdfButton } from '../../common/index.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { ReportCommentaryRow } from '../shared/report-commentary-row.js';
import { TaxReportXlsxButton } from '../shared/report-xlsx-button.js';
import { TaxReportFilter } from './tax-report-filters.js';

const taxReportQuery = graphql`
  query TaxReportQuery($reportYear: Int!, $referenceYears: [Int!]!) {
    taxReport(reportYear: $reportYear, referenceYears: $referenceYears) {
      id
      report {
        id
        year
        profitBeforeTax {
          amount {
            formatted
          }
          ...ReportCommentaryRow_commentary
        }
        researchAndDevelopmentExpensesByRecords {
          amount {
            formatted
          }
          ...ReportCommentaryRow_commentary
        }
        researchAndDevelopmentExpensesForTax {
          formatted
        }
        fines {
          amount {
            formatted
          }
          ...ReportCommentaryRow_commentary
        }
        untaxableGifts {
          amount {
            formatted
          }
          ...ReportCommentaryRow_commentary
        }
        businessTripsExcessExpensesAmount {
          formatted
        }
        warnings
        salaryExcessExpensesAmount {
          formatted
        }
        reserves {
          amount {
            formatted
          }
          ...ReportCommentaryRow_commentary
        }
        nontaxableLinkage {
          amount {
            formatted
          }
          ...ReportCommentaryRow_commentary
        }
        donations {
          amount {
            raw
            formatted
          }
          ...ReportCommentaryRow_commentary
        }
        priorPeriodAdjustments {
          amount {
            raw
            formatted
          }
          ...ReportCommentaryRow_commentary
        }
        securitiesFairValue {
          amount {
            formatted
          }
          ...ReportCommentaryRow_commentary
        }
        adjustedProfit {
          formatted
        }
        taxableIncome {
          formatted
        }
        taxRate
        specialTaxableIncome {
          amount {
            formatted
          }
          ...ReportCommentaryRow_commentary
        }
        specialTaxRate
        donationsTaxCredit {
          formatted
        }
        uncreditedDonations {
          raw
          formatted
        }
        annualTaxExpense {
          formatted
        }
        taxableLoss {
          raw
          formatted
        }
        taxableIncomeLoss {
          raw
          formatted
        }
        specialTaxableIncomeLoss {
          raw
          formatted
        }
        capitalLossOffset {
          raw
          formatted
        }
        capitalLoss {
          raw
          formatted
        }
        foreignTaxCredit {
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
        businessTripsExcessExpensesAmount {
          formatted
        }
        warnings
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
        donations {
          amount {
            raw
            formatted
          }
        }
        priorPeriodAdjustments {
          amount {
            raw
            formatted
          }
        }
        securitiesFairValue {
          amount {
            formatted
          }
        }
        adjustedProfit {
          formatted
        }
        taxableIncome {
          formatted
        }
        taxRate
        specialTaxableIncome {
          amount {
            formatted
          }
          ...ReportCommentaryRow_commentary
        }
        specialTaxRate
        donationsTaxCredit {
          formatted
        }
        uncreditedDonations {
          raw
          formatted
        }
        annualTaxExpense {
          formatted
        }
        taxableLoss {
          raw
          formatted
        }
        taxableIncomeLoss {
          raw
          formatted
        }
        specialTaxableIncomeLoss {
          raw
          formatted
        }
        capitalLossOffset {
          raw
          formatted
        }
        capitalLoss {
          raw
          formatted
        }
        foreignTaxCredit {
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
  const referenceYears = parseYearListSearchParam(searchParams.getAll(REPORT_REFERENCE_YEAR_PARAM));
  return <Navigate replace to={ROUTES.REPORTS.TAX(year, referenceYears)} />;
};

export const TaxReport = (): ReactElement => (
  <RelayProvider>
    <TaxReportScreen />
  </RelayProvider>
);

const TaxReportScreen = (): ReactElement => {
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
  const [{ data, fetching }] = useSectionQuery<TaxReportQuery>(
    taxReportQuery,
    {
      reportYear: year,
      referenceYears,
    },
    { keepPreviousData: true },
  );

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
  // most years have none: the line shows only when one of the years has
  const hasDonations = [...(report ? [report] : []), ...referenceYearsData].some(
    yearReport => yearReport.donations.amount.raw !== 0,
  );
  const hasPriorPeriodAdjustments = [...(report ? [report] : []), ...referenceYearsData].some(
    yearReport => yearReport.priorPeriodAdjustments.amount.raw !== 0,
  );

  return (
    <PageLayout
      title={t('Tax Report')}
      headerActions={
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={ROUTES.REPORTS.TAX_DOCUMENT(year)} data-testid="tax-document-link">
              <FileSignature className="size-4" />
              {t('Document to sign')}
            </Link>
          </Button>
          <TaxReportXlsxButton year={year} referenceYears={referenceYears} />
          <PrintToPdfButton filename={`tax_report_${year}`} />
        </div>
      }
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
                  {yearReport.taxableIncomeLoss.raw > 0
                    ? t(
                        '{year}: one of the two incomes is in a loss and the other has a profit. A loss is not offset against income taxed at another rate, so the year has both a tax to pay and a loss to carry forward: the tax is the special tax rate on the income with the profit, and the loss stays with the income it came from. The loss here is the business one: whether it may be offset against the other income of the same year (section 28(a)) is for the accountant to confirm.',
                        { year: yearReport.year },
                      )
                    : t(
                        '{year}: one of the two incomes is in a loss and the other has a profit. A loss is not offset against income taxed at another rate, so the year has both a tax to pay and a loss to carry forward: the tax is the tax rate on the income with the profit, and the loss stays with the income it came from.',
                        { year: yearReport.year },
                      )}
                </div>
              ))}
          {report &&
            [report, ...referenceYearsData].flatMap(yearReport =>
              yearReport.warnings.map(warning => (
                <div
                  key={`${yearReport.year}-${warning}`}
                  className="rounded-md border border-yellow-400 bg-yellow-50 p-3 text-sm text-yellow-900"
                >
                  {serverText(warning)}
                </div>
              )),
            )}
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
                      <TableHead>{t('Profit Before Tax')}</TableHead>
                      <TableHead>
                        <bdi dir="ltr">{report.profitBeforeTax.amount.formatted}</bdi>
                      </TableHead>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableHead key={report.year}>
                          <bdi dir="ltr">{report.profitBeforeTax.amount.formatted}</bdi>
                        </TableHead>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.profitBeforeTax}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>{t('R&D Expenses By Records')}</TableCell>
                      <TableCell>
                        <bdi dir="ltr">
                          {report.researchAndDevelopmentExpensesByRecords.amount.formatted}
                        </bdi>
                      </TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          <bdi dir="ltr">
                            {report.researchAndDevelopmentExpensesByRecords.amount.formatted}
                          </bdi>
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.researchAndDevelopmentExpensesByRecords}
                />
                <TableRow>
                  <TableCell>{t('R&D Expenses For Tax')}</TableCell>
                  <TableCell>
                    <bdi dir="ltr">{report.researchAndDevelopmentExpensesForTax.formatted}</bdi>
                  </TableCell>
                  <TableCell />
                  {referenceYearsData.map(report => (
                    <TableCell key={report.year}>
                      <bdi dir="ltr">{report.researchAndDevelopmentExpensesForTax.formatted}</bdi>
                    </TableCell>
                  ))}
                  <TableCell />
                </TableRow>
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>{t('Fines')}</TableCell>
                      <TableCell>
                        <bdi dir="ltr">{report.fines.amount.formatted}</bdi>
                      </TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          <bdi dir="ltr">{report.fines.amount.formatted}</bdi>
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.fines}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>{t('Untaxable Gifts')}</TableCell>
                      <TableCell>
                        <bdi dir="ltr">{report.untaxableGifts.amount.formatted}</bdi>
                      </TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          <bdi dir="ltr">{report.untaxableGifts.amount.formatted}</bdi>
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.untaxableGifts}
                />
                <TableRow>
                  <TableCell>{t('Business Trips Excess Expenses')}</TableCell>
                  <TableCell>
                    <bdi dir="ltr">{report.businessTripsExcessExpensesAmount.formatted}</bdi>
                  </TableCell>
                  <TableCell />
                  {referenceYearsData.map(report => (
                    <TableCell key={report.year}>
                      <bdi dir="ltr">{report.businessTripsExcessExpensesAmount.formatted}</bdi>
                    </TableCell>
                  ))}
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableCell>{t('Salary Excess Expenses')}</TableCell>
                  <TableCell>
                    <bdi dir="ltr">{report.salaryExcessExpensesAmount.formatted}</bdi>
                  </TableCell>
                  <TableCell />
                  {referenceYearsData.map(report => (
                    <TableCell key={report.year}>
                      <bdi dir="ltr">{report.salaryExcessExpensesAmount.formatted}</bdi>
                    </TableCell>
                  ))}
                  <TableCell />
                </TableRow>
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>{t('Reserves')}</TableCell>
                      <TableCell>
                        <bdi dir="ltr">{report.reserves.amount.formatted}</bdi>
                      </TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          <bdi dir="ltr">{report.reserves.amount.formatted}</bdi>
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.reserves}
                />
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>{t('Nontaxable Linkage')}</TableCell>
                      <TableCell>
                        <bdi dir="ltr">{report.nontaxableLinkage.amount.formatted}</bdi>
                      </TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          <bdi dir="ltr">{report.nontaxableLinkage.amount.formatted}</bdi>
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.nontaxableLinkage}
                />
                {hasDonations && (
                  <ReportCommentaryRow
                    dataRow={button => (
                      <TableRow data-testid="tax-report-donations">
                        <TableCell>{t('Donations')}</TableCell>
                        <TableCell>
                          <bdi dir="ltr">{report.donations.amount.formatted}</bdi>
                        </TableCell>
                        <TableHead>{button}</TableHead>
                        {referenceYearsData.map(report => (
                          <TableCell key={report.year}>
                            <bdi dir="ltr">{report.donations.amount.formatted}</bdi>
                          </TableCell>
                        ))}
                      </TableRow>
                    )}
                    commentaryData={report.donations}
                  />
                )}
                {hasPriorPeriodAdjustments && (
                  <ReportCommentaryRow
                    dataRow={button => (
                      <TableRow data-testid="tax-report-prior-period">
                        <TableCell>{t('Prior-period adjustments')}</TableCell>
                        <TableCell>{report.priorPeriodAdjustments.amount.formatted}</TableCell>
                        <TableHead>{button}</TableHead>
                        {referenceYearsData.map(report => (
                          <TableCell key={report.year}>
                            {report.priorPeriodAdjustments.amount.formatted}
                          </TableCell>
                        ))}
                      </TableRow>
                    )}
                    commentaryData={report.priorPeriodAdjustments}
                  />
                )}
                <ReportCommentaryRow
                  dataRow={button => (
                    <TableRow>
                      <TableCell>
                        {t('Securities fair value and currency revaluation (unrealized)')}
                      </TableCell>
                      <TableCell>
                        <bdi dir="ltr">{report.securitiesFairValue.amount.formatted}</bdi>
                      </TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          <bdi dir="ltr">{report.securitiesFairValue.amount.formatted}</bdi>
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.securitiesFairValue}
                />
                <TableRow>
                  <TableHead>{t('Adjusted Profit for Tax Purposes')}</TableHead>
                  <TableHead>
                    <bdi dir="ltr">{report.adjustedProfit.formatted}</bdi>
                  </TableHead>
                  <TableHead />
                  {referenceYearsData.map(report => (
                    <TableHead key={report.year}>
                      <bdi dir="ltr">{report.adjustedProfit.formatted}</bdi>
                    </TableHead>
                  ))}
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableHead>{t('Taxable Income')}</TableHead>
                  <TableHead>
                    <bdi dir="ltr">{report.taxableIncome.formatted}</bdi>
                  </TableHead>
                  <TableHead />
                  {referenceYearsData.map(report => (
                    <TableHead key={report.year}>
                      <bdi dir="ltr">{report.taxableIncome.formatted}</bdi>
                    </TableHead>
                  ))}
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableCell>{t('Tax Rate')}</TableCell>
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
                      <TableCell>{t('Income with Special Tax Rate')}</TableCell>
                      <TableCell>
                        <bdi dir="ltr">{report.specialTaxableIncome.amount.formatted}</bdi>
                      </TableCell>
                      <TableHead>{button}</TableHead>
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          <bdi dir="ltr">{report.specialTaxableIncome.amount.formatted}</bdi>
                        </TableCell>
                      ))}
                    </TableRow>
                  )}
                  commentaryData={report.specialTaxableIncome}
                />
                <TableRow>
                  <TableCell>{t('Special Tax Rate')}</TableCell>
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
                    <TableHead>{t('Taxable Loss')}</TableHead>
                    <TableHead>
                      <bdi dir="ltr">{report.taxableLoss.formatted}</bdi>
                    </TableHead>
                    <TableHead />
                    {referenceYearsData.map(report => (
                      <TableHead key={report.year}>
                        <bdi dir="ltr">{report.taxableLoss.formatted}</bdi>
                      </TableHead>
                    ))}
                    <TableCell />
                  </TableRow>
                )}
                {/* with two rates, a loss is carried forward against income of its own rate */}
                {[report, ...referenceYearsData].some(
                  yearReport =>
                    yearReport.taxableLoss.raw > 0 &&
                    yearReport.taxRate !== yearReport.specialTaxRate,
                ) && (
                  <>
                    <TableRow>
                      <TableCell>{t('Of it, at the Tax Rate')}</TableCell>
                      <TableCell>
                        <bdi dir="ltr">{report.taxableIncomeLoss.formatted}</bdi>
                      </TableCell>
                      <TableCell />
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          <bdi dir="ltr">{report.taxableIncomeLoss.formatted}</bdi>
                        </TableCell>
                      ))}
                      <TableCell />
                    </TableRow>
                    <TableRow>
                      <TableCell>{t('Of it, at the Special Tax Rate')}</TableCell>
                      <TableCell>
                        <bdi dir="ltr">{report.specialTaxableIncomeLoss.formatted}</bdi>
                      </TableCell>
                      <TableCell />
                      {referenceYearsData.map(report => (
                        <TableCell key={report.year}>
                          <bdi dir="ltr">{report.specialTaxableIncomeLoss.formatted}</bdi>
                        </TableCell>
                      ))}
                      <TableCell />
                    </TableRow>
                  </>
                )}
                {[report, ...referenceYearsData].some(
                  yearReport => yearReport.capitalLoss.raw > 0,
                ) && (
                  <TableRow>
                    <TableCell>
                      {t('Of it, Capital Loss (carried against capital gains only)')}
                    </TableCell>
                    <TableCell>
                      <bdi dir="ltr">{report.capitalLoss.formatted}</bdi>
                    </TableCell>
                    <TableCell />
                    {referenceYearsData.map(report => (
                      <TableCell key={report.year}>
                        <bdi dir="ltr">{report.capitalLoss.formatted}</bdi>
                      </TableCell>
                    ))}
                    <TableCell />
                  </TableRow>
                )}
                {[report, ...referenceYearsData].some(
                  yearReport => yearReport.capitalLossOffset.raw > 0,
                ) && (
                  <TableRow>
                    <TableCell>
                      {t('Capital Loss Offset Against Securities Dividends and Interest')}
                    </TableCell>
                    <TableCell>
                      <bdi dir="ltr">{report.capitalLossOffset.formatted}</bdi>
                    </TableCell>
                    <TableCell />
                    {referenceYearsData.map(report => (
                      <TableCell key={report.year}>
                        <bdi dir="ltr">{report.capitalLossOffset.formatted}</bdi>
                      </TableCell>
                    ))}
                    <TableCell />
                  </TableRow>
                )}
                {hasDonations && (
                  <TableRow data-testid="tax-report-donations-credit">
                    <TableCell>
                      {t('Tax Credit for Donations (Section 46)')}
                      <div className="max-w-sm text-xs whitespace-normal text-muted-foreground">
                        {t(
                          'At the special tax rate, already taken off the annual tax. All booked donations are taken as given to approved institutions: check the receipts.',
                        )}{' '}
                        {t(
                          'The year-end tax charge uses losses carried from earlier years first, so the credit it books can be smaller.',
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <bdi dir="ltr">{report.donationsTaxCredit.formatted}</bdi>
                    </TableCell>
                    <TableCell />
                    {referenceYearsData.map(report => (
                      <TableCell key={report.year}>
                        <bdi dir="ltr">{report.donationsTaxCredit.formatted}</bdi>
                      </TableCell>
                    ))}
                    <TableCell />
                  </TableRow>
                )}
                {[report, ...referenceYearsData].some(
                  yearReport => yearReport.uncreditedDonations.raw > 0,
                ) && (
                  <TableRow data-testid="tax-report-uncredited-donations">
                    <TableCell>{t('Donations With No Tax Credit This Year')}</TableCell>
                    <TableCell>
                      <bdi dir="ltr">{report.uncreditedDonations.formatted}</bdi>
                    </TableCell>
                    <TableCell />
                    {referenceYearsData.map(report => (
                      <TableCell key={report.year}>
                        <bdi dir="ltr">{report.uncreditedDonations.formatted}</bdi>
                      </TableCell>
                    ))}
                    <TableCell />
                  </TableRow>
                )}
                <TableRow>
                  <TableHead>{t('Annual Tax Expense')}</TableHead>
                  <TableHead>
                    <bdi dir="ltr">{report.annualTaxExpense.formatted}</bdi>
                  </TableHead>
                  <TableHead />
                  {referenceYearsData.map(report => (
                    <TableHead key={report.year}>
                      <bdi dir="ltr">{report.annualTaxExpense.formatted}</bdi>
                    </TableHead>
                  ))}
                  <TableCell />
                </TableRow>
                {[report, ...referenceYearsData].some(
                  yearReport => yearReport.foreignTaxCredit.raw > 0,
                ) && (
                  <TableRow>
                    <TableCell>{t('Of it, Covered by Foreign Tax Credit')}</TableCell>
                    <TableCell>
                      <bdi dir="ltr">{report.foreignTaxCredit.formatted}</bdi>
                    </TableCell>
                    <TableCell />
                    {referenceYearsData.map(report => (
                      <TableCell key={report.year}>
                        <bdi dir="ltr">{report.foreignTaxCredit.formatted}</bdi>
                      </TableCell>
                    ))}
                    <TableCell />
                  </TableRow>
                )}
              </tfoot>
            </Table>
          )}
        </div>
      )}
    </PageLayout>
  );
};
