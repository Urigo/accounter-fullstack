import type { ReactElement } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  PayrollPayslipFieldsFragmentDoc,
  type PayrollPayslipFieldsFragment,
} from '../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../gql/index.js';
import { formatIls, formatMonth, formatNumber } from '../../helpers/payroll.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment PayrollPayslipFields on Payslip {
    id
    month
    gross
    taxableIncome
    insurableIncome
    net
    netToPay
    reimbursements
    voluntaryDeductions
    employerCost
    incomeTax
    nationalInsuranceEmployee
    healthInsurance
    nationalInsuranceEmployer
    pensionEmployee
    pensionEmployer
    severance
    trainingFundEmployee
    trainingFundEmployer
    imputedIncome
    creditPoints
    vacationBalance
    sickBalance
    warnings
    earnings {
      code
      label
      amount
      quantity
      rate
    }
    benefits {
      code
      label
      amount
      quantity
      rate
    }
    deductions {
      code
      label
      amount
      quantity
      rate
    }
    employerContributions {
      code
      label
      amount
      quantity
      rate
    }
    ytd {
      taxYear
      months
      gross
      taxableIncome
      incomeTax
      nationalInsuranceEmployee
      healthInsurance
      pensionEmployee
      trainingFundEmployee
      imputedIncome
    }
  }
`;

type Line = PayrollPayslipFieldsFragment['earnings'][number];

function LinesTable({
  title,
  lines,
  total,
}: {
  title: string;
  lines: Line[];
  total: number;
}): ReactElement {
  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{title}</TableHead>
            <TableHead className="text-right">Qty</TableHead>
            <TableHead className="text-right">Rate</TableHead>
            <TableHead className="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="text-center text-gray-500">
                None
              </TableCell>
            </TableRow>
          ) : (
            lines.map(line => (
              <TableRow key={`${line.code}-${line.label}`}>
                <TableCell>
                  {line.label}
                  <span className="ml-2 text-xs text-gray-400">{line.code}</span>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {line.quantity == null ? '' : formatNumber(line.quantity)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {line.rate == null ? '' : formatNumber(line.rate, 4)}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatIls(line.amount)}</TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={3}>Total</TableCell>
            <TableCell className="text-right tabular-nums">{formatIls(total)}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}

function Fact({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}): ReactElement {
  return (
    <div className="flex flex-col" data-testid={emphasis ? 'payslip-net-to-pay' : undefined}>
      <span className="text-xs text-gray-500">{label}</span>
      <span className={emphasis ? 'font-semibold tabular-nums' : 'font-medium tabular-nums'}>
        {value}
      </span>
    </div>
  );
}

const sum = (lines: Line[]): number => lines.reduce((total, line) => total + line.amount, 0);

type Props = {
  data: FragmentType<typeof PayrollPayslipFieldsFragmentDoc>;
  /** extra controls, e.g. a PDF download */
  actions?: ReactElement;
};

/** One payslip: earnings, deductions, employer contributions, balances and year-to-date. */
export function PayslipView({ data, actions }: Props): ReactElement {
  const payslip = getFragmentData(PayrollPayslipFieldsFragmentDoc, data);
  const { ytd } = payslip;

  return (
    <div className="flex flex-col gap-4 rounded-md bg-gray-50 p-4" data-testid="payslip-view">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid grid-cols-2 gap-x-8 gap-y-2 sm:grid-cols-4 lg:grid-cols-6">
          <Fact label="Month" value={formatMonth(payslip.month)} />
          <Fact label="Gross" value={formatIls(payslip.gross)} />
          <Fact label="Taxable income" value={formatIls(payslip.taxableIncome)} />
          <Fact label="Insurable income" value={formatIls(payslip.insurableIncome)} />
          <Fact label="Net" value={formatIls(payslip.net)} />
          {payslip.reimbursements !== 0 && (
            <Fact label="Reimbursements" value={formatIls(payslip.reimbursements)} />
          )}
          {payslip.voluntaryDeductions !== 0 && (
            <Fact label="Voluntary deductions" value={formatIls(payslip.voluntaryDeductions)} />
          )}
          <Fact label="Net to pay" value={formatIls(payslip.netToPay)} emphasis />
          <Fact label="Employer cost" value={formatIls(payslip.employerCost)} />
          <Fact label="Credit points" value={formatNumber(payslip.creditPoints)} />
          <Fact label="Imputed income" value={formatIls(payslip.imputedIncome)} />
          <Fact label="Vacation balance" value={formatNumber(payslip.vacationBalance)} />
          <Fact label="Sick balance" value={formatNumber(payslip.sickBalance)} />
        </div>
        {actions}
      </div>

      {payslip.warnings.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {payslip.warnings.map(warning => (
            <li key={warning} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {warning}
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <LinesTable title="Earnings" lines={payslip.earnings} total={sum(payslip.earnings)} />
        {payslip.benefits.length > 0 && (
          <LinesTable
            title="Benefits (taxed, not paid)"
            lines={payslip.benefits}
            total={sum(payslip.benefits)}
          />
        )}
        <LinesTable title="Deductions" lines={payslip.deductions} total={sum(payslip.deductions)} />
        <LinesTable
          title="Employer contributions"
          lines={payslip.employerContributions}
          total={sum(payslip.employerContributions)}
        />
      </div>

      <div className="rounded-md border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                Year to date ({ytd.taxYear}, {ytd.months} months)
              </TableHead>
              <TableHead className="text-right">Gross</TableHead>
              <TableHead className="text-right">Taxable</TableHead>
              <TableHead className="text-right">Income tax</TableHead>
              <TableHead className="text-right">National insurance</TableHead>
              <TableHead className="text-right">Health</TableHead>
              <TableHead className="text-right">Pension</TableHead>
              <TableHead className="text-right">Training fund</TableHead>
              <TableHead className="text-right">Imputed</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="text-gray-500">Cumulative</TableCell>
              <TableCell className="text-right tabular-nums">{formatIls(ytd.gross)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatIls(ytd.taxableIncome)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatIls(ytd.incomeTax)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatIls(ytd.nationalInsuranceEmployee)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatIls(ytd.healthInsurance)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatIls(ytd.pensionEmployee)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatIls(ytd.trainingFundEmployee)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatIls(ytd.imputedIncome)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
