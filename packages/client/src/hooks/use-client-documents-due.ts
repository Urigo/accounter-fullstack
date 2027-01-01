import { graphql } from 'react-relay';
import { firstDayOf, monthToBill } from '../helpers/months.js';
import type { UseClientDocumentsDueQuery } from '../relay/__generated__/UseClientDocumentsDueQuery.graphql.js';
import { useSectionQuery } from '../relay/section-query.js';
import { useAfterPageLoad } from './use-after-page-load.js';
import { useOnDocumentIssued } from './use-on-document-issued.js';

const query = graphql`
  query UseClientDocumentsDueQuery($issueMonth: TimelessDate!) {
    contractsBilling(issueMonth: $issueMonth) {
      id
      outstandingCount
      dueCount
    }
  }
`;

export type ClientDocumentsDue = {
  /** Contracts not billed yet for the last full month. */
  outstanding: number;
  /** Contracts billed for a month at all: with none, there is nothing to remind of. */
  due: number;
};

/**
 * How many clients are still to be billed for the last full month, read after the page has loaded
 * and again whenever documents were issued. Undefined until then, and for who may not bill.
 */
export function useClientDocumentsDue(): ClientDocumentsDue | undefined {
  const [{ data }, refetch] = useSectionQuery<UseClientDocumentsDueQuery>(
    query,
    { issueMonth: firstDayOf(monthToBill()) },
    { pause: !useAfterPageLoad(), quiet: true },
  );
  useOnDocumentIssued(() => void refetch());
  const billing = data?.contractsBilling;
  return billing && { outstanding: billing.outstandingCount, due: billing.dueCount };
}
