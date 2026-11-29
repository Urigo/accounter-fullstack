import { Fragment, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { Printer } from 'lucide-react';
import { useQuery } from 'urql';
import {
  DepreciationReportScreenDocument,
  type DepreciationReportFilter,
} from '../../../../gql/graphql.js';
import { formatStringifyAmount } from '../../../../helpers/index.js';
import { usePrintDocumentTitle } from '../../../../hooks/use-print-document-title.js';
import { useUrlQuery } from '../../../../hooks/use-url-query.js';
import { FiltersContext } from '../../../../providers/filters-context.js';
import { UserContext } from '../../../../providers/user-provider.js';
import { AccounterLoader } from '../../../common/index.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { Button } from '../../../ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { DepreciationCostRefundsTable } from './depreciation-cost-refunds-table.js';
import { DepreciationDisposalsTable } from './depreciation-disposals-table.js';
import { DepreciationRecordRow } from './depreciation-record-row.js';
import { DEPRECIATION_REPORT_FILTERS_QUERY_PARAM } from './depreciation-report-filters-utils.js';
import { DepreciationReportFilters } from './depreciation-report-filters.js';
import { DepreciationSummaryRow } from './depreciation-summary-row.js';
import { DepreciationXlsxDownloadButton } from './download-xlsx-button.js';
import { Form1342 } from './form-1342.js';
import { useReportLabels } from './i18n.js';
import { Ltr } from './ltr.js';
import { ReportLangToggle } from './report-lang-toggle.js';
import { useReportLang } from './use-report-lang.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment DepreciationReportRecordCore on DepreciationCoreRecord {
    id
    originalCost
    reportYearDelta
    reportYearDisposedCost
    reportYearRefundedCost
    totalDepreciableCosts
    reportYearClaimedDepreciation
    pastYearsAccumulatedDepreciation
    reportYearDisposedDepreciation
    reportYearDepreciationCorrection
    totalDepreciation
    netValue
    reportYearDisposalProceeds
    reportYearDisposalGainLoss
  }
`;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DepreciationReportScreen($filters: DepreciationReportFilter!) {
    depreciationReport(filters: $filters) {
      id
      year
      categories {
        id
        category {
          id
          name
          percentage
        }
        records {
          id
          chargeId
          description
          purchaseDate
          activationDate
          statutoryDepreciationRate
          claimedDepreciationRate
          disposalDate
          ...DepreciationReportRecordCore
          ...DepreciationReportDisposals
          ...DepreciationReportCostRefunds
        }
        summary {
          id
          ...DepreciationReportRecordCore
        }
      }
      summary {
        id
        ...DepreciationReportRecordCore
      }
      form1342 {
        ...DepreciationForm1342Print
      }
    }
  }
`;

export const DepreciationReport = (): ReactElement => {
  const { setFiltersContext } = useContext(FiltersContext);
  const { userContext } = useContext(UserContext);
  const { get } = useUrlQuery();
  const [lang, setLang] = useReportLang();
  const t = useReportLabels(lang);
  const initialFilters = useMemo((): DepreciationReportFilter => {
    const defaultFilters: DepreciationReportFilter = {
      financialEntityId: userContext?.context.adminBusinessId,
      year: new Date().getFullYear(),
    };
    const uriFilters = get(DEPRECIATION_REPORT_FILTERS_QUERY_PARAM);
    if (uriFilters) {
      try {
        return JSON.parse(decodeURIComponent(uriFilters)) as DepreciationReportFilter;
      } catch (error) {
        console.error('Failed to parse depreciation report filters from URL', error);
      }
    }
    return defaultFilters;
  }, [userContext?.context.adminBusinessId, get]);
  const [filter, setFilter] = useState<DepreciationReportFilter>(initialFilters);

  const [{ data, fetching }] = useQuery({
    query: DepreciationReportScreenDocument,
    variables: {
      filters: filter,
    },
  });

  const report = data?.depreciationReport;

  // "Save as PDF" names the file after the report shown, which lags the filter while a year loads
  usePrintDocumentTitle(`1342_depreciation_${report?.year ?? filter.year ?? ''}`);

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-x-5">
        <DepreciationReportFilters filter={filter} setFilter={setFilter} lang={lang} />
      </div>,
    );
  }, [filter, setFiltersContext, setFilter, lang]);

  const description = useMemo(() => {
    return t('pageDescription', { year: filter.year ?? '' });
  }, [filter.year, t]);

  return (
    <PageLayout
      title={t('pageTitle')}
      description={description}
      hideHeaderInPrint
      headerActions={
        <div className="flex items-center gap-2 print:hidden">
          <ReportLangToggle lang={lang} setLang={setLang} label={t('languageToggle')} />
          <Button onClick={() => window.print()} disabled={fetching || !report}>
            <Printer className="size-4" />
            {t('printForm1342')}
          </Button>
          <DepreciationXlsxDownloadButton filters={filter} disabled={fetching || !report} t={t} />
        </div>
      }
    >
      {/* Printed instead of the screen content: form 1342, always in Hebrew */}
      {report && <Form1342 data={report.form1342} />}
      <div className="print:hidden" {...(lang === 'he' ? { dir: 'rtl', lang: 'he' } : {})}>
        {fetching ? (
          <AccounterLoader />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="font-bold text-xl">
                <TableHead colSpan={8} className="text-center border-x">
                  {t('listOfAssetsAndCosts')}
                </TableHead>
                <TableHead colSpan={7} className="text-center border-x">
                  {t('depreciation')}
                </TableHead>
                <TableHead className="text-center border-x">{t('remaining')}</TableHead>
                <TableHead className="print:hidden" />
              </TableRow>
              <TableRow className="border-b border-black">
                <TableHead className="whitespace-normal">{t('assetsList')}</TableHead>
                <TableHead className="whitespace-normal">{t('purchaseDate')}</TableHead>
                <TableHead className="whitespace-normal">{t('activationDate')}</TableHead>
                <TableHead className="whitespace-normal">{t('originalCost')}</TableHead>
                <TableHead className="whitespace-normal">{t('yearChanges')}</TableHead>
                <TableHead className="whitespace-normal">{t('yearDisposals')}</TableHead>
                <TableHead className="whitespace-normal">{t('yearCostRefunds')}</TableHead>
                <TableHead className="whitespace-normal">{t('totalDepreciableAssets')}</TableHead>
                <TableHead className="whitespace-normal">{t('statutoryRate')}</TableHead>
                <TableHead className="whitespace-normal">{t('claimedRate')}</TableHead>
                <TableHead className="whitespace-normal">{t('yearClaimedDepreciation')}</TableHead>
                <TableHead className="whitespace-normal">
                  {t('pastYearsAccumulatedDepreciation')}
                </TableHead>
                <TableHead className="whitespace-normal">{t('disposalsDepreciation')}</TableHead>
                <TableHead className="whitespace-normal">{t('depreciationCorrection')}</TableHead>
                <TableHead className="whitespace-normal">{t('totalDepreciation')}</TableHead>
                <TableHead className="whitespace-normal">{t('netBookValue')}</TableHead>
                <TableHead className="whitespace-normal print:hidden">{t('charge')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data?.depreciationReport && (
                <>
                  {data.depreciationReport.categories.map((category, index) => (
                    <Fragment key={category.id}>
                      <TableRow className="font-bold">
                        <TableCell>{t('category', { n: index + 1 })}</TableCell>
                        <TableCell colSpan={2}>
                          <bdi>{category.category.name}</bdi>
                        </TableCell>
                        <TableCell colSpan={5} />
                        <TableCell>
                          <Ltr>{formatStringifyAmount(category.category.percentage, 0)}%</Ltr>
                        </TableCell>
                        <TableCell colSpan={7} />
                        <TableCell className="print:hidden" />
                      </TableRow>
                      {category.records
                        .sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate))
                        .map(record => (
                          <DepreciationRecordRow key={record.id} record={record} t={t} />
                        ))}
                      <DepreciationSummaryRow
                        data={category.summary}
                        groupName={category.category.name}
                        t={t}
                      />
                    </Fragment>
                  ))}
                  <DepreciationSummaryRow data={data.depreciationReport.summary} t={t} />
                </>
              )}
            </TableBody>
          </Table>
        )}
        {!fetching && data?.depreciationReport && (
          <>
            <DepreciationDisposalsTable
              records={data.depreciationReport.categories.flatMap(category => category.records)}
              lang={lang}
            />
            <DepreciationCostRefundsTable
              records={data.depreciationReport.categories.flatMap(category => category.records)}
              lang={lang}
            />
          </>
        )}
      </div>
    </PageLayout>
  );
};
