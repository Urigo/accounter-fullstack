import { useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import {
  TableSalariesFieldsFragmentDoc,
  type TableSalariesFieldsFragment,
} from '../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../gql/index.js';
import { ChargePayrollStatus } from '../../../gql/schema-types.js';
import { t } from '../../../i18n/index.js';
import type { SalariesInfoQuery } from '../../../relay/__generated__/SalariesInfoQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { asUrqlFragment } from '../../../relay/shared-fragment-data.js';
import { ROUTES } from '../../../router/routes.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { SalaryChargePayroll, useSalaryChargePayroll } from './payroll-reconciliation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment TableSalariesFields on Charge {
    id
    __typename
    ... on SalaryCharge {
      salaryRecords {
        directAmount {
          formatted
        }
        baseAmount {
          formatted
        }
        employee {
          id
          name
        }
        pensionFund {
          id
          name
        }
        pensionEmployeeAmount {
          formatted
        }
        pensionEmployerAmount {
          formatted
        }
        compensationsAmount {
          formatted
        }
        trainingFund {
          id
          name
        }
        trainingFundEmployeeAmount {
          formatted
        }
        trainingFundEmployerAmount {
          formatted
        }
        socialSecurityEmployeeAmount {
          formatted
        }
        socialSecurityEmployerAmount {
          formatted
        }
        incomeTaxAmount {
          formatted
        }
        healthInsuranceAmount {
          formatted
        }
      }
    }
  }
`;

/** The whole section in one request: the table's records, the payroll and the refunds. */
const sectionQuery = graphql`
  query SalariesInfoQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      ...sharedFragments_TableSalariesFields @relay(mask: false)
      ...PayrollReconciliation_charge @relay(mask: false)
      ...SalaryReimbursements_charge @relay(mask: false)
    }
  }
`;

type SalaryRecords = Extract<
  TableSalariesFieldsFragment,
  { __typename: 'SalaryCharge' }
>['salaryRecords'];

type Props = {
  salaryRecordsProps: FragmentType<typeof TableSalariesFieldsFragmentDoc>;
  /** Whether the charge had no ledger, and reading its details generated one. */
  ledgerGenerated: boolean;
};

type Amount = { formatted: string } | null | undefined;

function Amounts({ rows }: { rows: [string, Amount][] }): ReactElement {
  return (
    <div className="flex flex-col gap-0.5 text-xs">
      {rows
        .filter(([, amount]) => !!amount)
        .map(([label, amount]) => (
          <div key={label} className="flex justify-between gap-3">
            <span className="text-gray-500">{label}</span>
            <span className="tabular-nums">
              <bdi dir="ltr">{amount?.formatted}</bdi>
            </span>
          </div>
        ))}
    </div>
  );
}

/**
 * The payroll of a salary charge, above its salary records. The records come with the charge's
 * details, and the payroll by a request of its own. Attaching a payroll to the charge changes both,
 * and can happen while they are being read or after it. When the two do not fit together, the whole
 * section is read again, in one request.
 */
function SalariesSection({
  chargeId,
  chargeRecords,
  ledgerGenerated,
}: {
  chargeId: string;
  /** The salary records in the charge's details; undefined until that part of them is in. */
  chargeRecords: SalaryRecords | undefined;
  ledgerGenerated: boolean;
}): ReactElement {
  const payroll = useSalaryChargePayroll(chargeId);
  const [readAgain, setReadAgain] = useState(false);
  const [{ data: section }] = useSectionQuery<SalariesInfoQuery>(
    sectionQuery,
    { chargeId },
    { pause: !readAgain },
  );

  const [{ data, fetching }] = payroll;
  const status =
    data?.charge.__typename === 'SalaryCharge' ? data.charge.calculatedPayroll.status : undefined;
  const hasRecords = status === ChargePayrollStatus.HasRecords;
  // What is read again goes to Relay's store, which the panel follows, and so do the details on All
  // Charges. The charge page has its details from urql: there the records are taken from here.
  const records =
    hasRecords && chargeRecords?.length === 0
      ? asUrqlFragment<SalaryRecords>(section?.charge.salaryRecords ?? [])
      : chargeRecords;
  const bothAreIn = !!status && !fetching && !!records;

  // Generating a missing ledger attaches the payroll that matches. An answer from before that still
  // says that it matches. A payroll that matches only later (a refund was linked) is not attached.
  const [matchedBefore, setMatchedBefore] = useState<boolean>();
  if (bothAreIn && ledgerGenerated && matchedBefore === undefined) {
    setMatchedBefore(status === ChargePayrollStatus.Matches);
  }

  const outdated =
    bothAreIn && (hasRecords !== records.length > 0 || (!!matchedBefore && !section));
  // The section is read once each time this turns true, and not again while it stays true: the
  // records may be impossible to read.
  if (outdated !== readAgain) {
    setReadAgain(outdated);
  }

  return (
    <div className="flex flex-col gap-4">
      <SalaryChargePayroll chargeId={chargeId} payroll={payroll} />
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Employee')}</TableHead>
              <TableHead className="text-end rtl:text-start">{t('Base salary')}</TableHead>
              <TableHead className="text-end rtl:text-start">{t('Net (direct)')}</TableHead>
              <TableHead>{t('Pension')}</TableHead>
              <TableHead>{t('Training fund')}</TableHead>
              <TableHead>{t('Bituach Leumi')}</TableHead>
              <TableHead className="text-end rtl:text-start">{t('Income tax')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(records ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-gray-500">
                  {t('No salary records on this charge')}
                </TableCell>
              </TableRow>
            ) : (
              records?.map((record, index) => (
                <TableRow key={record.employee?.id ?? index}>
                  <TableCell className="align-top">
                    {record.employee ? (
                      <Link
                        className="font-medium text-blue-700 hover:underline"
                        to={ROUTES.WORKERS.DETAIL(record.employee.id)}
                      >
                        {record.employee.name}
                      </Link>
                    ) : (
                      t('Missing')
                    )}
                  </TableCell>
                  <TableCell className="text-end rtl:text-start align-top tabular-nums">
                    <bdi dir="ltr">{record.baseAmount?.formatted}</bdi>
                  </TableCell>
                  <TableCell className="text-end rtl:text-start align-top font-medium tabular-nums">
                    <bdi dir="ltr">{record.directAmount.formatted}</bdi>
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="text-xs font-medium">{record.pensionFund?.name}</div>
                    <Amounts
                      rows={[
                        [t('Employee'), record.pensionEmployeeAmount],
                        [t('Employer'), record.pensionEmployerAmount],
                        [t('Severance'), record.compensationsAmount],
                      ]}
                    />
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="text-xs font-medium">{record.trainingFund?.name}</div>
                    <Amounts
                      rows={[
                        [t('Employee'), record.trainingFundEmployeeAmount],
                        [t('Employer'), record.trainingFundEmployerAmount],
                      ]}
                    />
                  </TableCell>
                  <TableCell className="align-top">
                    <Amounts
                      rows={[
                        [t('Employee'), record.socialSecurityEmployeeAmount],
                        [t('Employer'), record.socialSecurityEmployerAmount],
                        [t('Health'), record.healthInsuranceAmount],
                      ]}
                    />
                  </TableCell>
                  <TableCell className="text-end rtl:text-start align-top tabular-nums">
                    <bdi dir="ltr">{record.incomeTaxAmount?.formatted}</bdi>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export const SalariesTable = ({
  salaryRecordsProps,
  ledgerGenerated,
}: Props): ReactElement | null => {
  const charge = getFragmentData(TableSalariesFieldsFragmentDoc, salaryRecordsProps);
  if (charge.__typename !== 'SalaryCharge') {
    return null;
  }
  return (
    <SalariesSection
      key={charge.id}
      chargeId={charge.id}
      chargeRecords={charge.salaryRecords}
      ledgerGenerated={ledgerGenerated}
    />
  );
};
