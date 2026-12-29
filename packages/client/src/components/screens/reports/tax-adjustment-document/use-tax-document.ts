import { graphql } from 'react-relay';
import type {
  TaxAdjustmentDocumentVersion,
  UseTaxDocumentQuery,
} from '../../../../relay/__generated__/UseTaxDocumentQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { countFailedChecks } from '../financial-statements/document-format.js';

const taxDocumentQuery = graphql`
  query UseTaxDocumentQuery($year: Int!, $version: TaxAdjustmentDocumentVersion!) {
    taxAdjustmentDocument(year: $year, version: $version) {
      id
      year
      status
      finalizedAt
      finalizeReason
      differsFromFinal
      periodEnd
      checks {
        key
        status
        message
        details
      }
      ...DocumentSheets_document
    }
  }
`;

export type DocumentVersion = TaxAdjustmentDocumentVersion;

type TaxDocument = NonNullable<UseTaxDocumentQuery['response']['taxAdjustmentDocument']>;

export type TaxDocumentRead = {
  /**
   * The document of the year: undefined until the server answered for this year, null when it
   * has none (no settings, or for the final copy, a year that was not finalized)
   */
  document: TaxDocument | null | undefined;
  /** How many of its checks fail */
  failedChecks: number;
  fetching: boolean;
  error: Error | undefined;
  /** Reads the document again, after its settings were saved or it was finalized */
  refetch: () => Promise<void>;
};

/**
 * The tax adjustment document of a year: the draft, computed now, or the copy stored when the
 * year was finalized. Another year's document is never shown as this one's.
 */
export function useTaxDocument(
  year: number,
  version: DocumentVersion,
  pause: boolean,
): TaxDocumentRead {
  const [{ data, fetching, error }, refetch] = useSectionQuery<UseTaxDocumentQuery>(
    taxDocumentQuery,
    { year, version },
    { pause, quiet: true },
  );
  const answer = pause ? undefined : data?.taxAdjustmentDocument;
  const document = answer && answer.year !== year ? undefined : answer;
  return {
    document,
    failedChecks: countFailedChecks(document?.checks),
    fetching,
    error,
    refetch,
  };
}
