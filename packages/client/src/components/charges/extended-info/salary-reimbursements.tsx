import { useState, type ReactElement } from 'react';
import { Trash2 } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { formatIls } from '../../../helpers/payroll.js';
import { t } from '../../../i18n/index.js';
import type { SalaryReimbursementsQuery } from '../../../relay/__generated__/SalaryReimbursementsQuery.graphql.js';
import type { SalaryReimbursementsReimburseExpenseWithSalaryMutation } from '../../../relay/__generated__/SalaryReimbursementsReimburseExpenseWithSalaryMutation.graphql.js';
import type { SalaryReimbursementsRemoveSalaryReimbursementMutation } from '../../../relay/__generated__/SalaryReimbursementsRemoveSalaryReimbursementMutation.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { useMutation, type MutationNode } from '../../../relay/use-mutation.js';
import { ROUTES } from '../../../router/routes.js';
import { PayrollErrorAlert } from '../../payroll/payroll-error.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import { Input } from '../../ui/input.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';

/** The fields shown here, for the query below and the one of the whole section (`salaries-info.tsx`). */
export const salaryReimbursementsFragment = graphql`
  fragment SalaryReimbursements_charge on Charge {
    __typename
    ... on SalaryCharge {
      reimbursements {
        id
        employee {
          id
          name
        }
        reimbursedCharge {
          id
          userDescription
        }
        amount {
          raw
        }
      }
      reimbursementSuggestions {
        employee {
          id
          name
        }
        charge {
          id
          userDescription
          minDocumentsDate
        }
        owed {
          raw
        }
      }
    }
  }
`;

const reimbursementsQuery = graphql`
  query SalaryReimbursementsQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      ...SalaryReimbursements_charge @relay(mask: false)
    }
  }
`;

const reimburseExpenseWithSalaryMutation: MutationNode<SalaryReimbursementsReimburseExpenseWithSalaryMutation> = graphql`
  mutation SalaryReimbursementsReimburseExpenseWithSalaryMutation(
    $salaryChargeId: UUID!
    $employeeId: UUID!
    $reimbursedChargeId: UUID!
    $amount: Float
  ) {
    reimburseExpenseWithSalary(
      salaryChargeId: $salaryChargeId
      employeeId: $employeeId
      reimbursedChargeId: $reimbursedChargeId
      amount: $amount
    ) {
      id
    }
  }
`;

const removeSalaryReimbursementMutation: MutationNode<SalaryReimbursementsRemoveSalaryReimbursementMutation> = graphql`
  mutation SalaryReimbursementsRemoveSalaryReimbursementMutation($id: UUID!) {
    removeSalaryReimbursement(id: $id) {
      id
    }
  }
`;

type SalaryChargeData = Extract<
  SalaryReimbursementsQuery['response']['charge'],
  { __typename: 'SalaryCharge' }
>;
type Suggestion = SalaryChargeData['reimbursementSuggestions'][number];

const chargeLabel = (charge: { id: string; userDescription?: string | null }) =>
  charge.userDescription || charge.id.slice(0, 8);

/**
 * Expenses employees paid for the business and got back with this salary (Hebrew: החזר הוצאות).
 * The refund is transferred with the net salary but is not salary: the charge of the expense
 * owes it to the employee, and this charge pays it.
 */
export function SalaryChargeReimbursements({
  chargeId,
  onChanged,
}: {
  chargeId: string;
  /** called after a refund is recorded or removed, so the reconciliation can refresh */
  onChanged?: () => void;
}): ReactElement | null {
  const [{ data, fetching, error }, refetch] = useSectionQuery<SalaryReimbursementsQuery>(
    reimbursementsQuery,
    { chargeId },
    { quiet: true },
  );
  const [{ fetching: linking }, reimburse] = useMutation(reimburseExpenseWithSalaryMutation);
  const [{ fetching: removing }, remove] = useMutation(removeSalaryReimbursementMutation);
  const [amounts, setAmounts] = useState<Record<string, string>>({});

  if (fetching && !data) {
    return <AccounterBarSpinner />;
  }
  if (error) {
    return <PayrollErrorAlert error={error} subject={t('the refunded expenses')} />;
  }
  const charge = data?.charge;
  if (charge?.__typename !== 'SalaryCharge') {
    return null;
  }

  const changed = () => {
    void refetch();
    onChanged?.();
  };

  const link = async (suggestion: Suggestion) => {
    const key = `${suggestion.employee.id}|${suggestion.charge.id}`;
    const typed = amounts[key]?.trim();
    const amount = typed ? Number(typed) : null;
    if (amount != null && (!Number.isFinite(amount) || amount <= 0)) {
      toast.error(t('The refund must be a positive amount'));
      return;
    }
    const result = await reimburse({
      salaryChargeId: chargeId,
      employeeId: suggestion.employee.id,
      reimbursedChargeId: suggestion.charge.id,
      amount,
    });
    if (result.error) {
      toast.error(result.error.graphQLErrors[0]?.message ?? result.error.message);
      return;
    }
    toast.success(
      t('Recorded as refunded to {name} with this salary', { name: suggestion.employee.name }),
    );
    changed();
  };

  const unlink = async (id: string) => {
    const result = await remove({ id });
    if (result.error) {
      toast.error(result.error.graphQLErrors[0]?.message ?? result.error.message);
      return;
    }
    changed();
  };

  const { reimbursements, reimbursementSuggestions } = charge;
  if (!reimbursements.length && !reimbursementSuggestions.length) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2" data-testid="salary-reimbursements">
      <div className="text-sm font-medium">{t('Expenses refunded with this salary')}</div>
      <p className="text-xs text-gray-600">
        {t(
          "Transferred to the employee on top of the net salary. Not salary: the charge of the expense owes it to the employee. Regenerate this charge's ledger after a change.",
        )}
      </p>
      {reimbursements.length > 0 && (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Employee')}</TableHead>
                <TableHead>{t('Expense')}</TableHead>
                <TableHead className="text-end rtl:text-start">{t('Refunded')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {reimbursements.map(row => (
                <TableRow key={row.id} data-testid="salary-reimbursement">
                  <TableCell>{row.employee.name}</TableCell>
                  <TableCell>
                    <Link
                      className="text-blue-700 hover:underline"
                      to={ROUTES.CHARGES.DETAIL(row.reimbursedCharge.id)}
                    >
                      {chargeLabel(row.reimbursedCharge)}
                    </Link>
                  </TableCell>
                  <TableCell className="text-end rtl:text-start tabular-nums">
                    <bdi dir="ltr">{formatIls(row.amount.raw)}</bdi>
                  </TableCell>
                  <TableCell className="text-end">
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={removing}
                      aria-label={t('Remove the refund of {charge}', {
                        charge: chargeLabel(row.reimbursedCharge),
                      })}
                      onClick={() => unlink(row.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {reimbursementSuggestions.length > 0 && (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Still owed to')}</TableHead>
                <TableHead>{t('Expense')}</TableHead>
                <TableHead className="text-end rtl:text-start">{t('Owed')}</TableHead>
                <TableHead className="text-end">{t('Refunded here')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {reimbursementSuggestions.map(suggestion => {
                const key = `${suggestion.employee.id}|${suggestion.charge.id}`;
                return (
                  <TableRow key={key} data-testid="salary-reimbursement-suggestion">
                    <TableCell>{suggestion.employee.name}</TableCell>
                    <TableCell>
                      <Link
                        className="text-blue-700 hover:underline"
                        to={ROUTES.CHARGES.DETAIL(suggestion.charge.id)}
                      >
                        {chargeLabel(suggestion.charge)}
                      </Link>
                      {suggestion.charge.minDocumentsDate && (
                        <span className="ms-2 text-xs text-gray-500">
                          {suggestion.charge.minDocumentsDate}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-end rtl:text-start tabular-nums">
                      <bdi dir="ltr">{formatIls(suggestion.owed.raw)}</bdi>
                    </TableCell>
                    <TableCell className="text-end">
                      <Input
                        className="ms-auto h-8 w-28 text-end"
                        inputMode="decimal"
                        placeholder={String(suggestion.owed.raw)}
                        aria-label={t('Amount refunded for {charge}', {
                          charge: chargeLabel(suggestion.charge),
                        })}
                        value={amounts[key] ?? ''}
                        onChange={event =>
                          setAmounts(current => ({ ...current, [key]: event.target.value }))
                        }
                      />
                    </TableCell>
                    <TableCell className="text-end">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={linking}
                        onClick={() => link(suggestion)}
                      >
                        {t('Refunded here')}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
