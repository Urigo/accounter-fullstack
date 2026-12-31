import { useMemo, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import type {
  Pcn874MonthsQuery,
  Pcn874MonthsQuery$variables,
} from '../../../../relay/__generated__/Pcn874MonthsQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Pcn874ReportPatch } from './rerport-patch.js';

const pcn874MonthsQuery = graphql`
  query Pcn874MonthsQuery(
    $businessId: UUID
    $fromMonthDate: TimelessDate!
    $toMonthDate: TimelessDate!
  ) {
    pcnByDate(businessId: $businessId, fromMonthDate: $fromMonthDate, toMonthDate: $toMonthDate)
      @stream(initialCount: 0) {
      id
      business {
        id
        name
      }
      date
      content
      diffContent
    }
  }
`;

type Props = {
  filter: Pcn874MonthsQuery$variables;
};

export const Pcn874Validator = ({ filter }: Props): ReactElement => {
  // fetch data
  const [{ data, fetching, hasNext }] = useSectionQuery<Pcn874MonthsQuery>(
    pcn874MonthsQuery,
    filter,
    { keepPreviousData: true },
  );

  const reports = useMemo(() => {
    return [...(data?.pcnByDate ?? [])].sort((a, b) => {
      if (b.date > a.date) return 1;
      if (b.date < a.date) return -1;
      return 0;
    });
  }, [data?.pcnByDate]);

  if (fetching) {
    return (
      <div className="w-full h-full flex justify-center">
        <AccounterBarSpinner className="self-center" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {!!data && hasNext && (
        <div className="w-full h-full flex justify-center">
          <AccounterBarSpinner className="self-center" />
        </div>
      )}
      {reports.map((report, index) => (
        <Pcn874ReportPatch
          content={report.content}
          contentOrigin={report.diffContent}
          monthDate={report.date}
          key={index}
        />
      ))}
    </div>
  );
};
