import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { AnnualAuditCutoffQuery } from '../../../../../gql/graphql.js';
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
import { accrualAccountLabel, parseClosingYearShare } from './cutoff-proposal.js';

export type CutoffBill = AnnualAuditCutoffQuery['annualAuditCutoff']['bills'][number];

/**
 * Shows the spread proposed for a bill after year end and asks the user to confirm it. Nothing is
 * changed until the user confirms.
 */
export function AccrueBillDialog({
  bill,
  year,
  saving,
  onOpenChange,
  onConfirm,
}: {
  bill: CutoffBill | null;
  year: number;
  saving: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (bill: CutoffBill, closingYearShare: number | null) => void;
}): ReactElement {
  const [rawShare, setRawShare] = useState('');
  useEffect(() => {
    setRawShare('');
  }, [bill?.id]);

  const parsed = useMemo(
    () => (bill ? parseClosingYearShare(rawShare, bill.netAmount.raw) : { share: null }),
    [bill, rawShare],
  );
  const otherYears = bill?.spreadYears.filter(date => !date.startsWith(`${year}-`)) ?? [];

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
                    The {bill.direction === 'EXPENSE' ? 'bill' : 'invoice'} of{' '}
                    {bill.counterparty?.name ?? 'an unknown counterparty'} dated {bill.documentDate}{' '}
                    is for a service in {year}. Under the accrual basis it belongs to {year},
                    whatever the document date.
                  </p>
                  <p>
                    Proposed: set the charge&apos;s years of relevance to {year}. When the ledger is
                    regenerated, it books the {year} share on 31/12/{year} through{' '}
                    <span className="font-medium">{accrualAccountLabel(bill.direction)}</span>, and
                    releases it on the document date.
                  </p>
                  {otherYears.length > 0 && (
                    <p className="text-orange-700">
                      This replaces the charge&apos;s current spread ({otherYears.join(', ')}).
                    </p>
                  )}
                </div>
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1">
              <Label htmlFor="cutoff-share">
                {year} share, net of VAT ({bill.netAmount.formatted} in all)
              </Label>
              <Input
                id="cutoff-share"
                inputMode="decimal"
                value={rawShare}
                onChange={event => setRawShare(event.target.value)}
                placeholder="Empty: the whole bill belongs to the year"
              />
              {parsed.error ? (
                <p className="text-xs text-red-600">{parsed.error}</p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  For a service only partly in {year}, enter the {year} share; the rest stays in the
                  year of the document.
                </p>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                disabled={saving || !!parsed.error}
                onClick={() => onConfirm(bill, parsed.share)}
              >
                {saving ? 'Saving...' : 'Confirm and regenerate ledger'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
