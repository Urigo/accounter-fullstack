import { useState, type ReactElement } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight } from 'lucide-react';
import { ROUTES } from '@/router/routes.js';
import { AnnualAuditCutoffBillClass } from '../../../../../gql/graphql.js';
import { Badge } from '../../../../ui/badge.js';
import { Button } from '../../../../ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table.js';
import type { CutoffBill } from './accrue-bill-dialog.js';

const CLASS_TITLES: Record<AnnualAuditCutoffBillClass, (year: number) => string> = {
  [AnnualAuditCutoffBillClass.ClosingYear]: year =>
    `Likely belongs to ${year}: the documents state a period in ${year}`,
  [AnnualAuditCutoffBillClass.AmbiguousPeriod]: year =>
    `Pick the reading: the dates read day first or month first, with a different ${year} share`,
  [AnnualAuditCutoffBillClass.UnreadablePeriod]: () =>
    'Needs a look: a date range could not be read',
  [AnnualAuditCutoffBillClass.NoPeriod]: () => 'Needs a look: no period stated',
  [AnnualAuditCutoffBillClass.AfterYearEnd]: () =>
    'After year end: every document states a later period, nothing to do',
};

const CLASS_ORDER = [
  AnnualAuditCutoffBillClass.ClosingYear,
  AnnualAuditCutoffBillClass.AmbiguousPeriod,
  AnnualAuditCutoffBillClass.UnreadablePeriod,
  AnnualAuditCutoffBillClass.NoPeriod,
  AnnualAuditCutoffBillClass.AfterYearEnd,
];

interface BillsSectionProps {
  bills: readonly CutoffBill[];
  year: number;
  busy: boolean;
  onAccrue: (bill: CutoffBill) => void;
  onDismiss: (bill: CutoffBill) => void;
  onReopen: (bill: CutoffBill) => void;
}

function BillReview({
  bill,
  year,
  busy,
  onAccrue,
  onDismiss,
  onReopen,
}: Omit<BillsSectionProps, 'bills'> & { bill: CutoffBill }): ReactElement | null {
  if (bill.accrued) {
    return (
      <div className="flex items-center gap-1 text-xs">
        <CheckCircle2 className="h-4 w-4 text-green-600" />
        Accrued in {year}
      </div>
    );
  }
  if (bill.dismissal) {
    return (
      <div className="flex items-start gap-2 text-xs">
        <span>
          Dismissed{bill.dismissal.bulk ? ' with the minor bills' : ''}: {bill.dismissal.note}
        </span>
        {!bill.dismissal.bulk && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onReopen(bill)}>
            Reopen
          </Button>
        )}
      </div>
    );
  }
  if (bill.billClass === AnnualAuditCutoffBillClass.AfterYearEnd) {
    return <span className="text-xs text-muted-foreground">No action needed</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" disabled={busy} onClick={() => onAccrue(bill)}>
        Accrue in {year}
      </Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => onDismiss(bill)}>
        Dismiss
      </Button>
      {bill.belowMateriality && (
        <Badge variant="secondary" className="text-xs">
          Below materiality
        </Badge>
      )}
    </div>
  );
}

function BillRow(props: Omit<BillsSectionProps, 'bills'> & { bill: CutoffBill }): ReactElement {
  const { bill } = props;
  const touching = bill.documents.filter(doc => doc.closingYearShare);
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">
        <a
          className="underline"
          href={ROUTES.CHARGES.DETAIL(bill.chargeId)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {bill.documentDate}
        </a>
        <span className="block text-xs text-muted-foreground">
          {bill.direction === 'EXPENSE' ? 'Expense' : 'Income'}
          {bill.documents.length > 1 ? `, ${bill.documents.length} documents` : ''}
        </span>
      </TableCell>
      <TableCell>{bill.counterparty?.name ?? '-'}</TableCell>
      <TableCell className="text-right whitespace-nowrap">
        {bill.totalAmount.formatted}
        <span className="block text-xs text-muted-foreground">net {bill.netAmount.formatted}</span>
      </TableCell>
      <TableCell className="text-xs space-y-1">
        {touching.length > 0
          ? touching.map(doc => (
              <div key={doc.documentId}>
                <Badge variant="secondary">{doc.servicePeriodHint}</Badge>
                <span className="block text-muted-foreground">{doc.calculation}</span>
              </div>
            ))
          : bill.documents
              .filter(doc => doc.servicePeriodHint)
              .slice(0, 1)
              .map(doc => (
                <Badge key={doc.documentId} variant="secondary">
                  {doc.servicePeriodHint}
                </Badge>
              ))}
        {bill.proposal?.closingYearShare && (
          <span className="block font-medium">
            {props.year} share: {bill.proposal.closingYearShare.formatted}
          </span>
        )}
        {bill.proposal?.needsAmount && (
          <span className="block font-medium">
            Several periods: confirm the {props.year} amount
          </span>
        )}
        <span className="block text-muted-foreground">{bill.description}</span>
      </TableCell>
      <TableCell>
        <BillReview {...props} />
      </TableCell>
    </TableRow>
  );
}

/** The bills after year end, grouped by what their stated periods say. */
export function BillsSection(props: BillsSectionProps): ReactElement {
  const [showAfterYearEnd, setShowAfterYearEnd] = useState(false);
  return (
    <div className="space-y-4">
      {CLASS_ORDER.map(billClass => {
        const bills = props.bills.filter(bill => bill.billClass === billClass);
        if (!bills.length) return null;
        const collapsible = billClass === AnnualAuditCutoffBillClass.AfterYearEnd;
        const open = !collapsible || showAfterYearEnd;
        return (
          <div key={billClass} className="space-y-1">
            <button
              type="button"
              className="flex items-center gap-1 text-xs font-semibold"
              disabled={!collapsible}
              onClick={() => setShowAfterYearEnd(previous => !previous)}
            >
              {collapsible &&
                (open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />)}
              {CLASS_TITLES[billClass](props.year)} ({bills.length})
            </button>
            {open && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Counterparty</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Service period / description</TableHead>
                    <TableHead>Review</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bills.map(bill => (
                    <BillRow key={bill.id} {...props} bill={bill} />
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        );
      })}
    </div>
  );
}
