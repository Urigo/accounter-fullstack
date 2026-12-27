import { graphql } from 'react-relay';
import type { UseStatementsDocumentQuery } from '../../../../relay/__generated__/UseStatementsDocumentQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { countFailedChecks } from './document-format.js';

const statementsDocumentQuery = graphql`
  query UseStatementsDocumentQuery($year: Int!) {
    financialStatements(year: $year) {
      id
      year
      checks {
        status
      }
      ...StatementsDocument_statements
      ...StatementsChecks_statements
    }
  }
`;

type Statements = NonNullable<UseStatementsDocumentQuery['response']['financialStatements']>;

export type StatementsDocumentRead = {
  /**
   * The document of the year: undefined until the server answered for this year, null when it
   * built none
   */
  statements: Statements | null | undefined;
  /** How many of its checks fail */
  failedChecks: number;
  fetching: boolean;
  error: Error | undefined;
  /** Reads the document again, after the settings it is built from were saved */
  refetch: () => Promise<void>;
};

/**
 * The computed financial statements of a year, for the Document and Checks tabs: one request for
 * both, sent only while the year has settings (`pause` otherwise: the server would answer null).
 * Another year's document is never shown as this one's.
 */
export function useStatementsDocument(year: number, pause: boolean): StatementsDocumentRead {
  const [{ data, fetching, error }, refetch] = useSectionQuery<UseStatementsDocumentQuery>(
    statementsDocumentQuery,
    { year },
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
