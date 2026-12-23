import type { ReactElement } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import {
  Form1214ValidationPanelFragmentDoc,
  Report1214IssueSeverity,
  type Form1214ValidationPanelFragment,
} from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Badge } from '../../../ui/badge.js';
import { groupForm1214IssuesByPath } from './issues.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment Form1214ValidationPanel on Report1214Validation {
    isValid
    errors {
      ruleId
      severity
      message
      path
      specRef
    }
    warnings {
      ruleId
      severity
      message
      path
      specRef
    }
  }
`;

type Issue = Form1214ValidationPanelFragment['errors'][number];

const SEVERITY_LABELS: Record<Report1214IssueSeverity, string> = {
  [Report1214IssueSeverity.Error]: t('Error'),
  [Report1214IssueSeverity.Warning]: t('Warning'),
  [Report1214IssueSeverity.Info]: t('Info'),
};

type Props = {
  validation: FragmentType<typeof Form1214ValidationPanelFragmentDoc>;
};

/**
 * The form 1214 issues: errors block the file, warnings should be reviewed before filing. Issues
 * are grouped by the report input path they are about, linked to the page section to fix them in.
 */
export function Form1214ValidationPanel({ validation }: Props): ReactElement {
  const { isValid, errors, warnings } = getFragmentData(
    Form1214ValidationPanelFragmentDoc,
    validation,
  );

  // Info notes ride with the warnings but need no review: they get a list of their own
  const notes = warnings.filter(issue => issue.severity === Report1214IssueSeverity.Info);
  const toReview = warnings.filter(issue => issue.severity !== Report1214IssueSeverity.Info);

  if (errors.length === 0 && warnings.length === 0) {
    return (
      <Alert className="border-green-300 bg-green-50 text-green-800">
        <CheckCircle2 className="h-4 w-4 text-green-700!" />
        <AlertTitle>{t('The report passes the form 1214 checks')}</AlertTitle>
        <AlertDescription>{t('The file is ready to download.')}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-3">
      {errors.length > 0 && (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>
            {errors.length === 1
              ? t('1 blocking issue: fix it to download the file')
              : t('{count} blocking issues: fix them to download the file', {
                  count: errors.length,
                })}
          </AlertTitle>
          <AlertDescription>
            <IssueGroups issues={errors} />
          </AlertDescription>
        </Alert>
      )}
      {toReview.length > 0 && (
        <Alert className="border-amber-300 bg-amber-50 text-amber-900">
          <AlertTriangle className="h-4 w-4 text-amber-700!" />
          <AlertTitle>
            {toReview.length === 1
              ? t('1 item to review before filing')
              : t('{count} items to review before filing', { count: toReview.length })}
          </AlertTitle>
          <AlertDescription>
            <IssueGroups issues={toReview} />
          </AlertDescription>
        </Alert>
      )}
      {notes.length > 0 && (
        <Alert className="border-sky-300 bg-sky-50 text-sky-900">
          <Info className="h-4 w-4 text-sky-700!" />
          <AlertTitle>
            {notes.length === 1
              ? t('1 note about values filled in for you')
              : t('{count} notes about values filled in for you', { count: notes.length })}
          </AlertTitle>
          <AlertDescription>
            <IssueGroups issues={notes} />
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

function IssueGroups({ issues }: { issues: Issue[] }): ReactElement {
  return (
    <div className="mt-2 w-full space-y-3">
      {groupForm1214IssuesByPath(issues).map(group => (
        <div key={group.title}>
          <p className="font-mono text-xs font-semibold">
            {group.section ? (
              <a href={`#${group.section}`} className="underline underline-offset-2">
                {group.title}
              </a>
            ) : (
              group.title
            )}
          </p>
          <ul className="mt-1 space-y-1 ps-4">
            {group.issues.map((issue, index) => (
              <li key={`${issue.ruleId}-${index}`} className="flex flex-wrap items-baseline gap-2">
                <Badge
                  variant={
                    issue.severity === Report1214IssueSeverity.Error
                      ? 'destructive'
                      : issue.severity === Report1214IssueSeverity.Info
                        ? 'secondary'
                        : 'outline'
                  }
                >
                  {SEVERITY_LABELS[issue.severity]}
                </Badge>
                <code className="text-xs opacity-80">{issue.ruleId}</code>
                <span dir="auto">{serverText(issue.message)}</span>
                {issue.specRef && (
                  <span className="text-xs opacity-70">
                    {t('(spec: {ref})', { ref: issue.specRef })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
