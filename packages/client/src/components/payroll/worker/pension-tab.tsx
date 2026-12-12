import { useState, type ReactElement } from 'react';
import { useQuery } from 'urql';
import { PayrollPensionOverviewDocument } from '../../../gql/graphql.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { DepositsTable } from '../pensions/deposits-table.js';
import { YearStepper } from '../period-pickers.js';

/** This worker's pension and training fund deposits of a year. */
export function PensionTab({ workerId }: { workerId: string }): ReactElement {
  const [year, setYear] = useState(new Date().getFullYear());
  const [{ data, fetching, error }] = useQuery({
    query: PayrollPensionOverviewDocument,
    variables: { year },
  });
  const entry = data?.pensionOverview.workers.find(worker => worker.worker.id === workerId);

  return (
    <div className="flex flex-col gap-4">
      <YearStepper year={year} onChange={setYear} />
      <PayrollErrorAlert error={error} subject="the deposits" />
      {fetching && !data ? (
        <AccounterBarSpinner />
      ) : entry ? (
        <>
          <div className="flex flex-wrap gap-6 text-sm">
            <span>
              Pension: <strong>{entry.pensionAccount?.fundName ?? 'not set'}</strong>
              {entry.pensionAccount?.policyNumber ? ` (${entry.pensionAccount.policyNumber})` : ''}
            </span>
            <span>
              Training fund: <strong>{entry.trainingFundAccount?.fundName ?? 'not set'}</strong>
            </span>
          </div>
          <DepositsTable year={year} worker={entry} />
        </>
      ) : (
        <p className="text-gray-500">No deposits in {year}.</p>
      )}
    </div>
  );
}
