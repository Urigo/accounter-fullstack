import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { TableSalariesFieldsFragmentDoc } from '../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../gql/index.js';
import { t } from '../../../i18n/index.js';
import { ROUTES } from '../../../router/routes.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { SalaryChargePayroll } from './payroll-reconciliation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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

type Props = {
  salaryRecordsProps: FragmentType<typeof TableSalariesFieldsFragmentDoc>;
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
            <span className="tabular-nums">{amount?.formatted}</span>
          </div>
        ))}
    </div>
  );
}

export const SalariesTable = ({ salaryRecordsProps }: Props): ReactElement | null => {
  const charge = getFragmentData(TableSalariesFieldsFragmentDoc, salaryRecordsProps);
  if (charge.__typename !== 'SalaryCharge') {
    return null;
  }

  const { salaryRecords } = charge;
  return (
    <div className="flex flex-col gap-4">
      <SalaryChargePayroll chargeId={charge.id} />
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Employee')}</TableHead>
              <TableHead className="text-end">{t('Base salary')}</TableHead>
              <TableHead className="text-end">{t('Net (direct)')}</TableHead>
              <TableHead>{t('Pension')}</TableHead>
              <TableHead>{t('Training fund')}</TableHead>
              <TableHead>{t('Bituach Leumi')}</TableHead>
              <TableHead className="text-end">{t('Income tax')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(salaryRecords ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-gray-500">
                  {t('No salary records on this charge')}
                </TableCell>
              </TableRow>
            ) : (
              salaryRecords?.map((record, index) => (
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
                  <TableCell className="text-end align-top tabular-nums">
                    {record.baseAmount?.formatted}
                  </TableCell>
                  <TableCell className="text-end align-top font-medium tabular-nums">
                    {record.directAmount.formatted}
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
                  <TableCell className="text-end align-top tabular-nums">
                    {record.incomeTaxAmount?.formatted}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};
