import { useCallback, useEffect, useMemo, type ReactElement } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from 'urql';
import {
  Form973ProfileDocument,
  Form973ReportScreenDocument,
  type Report973ProfileInput,
} from '../../../../gql/graphql.js';
import { useUpdateReport973Profile } from '../../../../hooks/use-update-report-973-profile.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../../../providers/urql-error-handler.js';
import {
  countErrors,
  FormIssues,
  NotRequiredBanner,
  PrintableReportPage,
  ReloadingFade,
  ReportControls,
} from '../tax-form-print-kit/index.js';
import { Form973EditingContext, type Form973Editing } from './editing-context.js';
import { Form973Sheet } from './form-sheet.js';
import {
  form973FileName,
  resolveForm973Year,
  selectableForm973Years,
  toOverrideInput,
  type CellOverrideValue,
} from './helpers.js';
import { ProfileEditorDialog } from './profile-editor.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query Form973ReportScreen($year: Int!) {
    report973(year: $year) {
      id
      year
      required
      issues {
        id
        ruleId
        severity
        message
        path
        part
      }
      ...Form973Sheet
    }
  }
`;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query Form973Profile($year: Int!) {
    report973Profile(year: $year) {
      id
      year
      groupFigures {
        groupRevenueBillions
        groupEmployees
        groupSalaries
      }
      partEBaseline {
        israelEmployees
        groupEmployees
        israelSalaries
        groupSalaries
      }
      effectivePartEBaseline {
        sourceYear
      }
      competitiveEnterprise {
        indirect
        directOverride
      }
      regulation10 {
        applied
      }
      declaration {
        signerName
        signerRole
        signedOn
      }
      partFInputs {
        productionAttribution
        marketingAttribution
      }
      cellOverrides {
        cellId
        numberValue
        textValue
      }
    }
  }
`;

// The page shows its own errors inline: skip the client-wide error toast
const QUERY_CONTEXT = SUPPRESS_ERROR_TOAST_CONTEXT;

/**
 * Form 973, the annual notice of a technological / preferred enterprise: the official form filled
 * in from the books and the year's profile, printable as two A4 pages, with what to check before it
 * is signed. The year lives in the URL (`?year=`), so the annual audit can link to the year it
 * closes. The report omits `ownerId`: the server reports on the active business, the only one
 * whose profile can be edited. The profile editor and the per-cell overrides save through
 * `updateReport973Profile` and then reload the report.
 */
export function Form973Report(): ReactElement {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const yearParam = searchParams.get('year');
  const year = resolveForm973Year(yearParam);

  // A missing or invalid `?year=` falls back to a year: show it in the URL
  useEffect(() => {
    if (yearParam !== String(year)) {
      navigate({ search: `?year=${year}` }, { replace: true });
    }
  }, [yearParam, year, navigate]);

  const [{ data, fetching, error }, reloadReport] = useQuery({
    query: Form973ReportScreenDocument,
    variables: { year },
    context: QUERY_CONTEXT,
  });
  // urql keeps the previous result while another year loads: never show one year as another
  const report = data?.report973.year === year ? data.report973 : undefined;

  const [{ data: profileData }, reloadProfile] = useQuery({
    query: Form973ProfileDocument,
    variables: { year },
    context: QUERY_CONTEXT,
  });
  const profile = profileData?.report973Profile.year === year ? profileData.report973Profile : null;

  const refresh = useCallback(() => {
    reloadReport({ requestPolicy: 'network-only' });
    reloadProfile({ requestPolicy: 'network-only' });
  }, [reloadReport, reloadProfile]);

  const { fetching: saving, updateReport973Profile } = useUpdateReport973Profile();

  const saveProfile = useCallback(
    async (input: Report973ProfileInput, what: string) => {
      const saved = await updateReport973Profile({ year, input }, what);
      if (saved) {
        refresh();
      }
      return saved;
    },
    [year, updateReport973Profile, refresh],
  );

  // The whole list of overrides is sent: the block is replaced as a whole
  const editing = useMemo<Form973Editing | null>(
    () =>
      profile
        ? {
            overrides: profile.cellOverrides,
            saving,
            saveOverrides: (overrides: CellOverrideValue[], what: string) =>
              saveProfile({ cellOverrides: toOverrideInput(overrides) }, what),
          }
        : null,
    [profile, saving, saveProfile],
  );

  const selectYear = useCallback(
    (next: number) => navigate({ search: `?year=${next}` }, { replace: true }),
    [navigate],
  );

  return (
    <PrintableReportPage
      title="Form 973"
      description="Annual notice of a technological / preferred enterprise (Law for the Encouragement of Capital Investments)"
      printFileName={form973FileName(year)}
      ready={report !== undefined}
      fetching={fetching}
      error={error}
      errorCount={report ? countErrors(report.issues) : 0}
      controls={
        <ReportControls year={year} onYearChange={selectYear} years={selectableForm973Years()}>
          <ProfileEditorDialog
            year={year}
            profile={profile}
            saving={saving}
            onSave={input => saveProfile(input, 'profile')}
          />
        </ReportControls>
      }
    >
      {report && (
        <>
          {!report.required && (
            <NotRequiredBanner title={`Form 973 is not required for ${report.year}`}>
              Per the recorded tax-incentive regimes, this company is not a preferred or
              technological enterprise in {report.year}. The form is still shown below, filled in
              from the books.
            </NotRequiredBanner>
          )}
          <FormIssues issues={report.issues} testId="form-973-issues" />
          <Form973EditingContext.Provider value={editing}>
            <ReloadingFade fetching={fetching}>
              <Form973Sheet data={report} />
            </ReloadingFade>
          </Form973EditingContext.Provider>
        </>
      )}
    </PrintableReportPage>
  );
}
