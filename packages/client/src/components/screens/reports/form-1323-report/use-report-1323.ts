import { graphql, useFragment } from 'react-relay';
import type {
  UseReport1323_report$data,
  UseReport1323_report$key,
} from '../../../../relay/__generated__/UseReport1323_report.graphql.js';
import type { UseReport1323Query } from '../../../../relay/__generated__/UseReport1323Query.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import type { FormVersion } from '../typed-form/use-form-year.js';

const reportQuery = graphql`
  query UseReport1323Query($year: Int!, $version: Report1323Version!) {
    report1323(year: $year, version: $version) {
      year
      ...UseReport1323_report
    }
  }
`;

/** What the screen shows of a year's form. A change of the draft reads the same fields back */
const reportFragment = graphql`
  fragment UseReport1323_report on Report1323 {
    year
    status
    finalizedAt
    finalizeReason
    differsFromFinal
    isYearLocked
    hasContent
    checks {
      key
      status
      message
      details
    }
    changedCells {
      cellId
      value
    }
    unusedCells
    ...Form1323Sheets_report
    ...ForeignTaxCredit_report
  }
`;

export type Report1323 = UseReport1323_report$data;

export type Report1323Read = {
  /**
   * The form of the year: undefined until the server answered for this year, null when there is no
   * such copy (a year that was not finalized)
   */
  report: Report1323 | null | undefined;
  fetching: boolean;
  error: Error | undefined;
  refetch: () => Promise<void>;
};

/** Form 1323 of a year: the draft, computed now, or the copy stored at finalizing */
export function useReport1323(year: number, version: FormVersion, pause = false): Report1323Read {
  const [{ data, fetching, error }, refetch] = useSectionQuery<UseReport1323Query>(
    reportQuery,
    { year, version },
    { pause, quiet: true },
  );
  const answer = pause ? undefined : data?.report1323;
  const report = useFragment<UseReport1323_report$key>(reportFragment, answer ?? null);
  return {
    // another year's form is never shown as this one's
    report: answer && answer.year !== year ? undefined : answer && report,
    fetching,
    error,
    refetch,
  };
}
