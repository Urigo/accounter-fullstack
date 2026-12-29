import type { ReactElement } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Shaam6111ValidationSeverity } from '../../../../gql/schema-types.js';
import { direction, t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import type { ValidationIssues_validation$key } from '../../../../relay/__generated__/ValidationIssues_validation.graphql.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';

/** Read by the report too, which shows the header warnings on their own tab. */
export const validationIssuesFragment = graphql`
  fragment ValidationIssues_validation on Shaam6111Validation {
    isValid
    issues {
      severity
      message
      path
    }
  }
`;

type Props = {
  validation: ValidationIssues_validation$key;
};

/**
 * The checks SHAAM runs on the file (blocking errors) and data-quality diagnostics (warnings),
 * such as ledger balances that never reach the report because their entity has no IRS code.
 */
export function Shaam6111ValidationIssues({ validation }: Props): ReactElement {
  const { isValid, issues } = useFragment(validationIssuesFragment, validation);
  const errors = issues.filter(issue => issue.severity === Shaam6111ValidationSeverity.Error);
  const warnings = issues.filter(issue => issue.severity === Shaam6111ValidationSeverity.Warning);
  const notes = issues.filter(issue => issue.severity === Shaam6111ValidationSeverity.Info);

  if (issues.length === 0) {
    return (
      <Alert className="mb-4 border-green-300 bg-green-50 text-green-800" dir={direction}>
        <CheckCircle2 className="h-4 w-4 text-green-700!" />
        <AlertTitle>{t('The report passes the SHAAM 6111 checks')}</AlertTitle>
        <AlertDescription>{t('The file is ready to download.')}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="mb-4 space-y-3" dir={direction}>
      {errors.length > 0 && (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>
            {errors.length === 1
              ? t('1 blocking issue: SHAAM would reject this file')
              : t('{count} blocking issues: SHAAM would reject this file', {
                  count: errors.length,
                })}
          </AlertTitle>
          <AlertDescription>
            <ul className="mt-2 list-disc space-y-1 ps-4">
              {errors.map((issue, index) => (
                <li key={`error-${index}`}>
                  {serverText(issue.message)}
                  {issue.path && issue.path !== 'custom' && (
                    <span className="ms-1 text-xs opacity-70">({issue.path})</span>
                  )}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert className="border-amber-300 bg-amber-50 text-amber-900">
          <AlertTriangle className="h-4 w-4 text-amber-700!" />
          <AlertTitle>
            {warnings.length === 1
              ? t('1 item to review before filing')
              : t('{count} items to review before filing', { count: warnings.length })}
          </AlertTitle>
          <AlertDescription>
            <ul className="mt-2 list-disc space-y-1 ps-4">
              {warnings.map((issue, index) => (
                <li key={`warning-${index}`}>{serverText(issue.message)}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {notes.length > 0 && (
        <Alert className="border-sky-300 bg-sky-50 text-sky-900">
          <Info className="h-4 w-4 text-sky-700!" />
          <AlertTitle>
            {notes.length === 1 ? t('1 note') : t('{count} notes', { count: notes.length })}
          </AlertTitle>
          <AlertDescription>
            <ul className="mt-2 list-disc space-y-1 ps-4">
              {notes.map((issue, index) => (
                <li key={`note-${index}`}>{serverText(issue.message)}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {isValid && (
        <p className="text-sm text-muted-foreground">
          {t('No blocking issues: the file can be downloaded.')}
        </p>
      )}
    </div>
  );
}
