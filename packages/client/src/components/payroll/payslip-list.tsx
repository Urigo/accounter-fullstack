import { Fragment, useState, type ReactElement } from 'react';
import { ChevronDown, ChevronRight, FileDown } from 'lucide-react';
import { PayrollFormKind, type PayrollPayslipFieldsFragmentDoc } from '../../gql/graphql.js';
import type { FragmentType } from '../../gql/index.js';
import { formatIls, formatMonth, splitMonth } from '../../helpers/payroll.js';
import { useDownloadPayrollForm } from '../../hooks/use-download-payroll-form.js';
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

export type PayslipListItem = FragmentType<typeof PayrollPayslipFieldsFragmentDoc> & {
  id: string;
  month: string;
  gross: number;
  net: number;
  employerCost: number;
  incomeTax: number;
  warnings: string[];
};

type Props = {
  /** whose payslips: for the PDF download */
  workerId: string | null;
  payslips: PayslipListItem[];
  /** an employee does not see the employer's cost */
  showEmployerCost?: boolean;
};

/** Payslips by month, newest first; each opens to its lines and year-to-date. */
export function PayslipList({ workerId, payslips, showEmployerCost = true }: Props): ReactElement {
  const [open, setOpen] = useState<string | null>(null);
  const { downloading, downloadForm } = useDownloadPayrollForm();
  const sorted = [...payslips].sort((a, b) => b.month.localeCompare(a.month));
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
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8" />
            <TableHead>Month</TableHead>
            <TableHead className="text-right">Gross</TableHead>
            <TableHead className="text-right">Income tax</TableHead>
            <TableHead className="text-right">Net</TableHead>
            {showEmployerCost && <TableHead className="text-right">Employer cost</TableHead>}
            <TableHead className="text-right">PDF</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.length === 0 ? (
            <TableRow>
              <TableCell colSpan={columns} className="py-6 text-center text-gray-500">
                No payslips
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
                        aria-label={`${isOpen ? 'Hide' : 'Show'} the payslip of ${formatMonth(payslip.month)}`}
                        onClick={() => setOpen(isOpen ? null : payslip.id)}
                      >
                        {isOpen ? <ChevronDown /> : <ChevronRight />}
                      </Button>
                    </TableCell>
                    <TableCell>
                      {formatMonth(payslip.month)}
                      {payslip.warnings.length > 0 && (
                        <Badge variant="outline" className="ml-2 border-amber-300 text-amber-800">
                          {payslip.warnings.length} warning{payslip.warnings.length > 1 ? 's' : ''}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatIls(payslip.gross)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatIls(payslip.incomeTax)}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatIls(payslip.net)}
                    </TableCell>
                    {showEmployerCost && (
                      <TableCell className="text-right tabular-nums">
                        {formatIls(payslip.employerCost)}
                      </TableCell>
                    )}
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        disabled={downloading}
                        aria-label={`Download the payslip of ${formatMonth(payslip.month)}`}
                        onClick={() => download(payslip.month)}
                      >
                        <FileDown className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                  {isOpen && (
                    <TableRow>
                      <TableCell colSpan={columns} className="whitespace-normal">
                        <PayslipView data={payslip} />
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
              <TableCell>Total ({sorted.length} months)</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatIls(sorted.reduce((total, payslip) => total + payslip.gross, 0))}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatIls(sorted.reduce((total, payslip) => total + payslip.incomeTax, 0))}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatIls(sorted.reduce((total, payslip) => total + payslip.net, 0))}
              </TableCell>
              {showEmployerCost && (
                <TableCell className="text-right tabular-nums">
                  {formatIls(sorted.reduce((total, payslip) => total + payslip.employerCost, 0))}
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
