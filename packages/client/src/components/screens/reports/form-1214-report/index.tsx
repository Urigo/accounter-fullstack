import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, type CombinedError } from 'urql';
import {
  Form1214ReportScreenDocument,
  Form1214SupportedYearsDocument,
} from '../../../../gql/graphql.js';
import { useBusinessYearRange } from '../../../../hooks/use-business-year-range.js';
import {
  askToDiscardChanges,
  useUnsavedChangesGuard,
} from '../../../../hooks/use-unsaved-changes-guard.js';
import { t } from '../../../../i18n/index.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../../../providers/urql-error-handler.js';
import { AccounterSpinner } from '../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Card, CardHeader } from '../../../ui/card.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { Spinner } from '../../../ui/spinner.js';
import { Form1214DownloadButton } from './download-button.js';
import { Form1214ReportProvider, useForm1214DirtySections } from './report-context.js';
import { Form1214ReportSections } from './report-sections.js';
import { Form1214ValidationPanel } from './validation-panel.js';
import {
  form1214UnavailableReason,
  getForm1214YearOptions,
  resolveForm1214Year,
  sortForm1214Years,
} from './years.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query Form1214SupportedYears {
    report1214SupportedYears
  }
`;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query Form1214ReportScreen($year: Int!) {
    report1214(year: $year) {
      id
      year
      owner {
        id
        name
      }
      validation {
        isValid
        ...Form1214ValidationPanel
      }
      ...Form1214ReportSections
    }
  }
`;

// The page shows its own errors inline: skip the client-wide error toast, so one failure is not
// reported twice. Module-level, so the queries' context keeps its identity across renders.
const QUERY_CONTEXT = SUPPRESS_ERROR_TOAST_CONTEXT;

/** The error's message, without urql's "[GraphQL] " / "[Network] " prefix. */
function errorMessage(error: CombinedError): string {
  return error.graphQLErrors[0]?.message ?? error.networkError?.message ?? error.message;
}

/**
 * The annual company report (form 1214) of the active business: its validation, the data it is
 * built from and the file to upload to SHAAM. The year lives in the URL (`?year=`), so the annual
 * audit can link straight to the year it closes, and to a section (`#shareholders`).
 */
export function Form1214Report(): ReactElement {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [{ data: yearsData, fetching: yearsFetching, error: yearsError }] = useQuery({
    query: Form1214SupportedYearsDocument,
    context: QUERY_CONTEXT,
  });
  const supportedYears = useMemo(
    () => sortForm1214Years(yearsData?.report1214SupportedYears ?? []),
    [yearsData],
  );
  // The select lists the business's years; those form 1214 does not support are disabled
  const businessYears = useBusinessYearRange();
  const { minYear, maxYear } = businessYears;
  const yearOptions = useMemo(
    () => getForm1214YearOptions({ minYear, maxYear }, supportedYears),
    [minYear, maxYear, supportedYears],
  );
  const optionsFetching = yearsFetching || businessYears.fetching;
  const hasEnabledYear = yearOptions.some(option => !option.disabled);
  const yearParam = searchParams.get('year');
  // Resolved only once both lists are known, so the URL is not rewritten to a year that the
  // business's years then rule out
  const selectedYear = optionsFetching ? undefined : resolveForm1214Year(yearParam, yearOptions);

  // A year the URL asked for but that cannot be picked (the annual audit links here with the
  // audited year), and the year shown instead. Kept apart from the URL, which the fallback rewrites.
  const [unsupportedYear, setUnsupportedYear] = useState<
    { requested: number; shown: number } | undefined
  >();

  // A missing or unsupported `?year=` falls back to the latest supported year: show it in the URL.
  // The hash (a section anchor) is kept; `setSearchParams` would drop it.
  useEffect(() => {
    if (selectedYear !== undefined && yearParam !== String(selectedYear)) {
      // A missing year (the side-menu link) falls back silently; an explicit one is reported
      if (yearParam && /^\d{4}$/.test(yearParam)) {
        setUnsupportedYear({ requested: Number.parseInt(yearParam, 10), shown: selectedYear });
      }
      const next = new URLSearchParams(location.search);
      next.set('year', String(selectedYear));
      navigate({ search: `?${next.toString()}`, hash: location.hash }, { replace: true });
    }
  }, [selectedYear, yearParam, location.search, location.hash, navigate]);

  const { setDirty, hasDirtySections } = useForm1214DirtySections();

  // Leaving the page loses unsaved edits too: ask first. A `?year=` change on this page is the year
  // select's own question below
  useUnsavedChangesGuard(
    hasDirtySections,
    t('You have unsaved changes in the 1214 report. Discard them and leave?'),
  );

  // A year picked by hand starts at the top of the page: the section anchor is dropped. Switching
  // unmounts the sections, so unsaved edits would be lost: ask first
  const selectYear = useCallback(
    (year: string) => {
      const switchYear = () => {
        setUnsupportedYear(undefined);
        const next = new URLSearchParams(location.search);
        next.set('year', year);
        navigate({ search: `?${next.toString()}` }, { replace: true });
      };
      if (!hasDirtySections()) {
        switchYear();
        return;
      }
      void askToDiscardChanges(
        t('You have unsaved changes in the 1214 report. Discard them and switch year?'),
      ).then(discard => {
        if (discard) {
          switchYear();
        }
      });
    },
    [location.search, navigate, hasDirtySections],
  );

  // The report omits `ownerId`: the server reports on the active business, the only one whose 1214
  // data can be edited
  const [{ data, fetching, error }, reexecute] = useQuery({
    query: Form1214ReportScreenDocument,
    variables: { year: selectedYear ?? 0 },
    pause: selectedYear === undefined,
    context: QUERY_CONTEXT,
  });
  const refresh = useCallback(() => reexecute({ requestPolicy: 'network-only' }), [reexecute]);
  // urql keeps the previous result while another year loads: never show one year as another
  const report = data?.report1214.year === selectedYear ? data?.report1214 : undefined;

  // The sections render only once the report loads, after the browser looked for the hash's
  // element: scroll to it then, once per hash, so a refresh does not scroll the page back
  const hasReport = !!report;
  const scrolledHash = useRef<string | null>(null);
  useEffect(() => {
    if (hasReport && location.hash && scrolledHash.current !== location.hash) {
      const element = document.getElementById(location.hash.slice(1));
      if (element) {
        scrolledHash.current = location.hash;
        element.scrollIntoView();
      }
    }
  }, [hasReport, location.hash]);

  const loadError = yearsError ?? error;
  let disabledReason: string | undefined;
  if (!report) {
    disabledReason = loadError ? t('Could not load the report') : t('Loading');
  } else if (!report.validation.isValid) {
    disabledReason = t('Resolve the blocking issues');
  }

  return (
    <div className="container mx-auto space-y-4 p-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">{t('Form 1214: annual company report')}</h1>
            {report && <p className="text-sm text-muted-foreground">{report.owner.name}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {report && fetching && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Spinner />
                {t('Refreshing…')}
              </span>
            )}
            <Label htmlFor="form-1214-year">{t('Tax year')}</Label>
            <Select
              value={selectedYear ? String(selectedYear) : ''}
              onValueChange={selectYear}
              disabled={optionsFetching || !hasEnabledYear}
            >
              <SelectTrigger id="form-1214-year" className="w-28">
                <SelectValue placeholder={t('Year')} />
              </SelectTrigger>
              <SelectContent>
                {yearOptions.map(({ year, disabled, reason }) => (
                  <SelectItem key={year} value={String(year)} disabled={disabled}>
                    {year}
                    {reason && <span className="ms-2 text-xs text-muted-foreground">{reason}</span>}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedYear !== undefined && (
              <Form1214DownloadButton year={selectedYear} disabledReason={disabledReason} />
            )}
          </div>
        </CardHeader>
      </Card>

      {loadError && (
        <Alert variant="destructive">
          <AlertTitle>{t('Failed to load the 1214 report')}</AlertTitle>
          <AlertDescription>{errorMessage(loadError)}</AlertDescription>
        </Alert>
      )}
      {unsupportedYear && unsupportedYear.shown === selectedYear && (
        <Alert>
          <AlertTitle>
            {t('Form 1214 is not available for {year}', { year: unsupportedYear.requested })}
          </AlertTitle>
          <AlertDescription>
            {t('{reason}. Showing {year} instead.', {
              reason: form1214UnavailableReason(unsupportedYear.requested, yearOptions),
              year: unsupportedYear.shown,
            })}
          </AlertDescription>
        </Alert>
      )}
      {!loadError && !optionsFetching && !hasEnabledYear && (
        <Alert>
          <AlertTitle>{t('No supported tax years')}</AlertTitle>
          <AlertDescription>
            {t("Form 1214 cannot be generated for any of the business's years yet.")}
          </AlertDescription>
        </Alert>
      )}
      {report ? (
        <Form1214ReportProvider year={report.year} refresh={refresh} setDirty={setDirty}>
          <Form1214ValidationPanel validation={report.validation} />
          <Form1214ReportSections report={report} />
        </Form1214ReportProvider>
      ) : (
        !loadError &&
        (optionsFetching || selectedYear !== undefined) && (
          <div className="flex justify-center p-8">
            <AccounterSpinner className="size-24" />
          </div>
        )
      )}
    </div>
  );
}
