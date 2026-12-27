import type { ReactElement } from 'react';
import { useCallback, useContext, useEffect } from 'react';
import { graphql } from 'react-relay';
import { useSearchParams } from 'react-router';
import { parseUuidParam } from '../../../../helpers/index.js';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import { FiltersContext } from '../../../../providers/filters-context.js';
import type {
  Shaam6111ReportQuery,
  Shaam6111ReportQuery$data,
} from '../../../../relay/__generated__/Shaam6111ReportQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { Card, CardContent, CardHeader } from '../../../ui/card.js';
import { Shaam6111Filters } from './shaam-6111-filters.js';
import { Shaam6111ReportContent } from './shaam-6111-report-content.js';
import { getShaam6111AvailableYears } from './years.js';

const shaam6111ReportQuery = graphql`
  query Shaam6111ReportQuery($year: Int!, $businessId: UUID) {
    shaam6111(year: $year, businessId: $businessId) {
      id
      year
      data {
        id
        ...Shaam6111ReportContent_data
      }
      business {
        id
        ...HeaderTab_business
      }
      validation {
        ...ValidationIssues_validation
      }
      taxAdjustmentOverrides {
        code
        amount
      }
    }
  }
`;

/** A `?year=` / `?referenceYear=` value, when it is a plausible tax year. */
function parseYearParam(value: string | null): string | undefined {
  return value && /^(19|20)\d{2}$/.test(value) ? value : undefined;
}

export const Shaam6111Report = (): ReactElement => (
  <RelayProvider>
    <Shaam6111ReportScreen />
  </RelayProvider>
);

function Shaam6111ReportScreen() {
  const { setFiltersContext } = useContext(FiltersContext);
  const [searchParams, setSearchParams] = useSearchParams();

  // The year and the business live in the URL, so the annual workflow can link straight to the
  // year it closes and a report can be shared or reloaded as is. Without a year, default to the
  // latest closed year.
  const selectedYear = parseYearParam(searchParams.get('year')) ?? getShaam6111AvailableYears()[0];
  const referenceYear = parseYearParam(searchParams.get('referenceYear'));
  const selectedBusiness = parseUuidParam(searchParams.get('businessId'));

  const updateSearchParam = useCallback(
    (key: 'referenceYear' | 'businessId', value?: string) => {
      setSearchParams(
        previous => {
          const next = new URLSearchParams(previous);
          if (value) {
            next.set(key, value);
          } else {
            next.delete(key);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );
  const setSelectedYear = useCallback(
    (year: string) =>
      setSearchParams(
        previous => {
          const next = new URLSearchParams(previous);
          next.set('year', year);
          // a year is not compared with itself: drop a comparison year equal to the new year, so
          // it doesn't silently come back when the report year changes again
          if (next.get('referenceYear') === year) {
            next.delete('referenceYear');
          }
          return next;
        },
        { replace: true },
      ),
    [setSearchParams],
  );
  const setReferenceYear = useCallback(
    (year?: string) => updateSearchParam('referenceYear', year),
    [updateSearchParam],
  );
  const setSelectedBusiness = useCallback(
    (businessId?: string) => updateSearchParam('businessId', businessId),
    [updateSearchParam],
  );

  const [{ data, fetching, error }, refetch] = useSectionQuery<Shaam6111ReportQuery>(
    shaam6111ReportQuery,
    {
      year: selectedYear ? Number.parseInt(selectedYear, 10) : 0,
      businessId: selectedBusiness,
    },
    { pause: !selectedYear || !selectedBusiness, keepPreviousData: true },
  );

  const showReference = !!referenceYear && referenceYear !== selectedYear;
  const [{ data: referenceData, fetching: referenceFetching, error: referenceError }] =
    useSectionQuery<Shaam6111ReportQuery>(
      shaam6111ReportQuery,
      {
        year: showReference ? Number.parseInt(referenceYear, 10) : 0,
        businessId: selectedBusiness,
      },
      { pause: !showReference || !selectedBusiness, keepPreviousData: true },
    );

  // Compare only once the comparison year has loaded: while it loads, or if it fails, the tabs
  // would show the "changes vs year" badge with no change values, which reads as "no change"
  const loadedReference =
    showReference && !referenceFetching ? referenceData?.shaam6111.data : undefined;

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-x-5" dir="rtl">
        <Shaam6111Filters
          selectedBusiness={selectedBusiness}
          setSelectedBusiness={setSelectedBusiness}
          selectedYear={selectedYear}
          setSelectedYear={setSelectedYear}
          referenceYear={referenceYear}
          setReferenceYear={setReferenceYear}
        />
      </div>,
    );
  }, [
    setFiltersContext,
    selectedBusiness,
    selectedYear,
    referenceYear,
    setSelectedBusiness,
    setSelectedYear,
    setReferenceYear,
  ]);

  return (
    <div className="container mx-auto" dir="rtl">
      <Card className="border-2 border-gray-300">
        <CardHeader className="bg-gray-100 border-b-2 border-gray-300 flex flex-row justify-between items-center">
          <div className="text-center w-full">
            <p className="text-sm font-semibold text-muted-foreground">טופס 6111</p>
            <h1 className="text-2xl font-bold">נספח לטופס הדוח השנתי ליחיד ולחבר בני אדם</h1>
            <h2 className="text-xl">לשנת המס {selectedYear}</h2>
            <p className="text-sm">נתוני הדוחות הכספיים, מאזן, רווח והפסד ודוח ההתאמה למס</p>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Content
            fetching={fetching}
            errorMessage={error && requestErrorMessage(error)}
            referenceErrorMessage={
              showReference && referenceError
                ? `שנת ההשוואה ${referenceYear}: ${requestErrorMessage(referenceError)}`
                : undefined
            }
            data={data}
            referenceData={loadedReference ? referenceData : undefined}
            selectedBusiness={selectedBusiness}
            selectedYear={selectedYear}
            referenceYear={loadedReference ? referenceYear : undefined}
            onSettingsSaved={() => refetch()}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function Content({
  fetching,
  errorMessage,
  referenceErrorMessage,
  data,
  referenceData,
  selectedBusiness,
  selectedYear,
  referenceYear,
  onSettingsSaved,
}: {
  fetching: boolean;
  errorMessage?: string;
  referenceErrorMessage?: string;
  data?: Shaam6111ReportQuery$data;
  referenceData?: Shaam6111ReportQuery$data;
  selectedBusiness?: string;
  selectedYear?: string;
  referenceYear?: string;
  onSettingsSaved?: () => void;
}) {
  // A reload of the report on screen (after its settings or manual amounts are saved) keeps the
  // report in place, with its open tab. Another year or business shows the loading state: the
  // previous report's amounts are not this one's.
  const shown = data?.shaam6111;
  const isShown =
    !!shown?.data && String(shown.year) === selectedYear && shown.business.id === selectedBusiness;
  if (fetching && !isShown) {
    return (
      <div className="container mx-auto p-8 text-center" dir="rtl">
        <p className="text-lg text-gray-600">טוען נתונים...</p>
      </div>
    );
  }

  if (!selectedYear || !selectedBusiness) {
    return (
      <div className="container mx-auto p-8 text-center" dir="rtl">
        <p className="text-lg text-gray-600">יש לבחור עסק ושנת דיווח</p>
      </div>
    );
  }

  const reportData = data?.shaam6111.data;

  if (!reportData) {
    return (
      <div className="container mx-auto p-8 text-center" dir="rtl">
        <p className="text-lg text-gray-600">אין נתונים זמינים עבור העסק והשנה שנבחרו</p>
        {errorMessage && <p className="text-sm text-red-600 mt-2">{errorMessage}</p>}
      </div>
    );
  }

  return (
    <>
      {referenceErrorMessage && (
        <p className="text-sm text-red-600 px-4 pt-4">{referenceErrorMessage}</p>
      )}
      <Shaam6111ReportContent
        data={reportData}
        referenceData={referenceData?.shaam6111.data}
        businessInfo={data.shaam6111.business}
        validation={data.shaam6111.validation}
        selectedBusiness={selectedBusiness}
        selectedYear={selectedYear}
        referenceYear={referenceYear}
        taxAdjustmentOverrides={data.shaam6111.taxAdjustmentOverrides}
        onSettingsSaved={onSettingsSaved}
      />
    </>
  );
}
