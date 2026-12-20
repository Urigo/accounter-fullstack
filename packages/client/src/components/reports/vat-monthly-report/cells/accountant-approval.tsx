import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { AccountantStatus } from '../../../../gql/graphql.js';
import type { AccountantApproval_record$key } from '../../../../relay/__generated__/AccountantApproval_record.graphql.js';
import { UpdateAccountantStatus } from '../../../common/index.js';

/**
 * The status is read off the charge, not the record: the store keeps one charge, so a change made
 * on any row of it (or by a batch action) shows here with no request.
 */
const accountantApprovalFragment = graphql`
  fragment AccountantApproval_record on VatReportRecord {
    charge {
      id
      accountantApproval
    }
  }
`;

interface Props {
  data: AccountantApproval_record$key;
}

export function AccountantApproval({ data }: Props): ReactElement {
  const { charge } = useFragment(accountantApprovalFragment, data);

  // No <td> of its own: this is a TanStack cell renderer, and both vat tables already wrap
  // `flexRender` output in a `TableCell`, so the wrapper was nesting a td inside a td.
  return (
    <UpdateAccountantStatus
      value={charge.accountantApproval as AccountantStatus}
      chargeId={charge.id}
    />
  );
}
