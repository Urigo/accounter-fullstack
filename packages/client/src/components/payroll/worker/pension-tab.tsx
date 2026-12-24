import { useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { t } from '../../../i18n/index.js';
import type { PensionTabQuery } from '../../../relay/__generated__/PensionTabQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { DepositsTable } from '../pensions/deposits-table.js';
import { YearStepper } from '../period-pickers.js';

const depositsQuery = graphql`
  query PensionTabQuery($year: Int!) {
    pensionOverview(year: $year) {
      workers {
        worker {
          id
        }
        pensionAccount {
          fundName
          policyNumber
        }
        trainingFundAccount {
          fundName
        }
        ...DepositsTable_worker
      }
    }
  }
`;

/** This worker's pension and training fund deposits of a year. */
export function PensionTab({ workerId }: { workerId: string }): ReactElement {
  const [year, setYear] = useState(new Date().getFullYear());
  const [{ data, fetching, error }] = useSectionQuery<PensionTabQuery>(
    depositsQuery,
    { year },
    { quiet: true },
  );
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
