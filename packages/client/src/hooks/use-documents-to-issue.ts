import { useContext, useMemo } from 'react';
import { graphql } from 'react-relay';
import { receiptsToIssueFilter } from '../components/documents/receipts-to-issue/receipts-to-issue.js';
import { formatTimelessDateString } from '../helpers/dates.js';
import { firstDayOf, monthToBill } from '../helpers/months.js';
import { UserContext } from '../providers/user-context.js';
import type { UseDocumentsToIssueQuery } from '../relay/__generated__/UseDocumentsToIssueQuery.graphql.js';
import { useSectionQuery } from '../relay/section-query.js';
import { useAfterPageLoad } from './use-after-page-load.js';
import { useOnDocumentIssued } from './use-on-document-issued.js';

const query = graphql`
  query UseDocumentsToIssueQuery($receiptFilters: ChargeFilter, $issueMonth: TimelessDate!) {
    charges(filters: $receiptFilters, first: 0) {
      totalCount
    }
    contractsBilling(issueMonth: $issueMonth) {
      id
      outstandingCount
      dueCount
    }
  }
`;

export type DocumentsToIssue = {
  /** Payments that wait for a receipt. */
  receipts: number;
  clientDocuments: {
    /** Contracts not billed yet for the last full month. */
    outstanding: number;
    /** Contracts billed for a month at all: with none, there is nothing to remind of. */
    due: number;
  };
};

/**
 * What is still to be issued, for the header: receipts for payments, and the documents that bill
 * clients for the last full month. Read after the page has loaded and again whenever a document was
 * issued; undefined until then. The header is on every page, so whatever in it shows one of these
 * counts calls this, and all of them together send one request.
 */
export function useDocumentsToIssue(): DocumentsToIssue | undefined {
  const { userContext } = useContext(UserContext);
  const ledgerLock = userContext?.context.ledgerLock;
  const receiptFilters = useMemo(
    () => receiptsToIssueFilter(ledgerLock, formatTimelessDateString(new Date())),
    [ledgerLock],
  );
  const [{ data }, refetch] = useSectionQuery<UseDocumentsToIssueQuery>(
    query,
    { receiptFilters, issueMonth: firstDayOf(monthToBill()) },
    { pause: !useAfterPageLoad(), quiet: true },
  );
  useOnDocumentIssued(() => void refetch());
  return (
    data && {
      receipts: data.charges.totalCount,
      clientDocuments: {
        outstanding: data.contractsBilling.outstandingCount,
        due: data.contractsBilling.dueCount,
      },
    }
  );
}
