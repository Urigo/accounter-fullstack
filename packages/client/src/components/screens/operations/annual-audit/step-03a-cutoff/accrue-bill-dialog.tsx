import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  AnnualAuditCutoffBillClass,
  type AnnualAuditCutoffQuery,
} from '../../../../../gql/graphql.js';
import { Button } from '../../../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog.js';
import { Input } from '../../../../ui/input.js';
import { Label } from '../../../../ui/label.js';
import { accrualAccountLabel, accrualRefusal, parseClosingYearShare } from './cutoff-proposal.js';

export type CutoffBill = AnnualAuditCutoffQuery['annualAuditCutoff']['bills'][number];

/**
 * Shows the spread proposed for a bill after year end and asks the user to confirm it. Nothing is
 * changed until the user confirms.
 *
 * - A bill whose documents state a closing-year period carries the server's proposal: the share by
 *   days, with its calculation. The user only confirms it.
 * - A bill with no stated period has no proposal: the user enters the closing-year share, or leaves
 *   it empty for the whole bill. A charge of several documents can only be accrued whole.
 * - A refusal (a locked year, or a batch only part of which belongs to the year) shows instead of
 *   the confirm button.
 */
export function AccrueBillDialog({
  bill,
  year,
  ledgerLock,
  saving,
  onOpenChange,
  onConfirm,
}: {
  bill: CutoffBill | null;
  year: number;
  ledgerLock: string | null;
  saving: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (bill: CutoffBill, closingYearShare: number | null) => void;
}): ReactElement {
  const [rawShare, setRawShare] = useState('');
  useEffect(() => {
    setRawShare('');
  }, [bill?.id]);

  const proposal = bill?.proposal ?? null;
  const manual = !!bill && bill.billClass !== AnnualAuditCutoffBillClass.ClosingYear;
  const severalDocuments = (bill?.documents.length ?? 0) > 1;
  const parsed = useMemo(
    () =>
      bill && manual && !severalDocuments
        ? parseClosingYearShare(rawShare, bill.netAmount.raw)
        : { share: null },
    [bill, manual, rawShare, severalDocuments],
  );
  const refusal = bill ? accrualRefusal(bill, year, ledgerLock) : null;
  const otherYears = bill?.spreadYears.filter(date => !date.startsWith(`${year}-`)) ?? [];
  const touching = bill?.documents.filter(doc => doc.closingYearShare) ?? [];

  const confirm = () => {
    if (!bill) return;
    if (proposal) {
      onConfirm(bill, proposal.wholeCharge ? null : Math.abs(proposal.closingYearShare.raw));
    } else {
      onConfirm(bill, parsed.share);
    }
  };

  return (
    <Dialog open={!!bill} onOpenChange={onOpenChange}>
      <DialogContent>
        {bill && (
          <>
            <DialogHeader>
              <DialogTitle>Accrue in {year}</DialogTitle>
              <DialogDescription asChild>
                <div className="space-y-2">
                  <p>
                    {bill.counterparty?.name ?? 'An unknown counterparty'}, dated{' '}
                    {bill.documentDate}. Under the accrual basis a service of {year} belongs to{' '}
                    {year}, whatever the document date.
                  </p>
                  {proposal && (
                    <div className="space-y-1">
                      <p>The documents state a period in {year}:</p>
                      <ul className="list-disc pl-5 text-xs">
                        {touching.map(doc => (
                          <li key={doc.documentId}>
                            {doc.documentDate}: {doc.servicePeriodHint} - {doc.calculation}
                          </li>
                        ))}
                      </ul>
                      <p className="font-medium">
                        Proposed {year} share: {proposal.closingYearShare.formatted}
                        {proposal.wholeCharge ? ' (the whole charge)' : ''}
                        {proposal.localShare &&
                        proposal.localShare.formatted !== proposal.closingYearShare.formatted
                          ? ` (${proposal.localShare.formatted})`
                          : ''}
                      </p>
                    </div>
                  )}
                  {!refusal && (
                    <p>
                      On confirmation the charge&apos;s years of relevance name {year}, and the
                      ledger is regenerated: it books the {year} share on 31/12/{year} through{' '}
                      <span className="font-medium">{accrualAccountLabel(bill.direction)}</span> and
                      releases it on the document date.
                    </p>
                  )}
                  {otherYears.length > 0 && !refusal && (
                    <p className="text-orange-700">
                      This replaces the charge&apos;s current spread ({otherYears.join(', ')}).
                    </p>
                  )}
                  {refusal && <p className="text-red-700">{refusal}</p>}
                </div>
              </DialogDescription>
            </DialogHeader>
            {manual && !refusal && (
              <div className="space-y-1">
                <Label htmlFor="cutoff-share">
                  {year} share, net of VAT ({bill.netAmount.formatted} in all)
                </Label>
                <Input
                  id="cutoff-share"
                  inputMode="decimal"
                  value={rawShare}
                  disabled={severalDocuments}
                  onChange={event => setRawShare(event.target.value)}
                  placeholder="Empty: the whole bill belongs to the year"
                />
                {parsed.error ? (
                  <p className="text-xs text-red-600">{parsed.error}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {severalDocuments
                      ? 'A charge of several documents can only be accrued whole.'
                      : `For a service only partly in ${year}, enter the ${year} share; the rest stays in the year of the document.`}
                  </p>
                )}
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {refusal ? 'Close' : 'Cancel'}
              </Button>
              {!refusal && (
                <Button disabled={saving || !!parsed.error} onClick={confirm}>
                  {saving ? 'Saving...' : 'Confirm and regenerate ledger'}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
