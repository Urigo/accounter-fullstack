import type { ReactElement } from 'react';
import { CalendarClock } from 'lucide-react';
import { useQuery } from 'urql';
import { ChargeBankValueDateRestatementsDocument } from '../../../gql/graphql.js';
import { useDismissBankValueDateRestatement } from '../../../hooks/use-dismiss-bank-value-date-restatement.js';
import { t, tc } from '../../../i18n/index.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query ChargeBankValueDateRestatements($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      metadata {
        bankValueDateRestatements {
          id
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
          detectedAt
        }
      }
    }
  }
`;

type Restatement = {
  oldValueDate?: string | null;
  newValueDate?: string | null;
  ledgerBuilt: boolean;
  inLockedPeriod: boolean;
};

/** What a restatement means, in a sentence. */
export function describeRestatement(r: Restatement): string {
  const from = r.oldValueDate ?? t('none');
  const to = r.newValueDate ?? t('none');
  if (r.ledgerBuilt && r.inLockedPeriod)
    return t(
      'The bank moved a value date from {from} to {to}. The ledger was built with the old date, and the period is locked.',
      { from, to },
    );
  if (r.ledgerBuilt)
    return t(
      'The bank moved a value date from {from} to {to}. The ledger was built with the old date: regenerate it.',
      { from, to },
    );
  return t(
    'The bank moved a value date from {from} to {to}, in the locked period. The ledger was not changed.',
    { from, to },
  );
}

/**
 * The value dates the bank restated on this charge's rows after its ledger was built, or in the
 * locked period. Shown until the ledger is regenerated or the note is dismissed.
 */
export function BankValueDateRestatementsNotice({
  chargeId,
}: {
  chargeId: string;
}): ReactElement | null {
  const [{ data }, refetch] = useQuery({
    query: ChargeBankValueDateRestatementsDocument,
    variables: { chargeId },
  });
  const { dismiss, fetching } = useDismissBankValueDateRestatement();
  const restatements = data?.charge?.metadata?.bankValueDateRestatements ?? [];
  if (restatements.length === 0) return null;

  return (
    <Alert className="border-amber-300 bg-amber-50 text-amber-900">
      <CalendarClock className="size-4" />
      <AlertTitle>{t('Bank restated a value date')}</AlertTitle>
      <AlertDescription>
        <ul className="flex flex-col gap-1">
          {restatements.map(r => (
            <li key={r.id} className="flex items-center gap-2">
              <span>{describeRestatement(r)}</span>
              <Button
                variant="ghost"
                size="sm"
                disabled={fetching}
                onClick={async () => {
                  if (await dismiss({ id: r.id })) refetch({ requestPolicy: 'network-only' });
                }}
              >
                {tc('close', 'Dismiss')}
              </Button>
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
