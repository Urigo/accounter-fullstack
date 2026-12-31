import { useMemo, type ReactElement } from 'react';
import { ChargeTableTransactionsFieldsFragmentDoc } from '../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../gql/index.js';
import type { ChargeType } from '../../helpers/charges.js';
import { TransactionsTable } from '../transactions-table/index.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargeTableTransactionsFields on Charge {
    id
    transactions {
      id
      discussionSummary {
        total
        open
      }
      ...TransactionForTransactionsTableFields
    }
  }
`;

type Props = {
  transactionsProps: FragmentType<typeof ChargeTableTransactionsFieldsFragmentDoc>;
  chargeType?: ChargeType;
  onChange: () => void;
  /** Opens the Discussions section on one transaction: what the counter on its row does. */
  onOpenDiscussions: (transactionId: string) => void;
};

export const ChargeTransactionsTable = ({
  transactionsProps,
  chargeType,
  onChange,
  onOpenDiscussions,
}: Props): ReactElement => {
  const { transactions } = getFragmentData(
    ChargeTableTransactionsFieldsFragmentDoc,
    transactionsProps,
  );
  // The counts come with the charge's details, next to the rows: not in the rows' own fragment,
  // which the other screens, and the CSV export, read too.
  const discussions = useMemo(
    () => ({
      summaries: new Map(
        transactions.flatMap(({ id, discussionSummary }) =>
          discussionSummary ? [[id, discussionSummary] as const] : [],
        ),
      ),
      onOpen: onOpenDiscussions,
    }),
    [transactions, onOpenDiscussions],
  );
  return (
    <TransactionsTable
      transactionsProps={transactions}
      discussions={discussions}
      onChange={onChange}
      chargeType={chargeType}
      enableEdit
    />
  );
};
