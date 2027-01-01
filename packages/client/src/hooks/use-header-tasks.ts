import { useContext, useMemo } from 'react';
import { graphql } from 'react-relay';
import { receiptsToIssueFilter } from '../components/documents/receipts-to-issue/receipts-to-issue.js';
import { formatTimelessDateString } from '../helpers/dates.js';
import { firstDayOf, monthToBill } from '../helpers/months.js';
import { UserContext } from '../providers/user-context.js';
import type { ContractReminders_contracts$key } from '../relay/__generated__/ContractReminders_contracts.graphql.js';
import type { UseHeaderTasksQuery } from '../relay/__generated__/UseHeaderTasksQuery.graphql.js';
import { useSectionQuery } from '../relay/section-query.js';
import { useAfterPageLoad } from './use-after-page-load.js';
import { useOnContractsChanged } from './use-on-contracts-changed.js';
import { useOnDocumentIssued } from './use-on-document-issued.js';

const query = graphql`
  query UseHeaderTasksQuery(
    $receiptFilters: ChargeFilter
    $issueMonth: TimelessDate!
    $contractFilters: ContractsFilters
  ) {
    charges(filters: $receiptFilters, first: 0) {
      totalCount
    }
    contractsBilling(issueMonth: $issueMonth) {
      id
      outstandingCount
      dueCount
    }
    contractsByFilters(filters: $contractFilters) {
      id
      ...ContractReminders_contracts
    }
  }
`;

export type HeaderTasks = {
  /** Payments that wait for a receipt. */
  receipts: number;
  clientDocuments: {
    /** Contracts not billed yet for the last full month. */
    outstanding: number;
    /** Contracts billed for a month at all: with none, there is nothing to remind of. */
    due: number;
  };
  /** The active contracts, some of which may need attention. */
  contracts: ContractReminders_contracts$key;
};

/**
 * What waits for someone, for the header: receipts to issue for payments, the documents that bill
 * clients for the last full month, and the contracts. Read after the page has loaded, and again
 * whenever a document was issued or a contract changed; undefined until then. The header is on
 * every page, so whatever in it shows one of these calls this, and all of them together send one
 * request.
 */
export function useHeaderTasks(): HeaderTasks | undefined {
  const { userContext } = useContext(UserContext);
  const ledgerLock = userContext?.context.ledgerLock;
  // The business whose contracts the Contracts page lists
  const adminId = userContext?.context.adminBusinessId;
  const receiptFilters = useMemo(
    () => receiptsToIssueFilter(ledgerLock, formatTimelessDateString(new Date())),
    [ledgerLock],
  );
  const pageLoaded = useAfterPageLoad();
  const [{ data }, refetch] = useSectionQuery<UseHeaderTasksQuery>(
    query,
    {
      receiptFilters,
      issueMonth: firstDayOf(monthToBill()),
      contractFilters: { ownerIds: adminId ? [adminId] : [], isActive: true },
    },
    { pause: !pageLoaded || !adminId, quiet: true },
  );
  useOnDocumentIssued(() => void refetch());
  useOnContractsChanged(() => void refetch());
  return (
    data && {
      receipts: data.charges.totalCount,
      clientDocuments: {
        outstanding: data.contractsBilling.outstandingCount,
        due: data.contractsBilling.dueCount,
      },
      contracts: data.contractsByFilters,
    }
  );
}
