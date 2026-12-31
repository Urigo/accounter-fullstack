import { Fragment, useState, type ReactElement } from 'react';
import { ChevronDown, ChevronRight, FileDown } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { PayrollFormKind } from '../../gql/schema-types.js';
import { formatIls, formatMonth, splitMonth } from '../../helpers/payroll.js';
import { useDownloadPayrollForm } from '../../hooks/use-download-payroll-form.js';
import { t } from '../../i18n/index.js';
import type { PayslipList_payslips$key } from '../../relay/__generated__/PayslipList_payslips.graphql.js';
import { Badge } from '../ui/badge.js';
import { Button } from '../ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table.js';
import { PayslipView } from './payslip-view.js';

const payslipsFragment = graphql`
  fragment PayslipList_payslips on Payslip @relay(plural: true) {
    id
    month
    gross
    net
    employerCost
    incomeTax
    warnings
    ...PayslipView_payslip
  }
`;

type Props = {
  /** whose payslips: for the PDF download */
  workerId: string | null;
  payslips: PayslipList_payslips$key;
  /** an employee does not see the employer's cost */
  showEmployerCost?: boolean;
};

/** Payslips by month, newest first; each opens to its lines and year-to-date. */
export function PayslipList({ workerId, payslips, showEmployerCost = true }: Props): ReactElement {
  const [open, setOpen] = useState<string | null>(null);
  const { downloading, downloadForm } = useDownloadPayrollForm();
  const sorted = useFragment(payslipsFragment, payslips).toSorted((a, b) =>
    b.month.localeCompare(a.month),
  );
  const columns = showEmployerCost ? 7 : 6;

  const download = (month: string): void => {
    const [year, monthNumber] = splitMonth(month);
    void downloadForm({
      workerId,
      form: PayrollFormKind.Payslip,
      year,
      month: monthNumber,
    });
  };

  return (
    <div className="@container rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8" />
            <TableHead>{t('Month')}</TableHead>
            <TableHead className="text-end rtl:text-start">{t('Gross')}</TableHead>
            <TableHead className="text-end rtl:text-start">{t('Income tax')}</TableHead>
            <TableHead className="text-end rtl:text-start">{t('Net')}</TableHead>
            {showEmployerCost && (
              <TableHead className="text-end rtl:text-start">{t('Employer cost')}</TableHead>
            )}
            <TableHead className="text-end">{t('PDF')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.length === 0 ? (
            <TableRow>
              <TableCell colSpan={columns} className="py-6 text-center text-gray-500">
                {t('No payslips')}
              </TableCell>
            </TableRow>
          ) : (
            sorted.map(payslip => {
              const isOpen = open === payslip.id;
              return (
                <Fragment key={payslip.id}>
                  <TableRow data-testid="payslip-row">
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        aria-expanded={isOpen}
                        aria-label={
                          isOpen
                            ? t('Hide the payslip of {month}', {
                                month: formatMonth(payslip.month),
                              })
                            : t('Show the payslip of {month}', {
                                month: formatMonth(payslip.month),
                              })
                        }
                        onClick={() => setOpen(isOpen ? null : payslip.id)}
                      >
                        {isOpen ? <ChevronDown /> : <ChevronRight className="rtl:rotate-180" />}
                      </Button>
                    </TableCell>
                    <TableCell>
                      {formatMonth(payslip.month)}
                      {payslip.warnings.length > 0 && (
                        <Badge variant="outline" className="ms-2 border-amber-300 text-amber-800">
                          {payslip.warnings.length > 1
                            ? t('{count} warnings', { count: payslip.warnings.length })
                            : t('1 warning')}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-end rtl:text-start tabular-nums">
                      <bdi dir="ltr">{formatIls(payslip.gross)}</bdi>
                    </TableCell>
                    <TableCell className="text-end rtl:text-start tabular-nums">
                      <bdi dir="ltr">{formatIls(payslip.incomeTax)}</bdi>
                    </TableCell>
                    <TableCell className="text-end rtl:text-start font-medium tabular-nums">
                      <bdi dir="ltr">{formatIls(payslip.net)}</bdi>
                    </TableCell>
                    {showEmployerCost && (
                      <TableCell className="text-end rtl:text-start tabular-nums">
                        <bdi dir="ltr">{formatIls(payslip.employerCost)}</bdi>
                      </TableCell>
                    )}
                    <TableCell className="text-end">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        disabled={downloading}
                        aria-label={t('Download the payslip of {month}', {
                          month: formatMonth(payslip.month),
                        })}
                        onClick={() => download(payslip.month)}
                      >
                        <FileDown className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                  {isOpen && (
                    <TableRow>
                      <TableCell colSpan={columns} className="whitespace-normal">
                        {/* As wide as what is in view, also where the table is wider */}
                        <div className="sticky start-2 w-[calc(100cqw-1rem)]">
                          <PayslipView payslip={payslip} />
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })
          )}
        </TableBody>
        {sorted.length > 1 && (
          <TableFooter>
            <TableRow>
              <TableCell />
              <TableCell>{t('Total ({count} months)', { count: sorted.length })}</TableCell>
              <TableCell className="text-end rtl:text-start tabular-nums">
                <bdi dir="ltr">
                  {formatIls(sorted.reduce((total, payslip) => total + payslip.gross, 0))}
                </bdi>
              </TableCell>
              <TableCell className="text-end rtl:text-start tabular-nums">
                <bdi dir="ltr">
                  {formatIls(sorted.reduce((total, payslip) => total + payslip.incomeTax, 0))}
                </bdi>
              </TableCell>
              <TableCell className="text-end rtl:text-start tabular-nums">
                <bdi dir="ltr">
                  {formatIls(sorted.reduce((total, payslip) => total + payslip.net, 0))}
                </bdi>
              </TableCell>
              {showEmployerCost && (
                <TableCell className="text-end rtl:text-start tabular-nums">
                  <bdi dir="ltr">
                    {formatIls(sorted.reduce((total, payslip) => total + payslip.employerCost, 0))}
                  </bdi>
                </TableCell>
              )}
              <TableCell />
            </TableRow>
          </TableFooter>
        )}
      </Table>
    </div>
  );
}
