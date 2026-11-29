import {
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';
import { useQuery } from 'urql';
import {
  DepreciationReportScreenDocument,
  type DepreciationReportFilter,
} from '../../../../gql/graphql.js';
import { formatStringifyAmount } from '../../../../helpers/index.js';
import { useUrlQuery } from '../../../../hooks/use-url-query.js';
import { FiltersContext } from '../../../../providers/filters-context.js';
import { UserContext } from '../../../../providers/user-provider.js';
import { AccounterLoader, PrintToPdfButton } from '../../../common/index.js';
import { PageLayout } from '../../../layout/page-layout.js';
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
import {
  parseReportLang,
  REPORT_LANG_QUERY_PARAM,
  useReportLabels,
  type ReportLang,
} from './i18n.js';
import { Ltr } from './ltr.js';
import { ReportLangToggle } from './report-lang-toggle.js';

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
    }
  }
`;

export const DepreciationReport = (): ReactElement => {
  const { setFiltersContext } = useContext(FiltersContext);
  const { userContext } = useContext(UserContext);
  const { get, set } = useUrlQuery();
  const [lang, setLang] = useState<ReportLang>(() => parseReportLang(get(REPORT_LANG_QUERY_PARAM)));
  const t = useReportLabels(lang);
  const changeLang = useCallback(
    (newLang: ReportLang) => {
      setLang(newLang);
      // English is the default: keep it out of the URL
      set(REPORT_LANG_QUERY_PARAM, newLang === 'en' ? null : newLang);
    },
    [set],
  );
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

  const rtlProps = lang === 'he' ? ({ dir: 'rtl', lang: 'he' } as const) : {};

  return (
    <PageLayout
      title={t('pageTitle')}
      description={description}
      headerActions={
        <div className="flex items-center gap-2">
          <ReportLangToggle lang={lang} setLang={changeLang} label={t('languageToggle')} />
          <PrintToPdfButton filename={`depreciation_report_${filter.year ?? ''}`} />
        </div>
      }
    >
      {fetching ? (
        <AccounterLoader />
      ) : (
        <Table {...rtlProps}>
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
              <TableHead className="whitespace-normal text-start">{t('assetsList')}</TableHead>
              <TableHead className="whitespace-normal text-start">{t('purchaseDate')}</TableHead>
              <TableHead className="whitespace-normal text-start">{t('activationDate')}</TableHead>
              <TableHead className="whitespace-normal text-start">{t('originalCost')}</TableHead>
              <TableHead className="whitespace-normal text-start">{t('yearChanges')}</TableHead>
              <TableHead className="whitespace-normal text-start">{t('yearDisposals')}</TableHead>
              <TableHead className="whitespace-normal text-start">{t('yearCostRefunds')}</TableHead>
              <TableHead className="whitespace-normal text-start">
                {t('totalDepreciableAssets')}
              </TableHead>
              <TableHead className="whitespace-normal text-start">{t('statutoryRate')}</TableHead>
              <TableHead className="whitespace-normal text-start">{t('claimedRate')}</TableHead>
              <TableHead className="whitespace-normal text-start">
                {t('yearClaimedDepreciation')}
              </TableHead>
              <TableHead className="whitespace-normal text-start">
                {t('pastYearsAccumulatedDepreciation')}
              </TableHead>
              <TableHead className="whitespace-normal text-start">
                {t('disposalsDepreciation')}
              </TableHead>
              <TableHead className="whitespace-normal text-start">
                {t('depreciationCorrection')}
              </TableHead>
              <TableHead className="whitespace-normal text-start">
                {t('totalDepreciation')}
              </TableHead>
              <TableHead className="whitespace-normal text-start">{t('netBookValue')}</TableHead>
              <TableHead className="whitespace-normal text-start print:hidden">
                {t('charge')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data?.depreciationReport && (
              <>
                {data.depreciationReport.categories.map((category, index) => (
                  <Fragment key={category.id}>
                    <TableRow className="font-bold">
                      <TableCell>{t('category', { n: index + 1 })}</TableCell>
                      <TableCell colSpan={2}>{category.category.name}</TableCell>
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
    </PageLayout>
  );
};
