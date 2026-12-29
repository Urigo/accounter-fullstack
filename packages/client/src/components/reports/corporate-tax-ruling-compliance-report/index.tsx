import { useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useParams } from 'react-router';
import { Currency } from '../../../gql/graphql.js';
import { getCurrencyFormatter } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import type { CorporateTaxRulingComplianceReport_differences$data } from '../../../relay/__generated__/CorporateTaxRulingComplianceReport_differences.graphql.js';
import type {
  CorporateTaxRulingComplianceReportQuery,
  CorporateTaxRulingComplianceReportQuery$data,
} from '../../../relay/__generated__/CorporateTaxRulingComplianceReportQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { useStoreFragments } from '../../../relay/use-store-fragment.js';
import { PrintToPdfButton, Tooltip } from '../../common/index.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Indicator } from '../../ui/indicator.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { AmountCell } from './amount-cell.js';
import { CorporateTaxRulingComplianceReportFilter } from './corporate-tax-ruling-compliance-report-filters.js';
import { RuleCell } from './rule-cell.js';

/** What the report would show after the ledger's suggested changes: slow, so it arrives later. */
const differencesFragment = graphql`
  fragment CorporateTaxRulingComplianceReport_differences on CorporateTaxRulingComplianceReport {
    differences {
      id
      totalIncome {
        formatted
        raw
        currency
      }
      researchAndDevelopmentExpenses {
        formatted
        raw
        currency
      }
      rndRelativeToIncome {
        ...RuleCell_rule
      }
      localDevelopmentExpenses {
        formatted
        raw
        currency
      }
      localDevelopmentRelativeToRnd {
        ...RuleCell_rule
      }
      foreignDevelopmentExpenses {
        formatted
        raw
        currency
      }
      foreignDevelopmentRelativeToRnd {
        ...RuleCell_rule
      }
      businessTripRndExpenses {
        formatted
        raw
        currency
      }
    }
  }
`;

const corporateTaxRulingComplianceReportQuery = graphql`
  query CorporateTaxRulingComplianceReportQuery($years: [Int!]!) {
    corporateTaxRulingComplianceReport(years: $years) {
      id
      year
      totalIncome {
        formatted
        raw
        currency
      }
      researchAndDevelopmentExpenses {
        formatted
        raw
        currency
      }
      rndRelativeToIncome {
        rule
        ...RuleCell_rule
      }
      localDevelopmentExpenses {
        formatted
        raw
        currency
      }
      localDevelopmentRelativeToRnd {
        rule
        ...RuleCell_rule
      }
      foreignDevelopmentExpenses {
        formatted
        raw
        currency
      }
      foreignDevelopmentRelativeToRnd {
        rule
        ...RuleCell_rule
      }
      businessTripRndExpenses {
        formatted
        raw
        currency
      }
      ...CorporateTaxRulingComplianceReport_differences @defer
    }
  }
`;

const NO_REPORTS: CorporateTaxRulingComplianceReportQuery$data['corporateTaxRulingComplianceReport'] =
  [];

const formatter = (amount: number, currency: Currency) =>
  getCurrencyFormatter(currency).format(amount);

function multipleOptionalFormatter(amounts: number[], currency: Currency) {
  if (amounts.length === 0) return undefined;
  return formatter(
    amounts.reduce((acc, curr) => acc + curr, 0),
    currency,
  );
}

export const CorporateTaxRulingComplianceReport = (): ReactElement => (
  <RelayProvider>
    <CorporateTaxRulingComplianceReportScreen />
  </RelayProvider>
);

const CorporateTaxRulingComplianceReportScreen = (): ReactElement => {
  const { year: yearFromUrl } = useParams<{ year: string }>();
  const { setFiltersContext } = useContext(FiltersContext);
  const [years, setYears] = useState<number[]>(
    yearFromUrl ? [Number(yearFromUrl)] : [new Date().getFullYear()],
  );

  // fetch data
  const [{ data, fetching }] = useSectionQuery<CorporateTaxRulingComplianceReportQuery>(
    corporateTaxRulingComplianceReportQuery,
    {
      years,
    },
    { keepPreviousData: true },
  );

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-2">
        <CorporateTaxRulingComplianceReportFilter years={years} setYears={setYears} />
      </div>,
    );
  }, [years, fetching, setFiltersContext]);

  const reports = data?.corporateTaxRulingComplianceReport ?? NO_REPORTS;
  const loaded = useStoreFragments<CorporateTaxRulingComplianceReport_differences$data>(
    differencesFragment,
    reports,
  );
  const yearlyReports = useMemo(
    () => reports.map((report, i) => ({ ...report, differences: loaded[i]?.differences })),
    [reports, loaded],
  );

  return (
    <PageLayout
      title={t('Corporate Tax Ruling Compliance Report')}
      headerActions={
        <PrintToPdfButton filename={`corporate_tax_ruling_compliance_${years[0] ?? ''}`} />
      }
    >
      {fetching ? (
        <AccounterBarSpinner className="self-center" />
      ) : (
        <div className="flex flex-col gap-4">
          {yearlyReports && (
            <Table className="text-base">
              <TableHeader>
                <TableRow>
                  <TableHead />
                  {years.map(year => (
                    <TableHead key={year}>
                      <Tooltip
                        content={t('Checking for ledger suggested changes')}
                        asChild
                        disabled={!!yearlyReports.find(report => report.year === year)?.differences}
                      >
                        <Indicator
                          inline
                          size={12}
                          processing={
                            !yearlyReports.find(report => report.year === year)?.differences
                          }
                          disabled={
                            !!yearlyReports.find(report => report.year === year)?.differences
                          }
                          color="orange"
                        >
                          {year}
                        </Indicator>
                      </Tooltip>
                    </TableHead>
                  ))}
                  <TableHead key="sum">{t('Summary')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell>{t('Total Income')}</TableCell>
                  {yearlyReports.map(report => (
                    <AmountCell
                      key={report.year}
                      originalAmount={report.totalIncome.formatted}
                      diffAmount={report.differences?.totalIncome?.formatted ?? undefined}
                    />
                  ))}
                  <AmountCell
                    key="sum"
                    originalAmount={formatter(
                      yearlyReports
                        .map(report => report.totalIncome.raw)
                        .reduce((acc, curr) => acc + curr, 0),
                      yearlyReports[0].totalIncome.currency,
                    )}
                    diffAmount={multipleOptionalFormatter(
                      yearlyReports
                        .map(
                          report => report.differences?.totalIncome?.raw ?? report.totalIncome.raw,
                        )
                        .filter(value => !!value) as number[],
                      yearlyReports[0].totalIncome.currency,
                    )}
                  />
                </TableRow>
                <TableRow>
                  <TableCell>{t('Total R&D Expensess')}</TableCell>
                  {yearlyReports.map(report => (
                    <AmountCell
                      key={report.year}
                      originalAmount={report.researchAndDevelopmentExpenses.formatted}
                      diffAmount={
                        report.differences?.researchAndDevelopmentExpenses?.formatted ?? undefined
                      }
                    />
                  ))}
                  <AmountCell
                    key="sum"
                    originalAmount={formatter(
                      yearlyReports
                        .map(report => report.researchAndDevelopmentExpenses.raw)
                        .reduce((acc, curr) => acc + curr, 0),
                      yearlyReports[0].researchAndDevelopmentExpenses.currency,
                    )}
                    diffAmount={multipleOptionalFormatter(
                      yearlyReports
                        .map(
                          report =>
                            report.differences?.researchAndDevelopmentExpenses?.raw ??
                            report.researchAndDevelopmentExpenses.raw,
                        )
                        .filter(value => !!value) as number[],
                      yearlyReports[0].researchAndDevelopmentExpenses.currency,
                    )}
                  />
                </TableRow>
                <TableRow>
                  <TableHead>
                    <Tooltip
                      content={yearlyReports[0]?.rndRelativeToIncome.rule}
                      className="max-w-[220px] whitespace-normal"
                    >
                      <p>{t('R&D Expenses out of Income')}</p>
                    </Tooltip>
                  </TableHead>
                  {yearlyReports.map(report => (
                    <RuleCell
                      key={report.year}
                      originalRuleData={report.rndRelativeToIncome}
                      diffRuleData={report.differences?.rndRelativeToIncome ?? undefined}
                    />
                  ))}
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableCell>{t('Local Development Expenses')}</TableCell>
                  {yearlyReports.map(report => (
                    <AmountCell
                      key={report.year}
                      originalAmount={report.localDevelopmentExpenses.formatted}
                      diffAmount={
                        report.differences?.localDevelopmentExpenses?.formatted ?? undefined
                      }
                    />
                  ))}
                  <AmountCell
                    key="sum"
                    originalAmount={formatter(
                      yearlyReports
                        .map(report => report.localDevelopmentExpenses.raw)
                        .reduce((acc, curr) => acc + curr, 0),
                      yearlyReports[0].localDevelopmentExpenses.currency,
                    )}
                    diffAmount={multipleOptionalFormatter(
                      yearlyReports
                        .map(
                          report =>
                            report.differences?.localDevelopmentExpenses?.raw ??
                            report.localDevelopmentExpenses.raw,
                        )
                        .filter(value => !!value) as number[],
                      yearlyReports[0].localDevelopmentExpenses.currency,
                    )}
                  />
                </TableRow>
                <TableRow>
                  <TableHead>
                    <Tooltip
                      content={yearlyReports[0]?.localDevelopmentRelativeToRnd.rule}
                      className="max-w-[220px] whitespace-normal"
                    >
                      <p>{t('Local Development out of R&D')}</p>
                    </Tooltip>
                  </TableHead>
                  {yearlyReports.map(report => (
                    <RuleCell
                      key={report.year}
                      originalRuleData={report.localDevelopmentRelativeToRnd}
                      diffRuleData={report.differences?.localDevelopmentRelativeToRnd ?? undefined}
                    />
                  ))}
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableCell>{t('Foreign Development Expenses')}</TableCell>
                  {yearlyReports.map(report => (
                    <AmountCell
                      key={report.year}
                      originalAmount={report.foreignDevelopmentExpenses.formatted}
                      diffAmount={
                        report.differences?.foreignDevelopmentExpenses?.formatted ?? undefined
                      }
                    />
                  ))}
                  <AmountCell
                    key="sum"
                    originalAmount={formatter(
                      yearlyReports
                        .map(report => report.foreignDevelopmentExpenses.raw)
                        .reduce((acc, curr) => acc + curr, 0),
                      yearlyReports[0].foreignDevelopmentExpenses.currency,
                    )}
                    diffAmount={multipleOptionalFormatter(
                      yearlyReports
                        .map(
                          report =>
                            report.differences?.foreignDevelopmentExpenses?.raw ??
                            report.foreignDevelopmentExpenses.raw,
                        )
                        .filter(value => !!value) as number[],
                      yearlyReports[0].foreignDevelopmentExpenses.currency,
                    )}
                  />
                </TableRow>
                <TableRow>
                  <TableHead>
                    <Tooltip
                      content={yearlyReports[0]?.foreignDevelopmentRelativeToRnd.rule}
                      className="max-w-[220px] whitespace-normal"
                    >
                      <p>{t('Foreign Development out of R&D')}</p>
                    </Tooltip>
                  </TableHead>
                  {yearlyReports.map(report => (
                    <RuleCell
                      key={report.year}
                      originalRuleData={report.foreignDevelopmentRelativeToRnd}
                      diffRuleData={
                        report.differences?.foreignDevelopmentRelativeToRnd ?? undefined
                      }
                    />
                  ))}
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableCell>{t('R&D Business Trips Expenses')}</TableCell>
                  {yearlyReports.map(report => (
                    <AmountCell
                      key={report.year}
                      originalAmount={report.businessTripRndExpenses.formatted}
                      diffAmount={
                        report.differences?.businessTripRndExpenses?.formatted ?? undefined
                      }
                    />
                  ))}
                  <AmountCell
                    key="sum"
                    originalAmount={formatter(
                      yearlyReports
                        .map(report => report.businessTripRndExpenses.raw)
                        .reduce((acc, curr) => acc + curr, 0),
                      yearlyReports[0].businessTripRndExpenses.currency,
                    )}
                    diffAmount={multipleOptionalFormatter(
                      yearlyReports
                        .map(
                          report =>
                            report.differences?.businessTripRndExpenses?.raw ??
                            report.businessTripRndExpenses.raw,
                        )
                        .filter(value => !!value) as number[],
                      yearlyReports[0].businessTripRndExpenses.currency,
                    )}
                  />
                </TableRow>
              </TableBody>
            </Table>
          )}
        </div>
      )}
    </PageLayout>
  );
};
