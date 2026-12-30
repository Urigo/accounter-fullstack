import { useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { t } from '../../../i18n/index.js';
import type { PayslipsTabQuery } from '../../../relay/__generated__/PayslipsTabQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { PayslipList } from '../payslip-list.js';
import { YearStepper } from '../period-pickers.js';

const payslipsQuery = graphql`
  query PayslipsTabQuery($id: UUID!, $year: Int!) {
    worker(id: $id) {
      id
      payslips(year: $year) {
        ...PayslipList_payslips
      }
    }
  }
`;

/** The worker's payslips of a year, from finalized runs. */
export function PayslipsTab({ workerId }: { workerId: string }): ReactElement {
  const [year, setYear] = useState(new Date().getFullYear());
  const [{ data, fetching, error }] = useSectionQuery<PayslipsTabQuery>(
    payslipsQuery,
    { id: workerId, year },
    { quiet: true },
  );

  return (
    <div className="flex flex-col gap-4">
      <YearStepper year={year} onChange={setYear} />
      <PayrollErrorAlert error={error} subject={t('the payslips')} />
      {fetching && !data ? (
        <AccounterBarSpinner />
      ) : (
        <PayslipList workerId={workerId} payslips={data?.worker?.payslips ?? []} />
      )}
    </div>
  );
}
