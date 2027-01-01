import { graphql } from 'react-relay';
import { requestErrorMessage } from '../helpers/response-error.js';
import type {
  UseDocumentIssueChecksQuery,
  UseDocumentIssueChecksQuery$data,
} from '../relay/__generated__/UseDocumentIssueChecksQuery.graphql.js';
import { useSectionQuery } from '../relay/section-query.js';

const documentIssueChecksQuery = graphql`
  query UseDocumentIssueChecksQuery($documents: [DocumentIssueInput!]!, $sendEmail: Boolean!) {
    documentIssueChecks(documents: $documents, sendEmail: $sendEmail) {
      recipients
      problems
      warnings
      isUnconfirmed
    }
  }
`;

export type DocumentIssueCheck = UseDocumentIssueChecksQuery$data['documentIssueChecks'][number];

type UseDocumentIssueChecks = {
  /** One for each document, in their order; undefined until the answer is in. */
  checks: readonly DocumentIssueCheck[] | undefined;
  /** Why the checks could not be made. Nothing is to be issued then. */
  failure: string | undefined;
  recheck: () => Promise<void>;
};

/**
 * What the server has to say about documents that are about to be issued: who they are emailed to,
 * what stops them, and what may be wrong with them. It is asked each time, and never answered from
 * what was fetched before: someone else may have issued one of them a moment ago.
 */
export function useDocumentIssueChecks(
  documents: UseDocumentIssueChecksQuery['variables']['documents'],
  { sendEmail }: { sendEmail: boolean },
): UseDocumentIssueChecks {
  const [{ data, fetching, error }, recheck] = useSectionQuery<UseDocumentIssueChecksQuery>(
    documentIssueChecksQuery,
    { documents, sendEmail },
    { asAnswered: true, quiet: true },
  );
  const failure = !fetching && error ? requestErrorMessage(error) : undefined;
  return {
    // Not the last answer, while another is asked for or after that failed
    checks: fetching || error ? undefined : data?.documentIssueChecks,
    failure,
    recheck,
  };
}
