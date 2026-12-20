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
import { accrualAccountLabel, accrualRefusal, parseClosingYearShare } from './cutoff-proposal.js';

export type CutoffBill = AnnualAuditCutoffQuery['annualAuditCutoff']['bills'][number];

const ORDER_LABELS: Record<string, string> = {
  DAY_FIRST: 'day first',
  MONTH_FIRST: 'month first',
};

/**
 * Shows the spread proposed for a bill after year end and asks the user to confirm it. Nothing is
 * changed until the user confirms.
 *
 * - The documents state one period per document: the server proposes the share by days, with its
 *   calculation. The user only confirms it.
 * - A numeric range reads both day first and month first: the user picks the reading, each shown
 *   with its share. Nothing is prorated on a guess.
 * - The documents state several periods, or none: the user enters the closing-year amount (with no
 *   period, empty means the whole bill). A charge of several documents can only be accrued whole.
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
  const [choice, setChoice] = useState<number | null>(null);
  useEffect(() => {
    setRawShare('');
    setChoice(null);
  }, [bill?.id]);

  const proposal = bill?.proposal ?? null;
  const choices = proposal?.choices ?? [];
  const fixedShare = proposal?.closingYearShare ?? null;
  // the user types the amount: no period stated, or several
  const typed = !!bill && !fixedShare && !choices.length;
  const severalDocuments = (bill?.documents.length ?? 0) > 1;
  const parsed = useMemo(() => {
    if (!bill || !typed || severalDocuments) return { share: null };
    const result = parseClosingYearShare(rawShare, bill.netAmount.raw);
    if (proposal?.needsAmount && !rawShare.trim()) {
      return { share: null, error: `Enter the ${year} amount the periods above put in the year` };
    }
    return result;
  }, [bill, typed, rawShare, severalDocuments, proposal?.needsAmount, year]);
  const refusal = bill ? accrualRefusal(bill, year, ledgerLock) : null;
  const otherYears = bill?.spreadYears.filter(date => !date.startsWith(`${year}-`)) ?? [];
  const stating =
    bill?.documents.filter(
      doc => doc.periods.length || doc.ambiguousPeriods.length || doc.unreadablePeriods.length,
    ) ?? [];

  const chosenShare = (index: number) => {
    const picked = choices[index];
    if (!bill || !picked) return null;
    return Math.abs(picked.closingYearShare.raw - bill.netAmount.raw) < 0.005
      ? null
      : Math.abs(picked.closingYearShare.raw);
  };

  const confirm = () => {
    if (!bill) return;
    if (choices.length) {
      if (choice !== null) onConfirm(bill, chosenShare(choice));
    } else if (fixedShare && proposal) {
      onConfirm(bill, proposal.wholeCharge ? null : Math.abs(fixedShare.raw));
    } else {
      onConfirm(bill, parsed.share);
    }
  };
  const cannotConfirm = saving || !!parsed.error || (choices.length > 0 && choice === null);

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
                  {stating.length > 0 && (
                    <ul className="list-disc pl-5 text-xs">
                      {stating.map(doc => (
                        <li key={doc.documentId}>
                          {doc.documentDate}: {doc.servicePeriodHint}
                          {doc.calculation ? ` - ${doc.calculation}` : ''}
                          {doc.periodState === 'SEVERAL' &&
                            ` (several periods: ${doc.periods
                              .map(
                                p =>
                                  `${p.start} to ${p.end}, ${p.closingYearDays}/${p.periodDays} days in ${year}`,
                              )
                              .join('; ')})`}
                        </li>
                      ))}
                    </ul>
                  )}
                  {fixedShare && proposal && (
                    <p className="font-medium">
                      Proposed {year} share: {fixedShare.formatted}
                      {proposal.wholeCharge ? ' (the whole charge)' : ''}
                      {proposal.localShare && proposal.localShare.formatted !== fixedShare.formatted
                        ? ` (${proposal.localShare.formatted})`
                        : ''}
                    </p>
                  )}
                  {choices.length > 0 && (
                    <p>
                      The dates can be read day first or month first, and the readings put a
                      different share in {year}. Pick the one the document means:
                    </p>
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
            {choices.length > 0 && !refusal && (
              <div className="space-y-1" role="radiogroup" aria-label="Reading of the dates">
                {choices.map((option, index) => (
                  <label key={index} className="flex items-start gap-2 text-sm">
                    <input
                      type="radio"
                      name="cutoff-reading"
                      checked={choice === index}
                      onChange={() => setChoice(index)}
                    />
                    <span>
                      {option.period.start} to {option.period.end} (
                      {ORDER_LABELS[option.period.order ?? ''] ?? 'as written'}):{' '}
                      {option.closingYearShare.formatted}
                      <span className="block text-xs text-muted-foreground">
                        {option.calculation}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {typed && !refusal && (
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
                  placeholder={
                    proposal?.needsAmount
                      ? `The ${year} amount`
                      : 'Empty: the whole bill belongs to the year'
                  }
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
                <Button disabled={cannotConfirm} onClick={confirm}>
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
