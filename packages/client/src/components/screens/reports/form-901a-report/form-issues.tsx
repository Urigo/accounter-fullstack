import type { ReactElement } from 'react';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { Form901aIssuesFragmentDoc, Report901aIssueSeverity } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { formatFormAmount, formatFormPercent, groupIssues, SEVERITY_LABELS } from './helpers.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment Form901aIssues on Report901a {
    id
    unattributedRevenue {
      raw
    }
    unattributedSharePercent
    issues {
      id
      code
      severity
      message
    }
  }
`;

/** The server's issue code for revenue with no customer or country */
export const UNATTRIBUTED_REVENUE_CODE = 'UNATTRIBUTED_REVENUE';

const GROUP_STYLES: Record<
  Report901aIssueSeverity,
  { className: string; icon: ReactElement; title: (count: number) => string }
> = {
  [Report901aIssueSeverity.Error]: {
    className: 'border-2 border-red-500 bg-red-50 text-red-900 [&>svg]:text-red-600',
    icon: <CircleAlert className="size-4" />,
    title: count =>
      `${count === 1 ? '1 error' : `${count} errors`}: the form cannot be filed until ${
        count === 1 ? 'it is' : 'they are'
      } resolved`,
  },
  [Report901aIssueSeverity.Warning]: {
    className: 'border-amber-300 bg-amber-50 text-amber-900 [&>svg]:text-amber-700',
    icon: <TriangleAlert className="size-4" />,
    title: count =>
      count === 1 ? '1 item to review before filing' : `${count} items to review before filing`,
  },
  [Report901aIssueSeverity.Info]: {
    className: 'border-blue-200 bg-blue-50 text-blue-900 [&>svg]:text-blue-700',
    icon: <Info className="size-4" />,
    title: () => 'For information',
  },
};

type Props = {
  data: FragmentType<typeof Form901aIssuesFragmentDoc>;
};

/**
 * What the report found, grouped by severity with the errors first, and the revenue that sits on no
 * row of the form (an error of its own: the rows then add up to less than the total). On screen
 * only.
 */
export function Form901aIssues({ data }: Props): ReactElement | null {
  const { issues, unattributedRevenue, unattributedSharePercent } = getFragmentData(
    Form901aIssuesFragmentDoc,
    data,
  );
  // The unattributed revenue has its own callout above, with the amount and share: the server's
  // UNATTRIBUTED_REVENUE issue would show it twice. (`countErrors` still counts it for the print
  // confirm.)
  const groups = groupIssues(issues.filter(issue => issue.code !== UNATTRIBUTED_REVENUE_CODE));
  if (groups.length === 0 && unattributedRevenue.raw === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3 print:hidden" data-testid="form-901a-issues">
      {unattributedRevenue.raw !== 0 && (
        <Alert
          variant="destructive"
          className="border-2 border-red-500 bg-red-50 text-red-900"
          data-testid="unattributed-revenue"
        >
          <CircleAlert className="size-4" />
          <AlertTitle>
            ₪ {formatFormAmount(unattributedRevenue.raw)} (
            {formatFormPercent(unattributedSharePercent)}) of the revenue is on no row of the form
          </AlertTitle>
          <AlertDescription>
            This revenue has no customer or country, so the rows below add up to the total less this
            amount. The form has no line for it: attribute it to a customer before filing.
          </AlertDescription>
        </Alert>
      )}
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
                {group.map(issue => (
                  <li key={issue.id}>{issue.message}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        );
      })}
    </div>
  );
}
