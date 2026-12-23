import { useState, type ReactElement } from 'react';
import { useQuery } from 'urql';
import { PayrollPensionOverviewDocument } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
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
      <PayrollErrorAlert error={error} subject={t('the deposits')} />
      {fetching && !data ? (
        <AccounterBarSpinner />
      ) : entry ? (
        <>
          <div className="flex flex-wrap gap-6 text-sm">
            <span>
              {t('Pension:')} <strong>{entry.pensionAccount?.fundName ?? t('not set')}</strong>
              {entry.pensionAccount?.policyNumber ? ` (${entry.pensionAccount.policyNumber})` : ''}
            </span>
            <span>
              {t('Training fund:')}{' '}
              <strong>{entry.trainingFundAccount?.fundName ?? t('not set')}</strong>
            </span>
          </div>
          <DepositsTable year={year} worker={entry} />
        </>
      ) : (
        <p className="text-gray-500">{t('No deposits in {year}.', { year })}</p>
      )}
    </div>
  );
}
