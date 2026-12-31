import { useCallback, useRef, useState, type ReactElement } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { fetchQuery, graphql } from 'react-relay';
import type { GraphQLTaggedNode, OperationType } from 'relay-runtime';
import { toast } from 'sonner';
import type { TimelessDateString } from '../../../helpers/dates.js';
import { base64ToBytes, downloadFile } from '../../../helpers/files.js';
import { t } from '../../../i18n/index.js';
import type { ReportXlsxButtonDynamicReportQuery } from '../../../relay/__generated__/ReportXlsxButtonDynamicReportQuery.graphql.js';
import type { ReportXlsxButtonProfitAndLossQuery } from '../../../relay/__generated__/ReportXlsxButtonProfitAndLossQuery.graphql.js';
import type { ReportXlsxButtonSalaryCostQuery } from '../../../relay/__generated__/ReportXlsxButtonSalaryCostQuery.graphql.js';
import type { ReportXlsxButtonTaxReportQuery } from '../../../relay/__generated__/ReportXlsxButtonTaxReportQuery.graphql.js';
import type { ReportXlsxButtonTravellerReportQuery } from '../../../relay/__generated__/ReportXlsxButtonTravellerReportQuery.graphql.js';
import type { ReportXlsxButtonTravelReportQuery } from '../../../relay/__generated__/ReportXlsxButtonTravelReportQuery.graphql.js';
import type { ReportXlsxButtonYearlyLedgerQuery } from '../../../relay/__generated__/ReportXlsxButtonYearlyLedgerQuery.graphql.js';
import { getRelayEnvironment } from '../../../relay/environment.js';
import { FAILURE_REPORTED_BY_CALLER } from '../../../relay/network.js';
import { Tooltip } from '../../common/index.js';
import { Button } from '../../ui/button.js';
import { Spinner } from '../../ui/spinner.js';

/*
 * The Excel downloads of the reports. The server builds each file from the books on every click;
 * the buttons differ only in the query they send.
 */

const yearlyLedgerQuery = graphql`
  query ReportXlsxButtonYearlyLedgerQuery($year: Int!) {
    file: yearlyLedgerReportXlsx(year: $year) {
      fileName
      mimeType
      encodedContent
    }
  }
`;

const profitAndLossQuery = graphql`
  query ReportXlsxButtonProfitAndLossQuery($reportYear: Int!, $referenceYears: [Int!]!) {
    file: profitAndLossReportXlsx(reportYear: $reportYear, referenceYears: $referenceYears) {
      fileName
      mimeType
      encodedContent
    }
  }
`;

const taxReportQuery = graphql`
  query ReportXlsxButtonTaxReportQuery($reportYear: Int!, $referenceYears: [Int!]!) {
    file: taxReportXlsx(reportYear: $reportYear, referenceYears: $referenceYears) {
      fileName
      mimeType
      encodedContent
    }
  }
`;

const salaryCostQuery = graphql`
  query ReportXlsxButtonSalaryCostQuery($year: Int!) {
    file: salaryCostReportXlsx(year: $year) {
      fileName
      mimeType
      encodedContent
    }
  }
`;

const dynamicReportQuery = graphql`
  query ReportXlsxButtonDynamicReportQuery(
    $name: String!
    $fromDate: TimelessDate!
    $toDate: TimelessDate!
    $ownerId: UUID
  ) {
    file: dynamicReportXlsx(name: $name, fromDate: $fromDate, toDate: $toDate, ownerId: $ownerId) {
      fileName
      mimeType
      encodedContent
    }
  }
`;

const travelReportQuery = graphql`
  query ReportXlsxButtonTravelReportQuery(
    $fromDate: TimelessDate!
    $toDate: TimelessDate!
    $wholeTrips: Boolean
  ) {
    file: netSuiteTravelReportXlsx(fromDate: $fromDate, toDate: $toDate, wholeTrips: $wholeTrips) {
      fileName
      mimeType
      encodedContent
    }
  }
`;

const travellerReportQuery = graphql`
  query ReportXlsxButtonTravellerReportQuery($businessTripId: UUID!, $attendeeId: UUID!) {
    file: businessTripTravellerReportXlsx(
      businessTripId: $businessTripId
      attendeeId: $attendeeId
    ) {
      fileName
      mimeType
      encodedContent
    }
  }
`;

type XlsxQuery = OperationType & {
  response: {
    readonly file: {
      readonly fileName: string;
      readonly mimeType: string;
      readonly encodedContent: string;
    };
  };
};

/** The server's own message, when it answered with one: Relay keeps the answer's errors here */
function serverMessageOf(error: unknown): string | undefined {
  return (error as { source?: { errors?: { message: string }[] } }).source?.errors?.[0]?.message;
}

type XlsxButtonProps<Query extends XlsxQuery> = {
  query: GraphQLTaggedNode;
  variables: Query['variables'];
  /** What the file holds, shown on hover */
  description: string;
  label?: string;
  disabled?: boolean;
};

function XlsxButton<Query extends XlsxQuery>({
  query,
  variables,
  description,
  label = t('Download Excel'),
  disabled = false,
}: XlsxButtonProps<Query>): ReactElement {
  const [fetching, setFetching] = useState(false);
  // guards a double click that lands before the disabled state re-renders
  const inFlight = useRef(false);

  const download = useCallback(async (): Promise<void> => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setFetching(true);
    try {
      // Built anew on every click. A failure with no file is reported here, by the button.
      // The environment of the moment, not of a <RelayProvider>: these screens read with urql.
      const data = await fetchQuery<Query>(getRelayEnvironment(), query, variables, {
        fetchPolicy: 'network-only',
        networkCacheConfig: FAILURE_REPORTED_BY_CALLER,
      }).toPromise();
      if (!data) {
        throw new Error('No data');
      }
      const { encodedContent, fileName, mimeType } = data.file;
      downloadFile(new File([base64ToBytes(encodedContent)], fileName, { type: mimeType }));
    } catch (error) {
      toast.error(t('Error'), {
        // what the server says is wrong with the books, or else that it failed
        description:
          serverMessageOf(error) ?? t('The Excel file could not be created. Please try again.'),
        duration: 5000,
        closeButton: true,
      });
    } finally {
      inFlight.current = false;
      setFetching(false);
    }
  }, [query, variables]);

  return (
    <Tooltip content={description} asChild>
      {/* The span, not the button, is the tooltip trigger: a disabled button fires no pointer
          events, and the tooltip is what says why it is disabled. */}
      <span className="inline-flex">
        <Button
          variant="outline"
          disabled={disabled || fetching}
          aria-busy={fetching}
          onClick={() => void download()}
        >
          {fetching ? <Spinner /> : <FileSpreadsheet className="size-4" />}
          {label}
        </Button>
      </span>
    </Tooltip>
  );
}

export function YearlyLedgerXlsxButton({ year }: { year: number }): ReactElement {
  return (
    <XlsxButton<ReportXlsxButtonYearlyLedgerQuery>
      query={yearlyLedgerQuery}
      variables={{ year }}
      description={t(
        'Every movement with its account IDs and all counter accounts, the account balances, and the entries of the financial charges',
      )}
    />
  );
}

type YearsProps = { year: number; referenceYears: number[] };

export function ProfitAndLossXlsxButton({ year, referenceYears }: YearsProps): ReactElement {
  return (
    <XlsxButton<ReportXlsxButtonProfitAndLossQuery>
      query={profitAndLossQuery}
      variables={{ reportYear: year, referenceYears }}
      description={t('The report, and the accounts behind each line')}
    />
  );
}

export function TaxReportXlsxButton({ year, referenceYears }: YearsProps): ReactElement {
  return (
    <XlsxButton<ReportXlsxButtonTaxReportQuery>
      query={taxReportQuery}
      variables={{ reportYear: year, referenceYears }}
      description={t('The report, and the accounts behind each line')}
    />
  );
}

export function SalaryCostXlsxButton({ year }: { year: number }): ReactElement {
  return (
    <XlsxButton<ReportXlsxButtonSalaryCostQuery>
      query={salaryCostQuery}
      variables={{ year }}
      label={t('Salary cost {year} (Excel)', { year })}
      description={t('What each employee cost in the whole year, by component and by month')}
    />
  );
}

export function TravelReportXlsxButton(variables: {
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
  wholeTrips: boolean;
}): ReactElement {
  return (
    <XlsxButton<ReportXlsxButtonTravelReportQuery>
      query={travelReportQuery}
      variables={variables}
      description={t(
        'Every cost by trip and by employee, and the trips with what is above the ceilings',
      )}
    />
  );
}

export function TravellerReportXlsxButton(variables: {
  businessTripId: string;
  attendeeId: string;
}): ReactElement {
  return (
    <XlsxButton<ReportXlsxButtonTravellerReportQuery>
      query={travellerReportQuery}
      variables={variables}
      description={t(
        'This report in Hebrew for the accountant, with its expenses and the ceilings of the year',
      )}
    />
  );
}

type DynamicReportXlsxButtonProps = {
  /** The saved report; null when none is loaded */
  name: string | null;
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
  ownerId: string;
  /** The tree on screen has changes that are not saved */
  isDirty: boolean;
};

export function DynamicReportXlsxButton({
  name,
  fromDate,
  toDate,
  ownerId,
  isDirty,
}: DynamicReportXlsxButtonProps): ReactElement {
  return (
    <XlsxButton<ReportXlsxButtonDynamicReportQuery>
      query={dynamicReportQuery}
      variables={{ name: name ?? '', fromDate, toDate, ownerId: ownerId || null }}
      disabled={name === null || isDirty}
      description={
        name === null || isDirty
          ? t('Save the report first: the Excel file is made from the saved report')
          : t(
              'Every line with its accounts, their IDs and codes, and the accounts with a balance that the report leaves out',
            )
      }
    />
  );
}
