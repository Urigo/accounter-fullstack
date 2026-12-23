import type { ReactElement, ReactNode } from 'react';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import {
  groupIssues,
  issueCode,
  SEVERITY_LABELS,
  type FormIssue,
  type FormIssueSeverity,
} from './issues.js';

const GROUP_STYLES: Record<
  FormIssueSeverity,
  { className: string; icon: ReactElement; title: (count: number) => string }
> = {
  ERROR: {
    className: 'border-2 border-red-500 bg-red-50 text-red-900 [&>svg]:text-red-600',
    icon: <CircleAlert className="size-4" />,
    title: count =>
      count === 1
        ? t('1 error: the form cannot be filed until it is resolved')
        : t('{count} errors: the form cannot be filed until they are resolved', { count }),
  },
  WARNING: {
    className: 'border-amber-300 bg-amber-50 text-amber-900 [&>svg]:text-amber-700',
    icon: <TriangleAlert className="size-4" />,
    title: count =>
      count === 1
        ? t('1 item to review before filing')
        : t('{count} items to review before filing', { count }),
  },
  INFO: {
    className: 'border-blue-200 bg-blue-50 text-blue-900 [&>svg]:text-blue-700',
    icon: <Info className="size-4" />,
    title: () => t('For information'),
  },
};

type Props = {
  /**
   * The report's issues. Each is `{ code | ruleId, severity, message, path? }`: 901א's issues carry
   * a `code` and 973's a `ruleId`, and both fit as they are.
   */
  issues: readonly FormIssue[];
  /** Issues with these codes are left out: the report shows them some other way */
  hideCodes?: readonly string[];
  /** Shown above the groups, e.g. a callout of its own. The panel is not empty while it is set */
  leading?: ReactNode;
  /** `data-testid` of the panel */
  testId?: string;
};

/**
 * What a report found, grouped by severity with the errors first. On screen only: the printed
 * form carries no commentary. Renders nothing when there is nothing to show.
 */
export function FormIssues({ issues, hideCodes, leading, testId }: Props): ReactElement | null {
  const shown = hideCodes
    ? issues.filter(issue => !hideCodes.includes(issueCode(issue) ?? ''))
    : issues;
  const groups = groupIssues(shown);
  if (groups.length === 0 && !leading) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3 print:hidden" data-testid={testId}>
      {leading}
      {groups.map(({ severity, issues: group }) => {
        const style = GROUP_STYLES[severity];
        return (
          <Alert
            key={severity}
            className={style.className}
            data-testid={`issues-${severity.toLowerCase()}`}
          >
            {style.icon}
            <AlertTitle>{style.title(group.length)}</AlertTitle>
            <AlertDescription>
              <span className="sr-only">{SEVERITY_LABELS[severity]}</span>
              <ul className="mt-2 list-disc space-y-1 ps-5">
                {group.map((issue, index) => (
                  <li key={issue.id ?? `${issueCode(issue) ?? 'issue'}-${index}`}>
                    {serverText(issue.message)}
                    {issue.path ? (
                      <code className="ms-2 text-xs opacity-70" dir="ltr">
                        {issue.path}
                      </code>
                    ) : null}
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        );
      })}
    </div>
  );
}
