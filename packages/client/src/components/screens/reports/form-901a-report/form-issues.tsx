import type { ReactElement } from 'react';
import { CircleAlert } from 'lucide-react';
import { Form901aIssuesFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { t } from '../../../../i18n/index.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { formatFormAmount, formatFormPercent, FormIssues } from '../tax-form-print-kit/index.js';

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
  return (
    <FormIssues
      issues={issues}
      hideCodes={[UNATTRIBUTED_REVENUE_CODE]}
      testId="form-901a-issues"
      leading={
        unattributedRevenue.raw !== 0 && (
          <Alert
            variant="destructive"
            className="border-2 border-red-500 bg-red-50 text-red-900"
            data-testid="unattributed-revenue"
          >
            <CircleAlert className="size-4" />
            <AlertTitle>
              {t('₪ {amount} ({percent}) of the revenue is on no row of the form', {
                amount: formatFormAmount(unattributedRevenue.raw),
                percent: formatFormPercent(unattributedSharePercent),
              })}
            </AlertTitle>
            <AlertDescription>
              {t(
                'This revenue has no customer or country, so the rows below add up to the total less this amount. The form has no line for it: attribute it to a customer before filing.',
              )}
            </AlertDescription>
          </Alert>
        )
      }
    />
  );
}
