import { graphql, useFragment } from 'react-relay';
import type {
  UseReport1322_report$data,
  UseReport1322_report$key,
} from '../../../../relay/__generated__/UseReport1322_report.graphql.js';
import type {
  Report1322Version,
  UseReport1322Query,
} from '../../../../relay/__generated__/UseReport1322Query.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';

const reportQuery = graphql`
  query UseReport1322Query($year: Int!, $version: Report1322Version!) {
    report1322(year: $year, version: $version) {
      year
      ...UseReport1322_report
    }
  }
`;

/** What the screen shows of a year's forms. A change of the draft reads the same fields back */
const reportFragment = graphql`
  fragment UseReport1322_report on Report1322 {
    year
    status
    finalizedAt
    finalizeReason
    differsFromFinal
    isYearLocked
    withholdingRule
    foreignAssetRule
    salesTotal
    annualTurnover
    nonTradedSaleCount
    nonTradedTurnover
    lossesCarriedForward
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
    forms {
      id
      ...Form1322Sheet_form
      ...Form1325Sheets_form
    }
    ...Form1322Sheet_report
    ...Form1325Sheets_report
  }
`;

export type Report1322 = UseReport1322_report$data;
export type { Report1322Version };

export type Report1322Read = {
  /**
   * The forms of the year: undefined until the server answered for this year, null when there is
   * no such copy (a year that was not finalized)
   */
  report: Report1322 | null | undefined;
  fetching: boolean;
  error: Error | undefined;
  refetch: () => Promise<void>;
};

/** Forms 1322 and 1325 of a year: the draft, computed now, or the copy stored at finalizing */
export function useReport1322(
  year: number,
  version: Report1322Version,
  pause = false,
): Report1322Read {
  const [{ data, fetching, error }, refetch] = useSectionQuery<UseReport1322Query>(
    reportQuery,
    { year, version },
    { pause, quiet: true },
  );
  const answer = pause ? undefined : data?.report1322;
  const report = useFragment<UseReport1322_report$key>(reportFragment, answer ?? null);
  return {
    // another year's forms are never shown as this one's
    report: answer && answer.year !== year ? undefined : answer && report,
    fetching,
    error,
    refetch,
  };
}
