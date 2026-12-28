import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useNavigate, useSearchParams } from 'react-router';
import type { Report973ProfileInput } from '../../../../gql/schema-types.js';
import { requestErrorMessage } from '../../../../helpers/response-error.js';
import { useBusinessYearRange } from '../../../../hooks/use-business-year-range.js';
import { useUpdateReport973Profile } from '../../../../hooks/use-update-report-973-profile.js';
import { t } from '../../../../i18n/index.js';
import type { Form973ReportProfileQuery } from '../../../../relay/__generated__/Form973ReportProfileQuery.graphql.js';
import type { Form973ReportQuery } from '../../../../relay/__generated__/Form973ReportQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import {
  countErrors,
  FormIssues,
  NotRequiredBanner,
  PrintableReportPage,
  ReloadingFade,
  ReportControls,
} from '../tax-form-print-kit/index.js';
import { toRndOverrideInput, type RndOverrideValue } from './classification-overrides.js';
import { ClassificationSection } from './classification-table.js';
import { Form973EditingContext, type Form973Editing } from './editing-context.js';
import { Form973Sheet } from './form-sheet.js';
import {
  buildForm973View,
  form973FileName,
  manualPartsOf,
  manualPartsPrintNotice,
  resolveForm973Year,
  selectableForm973Years,
  toOverrideInput,
  withoutOverride,
  type CellOverrideValue,
} from './helpers.js';
import { rndToolsTaxCategoryOptions } from './parts-bcd.js';
import { ProfileEditorDialog } from './profile-editor.js';

const form973ReportQuery = graphql`
  query Form973ReportQuery($year: Int!) {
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
      ...Report973_report
    }
  }
`;

const form973ReportProfileQuery = graphql`
  query Form973ReportProfileQuery($year: Int!) {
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
        values {
          israelEmployees
          groupEmployees
          israelSalaries
          groupSalaries
        }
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
      partDInputs {
        unrelatedAbroadQualifying
        toolsInIsraelTaxCategoryIds
        knowledgeAcquisitions {
          description
          year
          amount
          location
          qualifying
        }
      }
      effectivePartDInputs {
        unrelatedAbroadQualifying
        unrelatedAbroadQualifyingYear
        knowledgeAcquisitions {
          description
          year
          amount
          location
          qualifying
        }
        knowledgeAcquisitionsYear
        toolsInIsraelTaxCategoryIds
        toolsInIsraelTaxCategoryIdsYear
      }
      rndClassificationOverrides {
        chargeId
        taxCategoryId
        row
        location
        qualifying
      }
      effectiveRndClassificationOverrides {
        chargeId
        taxCategoryId
        row
        location
        qualifying
        year
      }
      cellOverrides {
        cellId
        numberValue
        textValue
      }
    }
  }
`;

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
  const { minYear: firstYear } = useBusinessYearRange();
  const year = resolveForm973Year(yearParam);

  // A missing or invalid `?year=` falls back to a year: show it in the URL
  useEffect(() => {
    if (yearParam !== String(year)) {
      navigate({ search: `?year=${year}` }, { replace: true });
    }
  }, [yearParam, year, navigate]);

  const [{ data, fetching, error }, reloadReport] = useSectionQuery<Form973ReportQuery>(
    form973ReportQuery,
    { year },
    { keepPreviousData: true, quiet: true },
  );
  // The previous result stays while another year loads: never show one year as another
  const report = data?.report973.year === year ? data.report973 : undefined;

  const [{ data: profileData, fetching: profileFetching, error: profileError }, reloadProfile] =
    useSectionQuery<Form973ReportProfileQuery>(
      form973ReportProfileQuery,
      { year },
      { keepPreviousData: true, quiet: true },
    );
  const profile = profileData?.report973Profile.year === year ? profileData.report973Profile : null;

  // What the last save stored, until the profile is read again. Two saves in a row must not build
  // on the list the page read before the first: each starts from what the server returned last.
  // Both lists (the cell overrides and Part D's classification overrides) are replaced as a whole
  // by a save, so both are kept.
  const [saved, setSaved] = useState<{
    year: number;
    overrides: CellOverrideValue[];
    rndOverrides: RndOverrideValue[] | null;
  } | null>(null);
  const refetch = useRef<'idle' | 'waiting' | 'running'>('idle');
  useEffect(() => {
    if (refetch.current === 'waiting' && profileFetching) {
      refetch.current = 'running';
    } else if (refetch.current === 'running' && !profileFetching) {
      refetch.current = 'idle';
      // a refetch that failed read nothing new: what the save stored stays the base
      if (!profileError) {
        setSaved(null);
      }
    }
  }, [profileFetching, profileError]);
  const overrides = useMemo<readonly CellOverrideValue[]>(
    () => (saved?.year === year ? saved.overrides : (profile?.cellOverrides ?? [])),
    [saved, year, profile],
  );
  const rndOverrides = useMemo<readonly RndOverrideValue[]>(
    () =>
      (saved?.year === year ? saved.rndOverrides : null) ??
      profile?.rndClassificationOverrides ??
      [],
    [saved, year, profile],
  );

  const refresh = useCallback(() => {
    reloadReport();
    reloadProfile();
  }, [reloadReport, reloadProfile]);

  const { fetching: mutating, updateReport973Profile } = useUpdateReport973Profile();
  // a save is not over until the profile is read again
  const saving = mutating || profileFetching;

  const saveProfile = useCallback(
    async (input: Report973ProfileInput, what: string) => {
      const result = await updateReport973Profile({ year, input }, what);
      if (result) {
        setSaved({
          year,
          overrides: [...result.cellOverrides],
          rndOverrides: result.rndClassificationOverrides
            ? [...result.rndClassificationOverrides]
            : null,
        });
        if (refetch.current === 'idle') {
          refetch.current = 'waiting';
        }
        refresh();
      }
      return result !== null;
    },
    [year, updateReport973Profile, refresh],
  );

  // The whole list of overrides is sent: the block is replaced as a whole
  const saveOverrides = useCallback(
    (next: CellOverrideValue[], what: string) =>
      saveProfile({ cellOverrides: toOverrideInput(next) }, what),
    [saveProfile],
  );
  const editing = useMemo<Form973Editing | null>(
    () => (profile ? { overrides, saving, saveOverrides } : null),
    [profile, overrides, saving, saveOverrides],
  );
  // The list of classification overrides is replaced as a whole too
  const saveRndOverrides = useCallback(
    (next: RndOverrideValue[], what: string) =>
      saveProfile({ rndClassificationOverrides: toRndOverrideInput(next) }, what),
    [saveProfile],
  );
  const classificationEditing = useMemo(
    () =>
      profile
        ? {
            overrides: rndOverrides,
            effective: profile.effectiveRndClassificationOverrides,
            saving,
            save: saveRndOverrides,
          }
        : null,
    [profile, rndOverrides, saving, saveRndOverrides],
  );

  // overrides saved under an ID the form does not have (the layout changed): listed in the editor
  const view = useMemo(() => (report ? buildForm973View(report) : null), [report]);
  const staleOverrides = useMemo(
    () => (view ? overrides.filter(override => !view.cellIds.has(override.cellId)) : []),
    [view, overrides],
  );
  const rndTaxCategories = useMemo(
    () => rndToolsTaxCategoryOptions(view?.partD?.classification ?? []),
    [view],
  );
  const manualParts = view ? manualPartsOf(view) : [];
  // a year without a layout has no form to show or print
  const noLayout = view !== null && view.version === null;

  const selectYear = useCallback(
    (next: number) => navigate({ search: `?year=${next}` }, { replace: true }),
    [navigate],
  );

  return (
    <PrintableReportPage
      title={t('Form 973')}
      description={t(
        'Annual notice of a technological / preferred enterprise (Law for the Encouragement of Capital Investments)',
      )}
      printFileName={form973FileName(year)}
      ready={report !== undefined}
      fetching={fetching}
      error={error}
      errorCount={report ? countErrors(report.issues) : 0}
      printNotice={manualParts.length > 0 ? manualPartsPrintNotice(manualParts) : undefined}
      printDisabled={noLayout}
      controls={
        <ReportControls
          year={year}
          onYearChange={selectYear}
          years={selectableForm973Years(new Date(), { firstYear, selectedYear: year })}
        >
          <ProfileEditorDialog
            year={year}
            profile={profile}
            rndTaxCategories={rndTaxCategories}
            saving={saving}
            onSave={input => saveProfile(input, t('profile'))}
            staleOverrides={staleOverrides}
            onRemoveOverride={cellId =>
              saveOverrides(
                withoutOverride(overrides, cellId),
                t('removed override of {cell}', { cell: cellId }),
              )
            }
          />
        </ReportControls>
      }
    >
      {profileError && (
        <Alert variant="destructive" className="print:hidden" data-testid="profile-error">
          <AlertTitle>{t('Could not load the form 973 profile')}</AlertTitle>
          <AlertDescription>{requestErrorMessage(profileError)}</AlertDescription>
        </Alert>
      )}
      {report && (
        <>
          {!report.required && (
            <NotRequiredBanner
              title={t('Form 973 is not required for {year}', { year: report.year })}
            >
              {t(
                'Per the recorded tax-incentive regimes, this company is not a preferred or technological enterprise in {year}.',
                { year: report.year },
              )}
              {noLayout ? '' : ` ${t('The form is still shown below, filled in from the books.')}`}
            </NotRequiredBanner>
          )}
          <FormIssues issues={report.issues} testId="form-973-issues" />
          {noLayout ? (
            <Alert className="print:hidden" data-testid="no-layout-notice">
              <AlertTitle>{t('No form 973 layout for this tax year yet')}</AlertTitle>
              <AlertDescription>
                {t('The form for {year} is not supported, so there is nothing to show or print.', {
                  year: report.year,
                })}
              </AlertDescription>
            </Alert>
          ) : (
            <Form973EditingContext.Provider value={editing}>
              <ReloadingFade fetching={fetching}>
                <Form973Sheet data={report} issues={report.issues} />
                {view?.partD && (
                  <ClassificationSection
                    rows={view.partD.classification}
                    year={year}
                    editing={classificationEditing}
                  />
                )}
              </ReloadingFade>
            </Form973EditingContext.Provider>
          )}
        </>
      )}
    </PrintableReportPage>
  );
}
