import { graphql } from 'react-relay';
import type {
  FinancialStatementsVersion,
  UseStatementsDocumentQuery,
} from '../../../../relay/__generated__/UseStatementsDocumentQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { countFailedChecks } from './document-format.js';

const statementsDocumentQuery = graphql`
  query UseStatementsDocumentQuery($year: Int!, $version: FinancialStatementsVersion!) {
    financialStatements(year: $year, version: $version) {
      id
      year
      status
      finalizedAt
      finalizeReason
      differsFromFinal
      differsFromFinalByRounding
      periodEnd
      checks {
        key
        status
        message
      }
      ...StatementsDocument_statements
      ...StatementsChecks_statements
    }
  }
`;

export type StatementsVersion = FinancialStatementsVersion;

type Statements = NonNullable<UseStatementsDocumentQuery['response']['financialStatements']>;

export type StatementsDocumentRead = {
  /**
   * The document of the year: undefined until the server answered for this year, null when it
   * has none (no settings, or for the final copy, a year that was not finalized)
   */
  statements: Statements | null | undefined;
  /** How many of its checks fail */
  failedChecks: number;
  fetching: boolean;
  error: Error | undefined;
  /** Reads the document again, after the settings it is built from were saved or it was finalized */
  refetch: () => Promise<void>;
};

/**
 * The financial statements of a year: the draft, computed now, or the copy stored when the year
 * was finalized. The screen reads the draft for its checks and for whether a final copy exists,
 * and the final copy only while it is the one shown (`pause` otherwise). Another year's document
 * is never shown as this one's.
 */
export function useStatementsDocument(
  year: number,
  version: StatementsVersion,
  pause: boolean,
): StatementsDocumentRead {
  const [{ data, fetching, error }, refetch] = useSectionQuery<UseStatementsDocumentQuery>(
    statementsDocumentQuery,
    { year, version },
    { pause, quiet: true },
  );
  const answer = pause ? undefined : data?.financialStatements;
  const statements = answer && answer.year !== year ? undefined : answer;
  return {
    statements,
    failedChecks: countFailedChecks(statements?.checks),
    fetching,
    error,
    refetch,
  };
}
