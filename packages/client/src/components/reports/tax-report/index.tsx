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
import { Table, TableBody, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { TaxReportXlsxButton } from '../shared/report-xlsx-button.js';
import { ROW_TEXTS } from './row-explanations.js';
import { TaxReportFilter } from './tax-report-filters.js';
import { TaxReportRow } from './tax-report-row.js';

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
        explanations {
          line
          components {
            kind
            reversed
            name
            year
            rate
            amount {
              raw
              formatted
            }
            base {
              formatted
            }
          }
        }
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
        explanations {
          line
          components {
            kind
            reversed
            name
            year
            rate
            amount {
              raw
              formatted
            }
            base {
              formatted
            }
          }
        }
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

const formatRate = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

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
  const years = report ? [report, ...referenceYearsData] : [];
  // most years have none: the line shows only when one of the years has
  const hasDonations = years.some(year => year.donations.amount.raw !== 0);
  const hasPriorPeriodAdjustments = years.some(
    year => year.priorPeriodAdjustments.amount.raw !== 0,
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
                <TaxReportRow
                  label={t('Profit Before Tax')}
                  text={ROW_TEXTS.profitBeforeTax}
                  years={years}
                  value={year => year.profitBeforeTax.amount.formatted}
                  commentary={report.profitBeforeTax}
                  isTotal
                />
                <TaxReportRow
                  label={t('R&D Expenses By Records')}
                  text={ROW_TEXTS.researchAndDevelopment}
                  years={years}
                  value={year => year.researchAndDevelopmentExpensesByRecords.amount.formatted}
                  commentary={report.researchAndDevelopmentExpensesByRecords}
                />
                <TaxReportRow
                  label={t('R&D Expenses For Tax')}
                  text={ROW_TEXTS.researchAndDevelopmentForTax}
                  years={years}
                  value={year => year.researchAndDevelopmentExpensesForTax.formatted}
                  line="RESEARCH_AND_DEVELOPMENT_FOR_TAX"
                />
                <TaxReportRow
                  label={t('Fines')}
                  text={ROW_TEXTS.fines}
                  years={years}
                  value={year => year.fines.amount.formatted}
                  commentary={report.fines}
                />
                <TaxReportRow
                  label={t('Untaxable Gifts')}
                  text={ROW_TEXTS.untaxableGifts}
                  years={years}
                  value={year => year.untaxableGifts.amount.formatted}
                  commentary={report.untaxableGifts}
                />
                <TaxReportRow
                  label={t('Business Trips Excess Expenses')}
                  text={ROW_TEXTS.businessTripsExcess}
                  years={years}
                  value={year => year.businessTripsExcessExpensesAmount.formatted}
                  line="BUSINESS_TRIPS_EXCESS"
                />
                <TaxReportRow
                  label={t('Salary Excess Expenses')}
                  text={ROW_TEXTS.salaryExcess}
                  years={years}
                  value={year => year.salaryExcessExpensesAmount.formatted}
                />
                <TaxReportRow
                  label={t('Reserves')}
                  text={ROW_TEXTS.reserves}
                  years={years}
                  value={year => year.reserves.amount.formatted}
                  commentary={report.reserves}
                />
                <TaxReportRow
                  label={t('Nontaxable Linkage')}
                  text={ROW_TEXTS.nontaxableLinkage}
                  years={years}
                  value={year => year.nontaxableLinkage.amount.formatted}
                  commentary={report.nontaxableLinkage}
                />
                {hasDonations && (
                  <TaxReportRow
                    label={t('Donations')}
                    text={ROW_TEXTS.donations}
                    years={years}
                    value={year => year.donations.amount.formatted}
                    commentary={report.donations}
                    testId="tax-report-donations"
                  />
                )}
                {hasPriorPeriodAdjustments && (
                  <TaxReportRow
                    label={t('Prior-period adjustments')}
                    text={ROW_TEXTS.priorPeriodAdjustments}
                    years={years}
                    value={year => year.priorPeriodAdjustments.amount.formatted}
                    commentary={report.priorPeriodAdjustments}
                    testId="tax-report-prior-period"
                  />
                )}
                <TaxReportRow
                  label={t('Securities fair value and currency revaluation (unrealized)')}
                  text={ROW_TEXTS.securitiesFairValue}
                  years={years}
                  value={year => year.securitiesFairValue.amount.formatted}
                  commentary={report.securitiesFairValue}
                />
                <TaxReportRow
                  label={t('Adjusted Profit for Tax Purposes')}
                  text={ROW_TEXTS.adjustedProfit}
                  years={years}
                  value={year => year.adjustedProfit.formatted}
                  line="ADJUSTED_PROFIT"
                  isTotal
                />
                <TaxReportRow
                  label={t('Taxable Income')}
                  text={ROW_TEXTS.taxableIncome}
                  years={years}
                  value={year => year.taxableIncome.formatted}
                  line="TAXABLE_INCOME"
                  isTotal
                />
                <TaxReportRow
                  label={t('Tax Rate')}
                  text={ROW_TEXTS.taxRate}
                  years={years}
                  value={year => formatRate(year.taxRate)}
                />
                <TaxReportRow
                  label={t('Income with Special Tax Rate')}
                  text={ROW_TEXTS.specialTaxableIncome}
                  years={years}
                  value={year => year.specialTaxableIncome.amount.formatted}
                  commentary={report.specialTaxableIncome}
                />
                <TaxReportRow
                  label={t('Special Tax Rate')}
                  text={ROW_TEXTS.specialTaxRate}
                  years={years}
                  value={year => formatRate(year.specialTaxRate)}
                />
              </TableBody>
              <tfoot>
                {years.some(year => year.taxableLoss.raw > 0) && (
                  <TaxReportRow
                    label={t('Taxable Loss')}
                    text={ROW_TEXTS.taxableLoss}
                    years={years}
                    value={year => year.taxableLoss.formatted}
                    line="TAXABLE_LOSS"
                    isTotal
                    testId="tax-report-taxable-loss"
                  />
                )}
                {/* with two rates, a loss is carried forward against income of its own rate */}
                {years.some(
                  year => year.taxableLoss.raw > 0 && year.taxRate !== year.specialTaxRate,
                ) && (
                  <>
                    <TaxReportRow
                      label={t('Of it, at the Tax Rate')}
                      text={ROW_TEXTS.taxableIncomeLoss}
                      years={years}
                      value={year => year.taxableIncomeLoss.formatted}
                      line="TAXABLE_INCOME_LOSS"
                    />
                    <TaxReportRow
                      label={t('Of it, at the Special Tax Rate')}
                      text={ROW_TEXTS.specialTaxableIncomeLoss}
                      years={years}
                      value={year => year.specialTaxableIncomeLoss.formatted}
                      line="SPECIAL_TAXABLE_INCOME_LOSS"
                    />
                  </>
                )}
                {years.some(year => year.capitalLoss.raw > 0) && (
                  <TaxReportRow
                    label={t('Of it, Capital Loss (carried against capital gains only)')}
                    text={ROW_TEXTS.capitalLoss}
                    years={years}
                    value={year => year.capitalLoss.formatted}
                    line="CAPITAL_LOSS"
                  />
                )}
                {years.some(year => year.capitalLossOffset.raw > 0) && (
                  <TaxReportRow
                    label={t('Capital Loss Offset Against Securities Dividends and Interest')}
                    text={ROW_TEXTS.capitalLossOffset}
                    years={years}
                    value={year => year.capitalLossOffset.formatted}
                    line="CAPITAL_LOSS_OFFSET"
                  />
                )}
                {hasDonations && (
                  <TaxReportRow
                    label={t('Tax Credit for Donations (Section 46)')}
                    note={
                      <div className="max-w-sm text-xs whitespace-normal text-muted-foreground">
                        {t(
                          'At the special tax rate, already taken off the annual tax. All booked donations are taken as given to approved institutions: check the receipts.',
                        )}{' '}
                        {t(
                          'The year-end tax charge uses losses carried from earlier years first, so the credit it books can be smaller.',
                        )}
                      </div>
                    }
                    text={ROW_TEXTS.donationsTaxCredit}
                    years={years}
                    value={year => year.donationsTaxCredit.formatted}
                    line="DONATIONS_TAX_CREDIT"
                    testId="tax-report-donations-credit"
                  />
                )}
                {years.some(year => year.uncreditedDonations.raw > 0) && (
                  <TaxReportRow
                    label={t('Donations With No Tax Credit This Year')}
                    text={ROW_TEXTS.uncreditedDonations}
                    years={years}
                    value={year => year.uncreditedDonations.formatted}
                    line="UNCREDITED_DONATIONS"
                    testId="tax-report-uncredited-donations"
                  />
                )}
                <TaxReportRow
                  label={t('Annual Tax Expense')}
                  text={ROW_TEXTS.annualTaxExpense}
                  years={years}
                  value={year => year.annualTaxExpense.formatted}
                  line="ANNUAL_TAX_EXPENSE"
                  isTotal
                />
                {years.some(year => year.foreignTaxCredit.raw > 0) && (
                  <TaxReportRow
                    label={t('Of it, Covered by Foreign Tax Credit')}
                    text={ROW_TEXTS.foreignTaxCredit}
                    years={years}
                    value={year => year.foreignTaxCredit.formatted}
                    line="FOREIGN_TAX_CREDIT"
                  />
                )}
              </tfoot>
            </Table>
          )}
        </div>
      )}
    </PageLayout>
  );
};
