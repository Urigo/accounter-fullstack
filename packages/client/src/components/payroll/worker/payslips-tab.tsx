import { useState, type ReactElement } from 'react';
import { useQuery } from 'urql';
import { PayrollWorkerPayslipsDocument } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { PayslipList } from '../payslip-list.js';
import { YearStepper } from '../period-pickers.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollWorkerPayslips($id: UUID!, $year: Int!) {
    worker(id: $id) {
      id
      payslips(year: $year) {
        id
        month
        gross
        net
        employerCost
        incomeTax
        warnings
        ...PayrollPayslipFields
      }
    }
  }
`;

/** The worker's payslips of a year, from finalized runs. */
export function PayslipsTab({ workerId }: { workerId: string }): ReactElement {
  const [year, setYear] = useState(new Date().getFullYear());
  const [{ data, fetching, error }] = useQuery({
    query: PayrollWorkerPayslipsDocument,
    variables: { id: workerId, year },
  });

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
