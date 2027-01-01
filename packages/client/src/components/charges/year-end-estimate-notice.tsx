import type { ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { graphql } from 'react-relay';
import { t } from '../../i18n/index.js';
import { serverText } from '../../i18n/server-text.js';
import type { YearEndEstimateNoticeInputsQuery } from '../../relay/__generated__/YearEndEstimateNoticeInputsQuery.graphql.js';
import type { YearEndEstimateNoticeQuery } from '../../relay/__generated__/YearEndEstimateNoticeQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';

const estimateQuery = graphql`
  query YearEndEstimateNoticeQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      ... on FinancialCharge {
        yearEndSlot {
          id
          period
          estimate
        }
      }
    }
  }
`;

// A query of its own: only an owner or an accountant may read the inputs, and the notice itself has
// to show to everyone who sees the charge
const inputsQuery = graphql`
  query YearEndEstimateNoticeInputsQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      ... on FinancialCharge {
        yearEndSlot {
          id
          inputs {
            id
            subject
            state
            issue
          }
        }
      }
    }
  }
`;

/**
 * Says that a year-end charge is an estimate, not the year's final entry, while its period has not
 * ended, and which values stand in for those of the period's end. Nothing for any other charge.
 */
export function YearEndEstimateNotice({ chargeId }: { chargeId: string }): ReactElement | null {
  const [{ data }] = useSectionQuery<YearEndEstimateNoticeQuery>(estimateQuery, { chargeId });
  const slot = data?.charge?.yearEndSlot;
  if (!slot?.estimate) {
    return null;
  }
  return (
    <Alert className="border-amber-300 bg-amber-50 text-amber-900">
      <TriangleAlert className="size-4" />
      <AlertTitle>{t('An estimate, not the final entry')}</AlertTitle>
      <AlertDescription>
        <p>
          {t(
            'The period of this charge ends on {date}. Until then it is computed from the latest known values. Regenerate it after that date to book the real figures.',
            { date: slot.period },
          )}
        </p>
        <EstimatedInputs chargeId={chargeId} />
      </AlertDescription>
    </Alert>
  );
}

function EstimatedInputs({ chargeId }: { chargeId: string }): ReactElement | null {
  const [{ data }] = useSectionQuery<YearEndEstimateNoticeInputsQuery>(
    inputsQuery,
    { chargeId },
    { quiet: true },
  );
  const estimated =
    data?.charge?.yearEndSlot?.inputs.filter(input => input.state === 'ESTIMATED') ?? [];
  if (estimated.length === 0) {
    return null;
  }
  return (
    <ul className="list-disc ps-5">
      {estimated.map(({ id, subject, issue }) => (
        <li key={id}>
          {subject && (
            <>
              <bdi className="font-medium">{subject}</bdi>:{' '}
            </>
          )}
          {issue && serverText(issue)}
        </li>
      ))}
    </ul>
  );
}
