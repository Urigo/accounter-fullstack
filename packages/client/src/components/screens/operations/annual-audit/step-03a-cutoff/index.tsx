import { Fragment, useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import { useQuery } from 'urql';
import { useRegenerateLedgerRecords } from '@/hooks/use-regenerate-ledger-records.js';
import { useSetAnnualAuditCutoffReview } from '@/hooks/use-set-annual-audit-cutoff-review.js';
import { useUpdateCharge } from '@/hooks/use-update-charge.js';
import { ROUTES } from '@/router/routes.js';
import {
  AnnualAuditAccrualAccount,
  AnnualAuditCutoffDocument,
  AnnualAuditCutoffReviewKind,
  AnnualAuditStepStatus,
  type AnnualAuditCutoffQuery,
} from '../../../../../gql/graphql.js';
import { Alert, AlertDescription, AlertTitle } from '../../../../ui/alert.js';
import { Badge } from '../../../../ui/badge.js';
import { Button } from '../../../../ui/button.js';
import { CardContent } from '../../../../ui/card.js';
import { Collapsible, CollapsibleContent } from '../../../../ui/collapsible.js';
import { Label } from '../../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table.js';
import { ApprovalControl, gqlStatusToStepStatus } from '../approval-control.js';
import { BaseStepCard, type BaseStepProps, type StepStatus } from '../step-base.js';
import { AccrueBillDialog, type CutoffBill } from './accrue-bill-dialog.js';
import { proposedSpread } from './cutoff-proposal.js';
import { ReviewNoteDialog } from './review-note-dialog.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AnnualAuditCutoff($ownerId: UUID!, $year: Int!, $monthsAfterYearEnd: Int) {
    annualAuditCutoff(ownerId: $ownerId, year: $year, monthsAfterYearEnd: $monthsAfterYearEnd) {
      id
      monthsAfterYearEnd
      windowEnd
      status
      accounts {
        id
        account
        taxCategory {
          id
          name
        }
        closingBalance {
          raw
          formatted
        }
        priorBalance {
          raw
          formatted
        }
        change {
          raw
          formatted
        }
        changeRatio
        flagged
        acknowledgement {
          note
        }
        charges {
          id
          chargeId
          charge {
            id
            userDescription
          }
          closingAmount {
            raw
            formatted
          }
          priorAmount {
            raw
            formatted
          }
        }
      }
      bills {
        id
        chargeId
        documentType
        documentDate
        direction
        counterparty {
          id
          name
        }
        totalAmount {
          raw
          formatted
        }
        netAmount {
          raw
          formatted
        }
        description
        servicePeriodHint
        spreadYears
        accrued
        dismissal {
          note
        }
      }
    }
  }
`;

type CutoffAccount = AnnualAuditCutoffQuery['annualAuditCutoff']['accounts'][number];

/** The cut-off step's id: a letter id between the opening balance (3) and financial charges (4) */
export const CUTOFF_STEP_ID = '3a';

const MONTH_OPTIONS = [1, 2, 3, 4, 6];

export const ACCRUAL_ACCOUNT_LABELS: Record<AnnualAuditAccrualAccount, string> = {
  [AnnualAuditAccrualAccount.ExpensesToPay]: 'Expenses to pay (accrued expenses)',
  [AnnualAuditAccrualAccount.ExpensesInAdvance]: 'Expenses in advance (prepaid)',
  [AnnualAuditAccrualAccount.IncomeToCollect]: 'Income to collect (accrued income)',
  [AnnualAuditAccrualAccount.IncomeInAdvance]: 'Income in advance (deferred income)',
};

function SwingReviewCell({
  account,
  busy,
  onAcknowledge,
  onReopen,
}: {
  account: CutoffAccount;
  busy: boolean;
  onAcknowledge: () => void;
  onReopen: () => void;
}): ReactElement {
  if (!account.flagged) {
    return <span className="text-xs text-muted-foreground">No large swing</span>;
  }
  if (account.acknowledgement) {
    return (
      <div className="flex items-start gap-2">
        <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />
        <span className="text-xs">{account.acknowledgement.note}</span>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onReopen}>
          Reopen
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <AlertTriangle className="h-4 w-4 text-orange-600" />
      <Button variant="outline" size="sm" disabled={busy} onClick={onAcknowledge}>
        Acknowledge
      </Button>
    </div>
  );
}

interface Step03aProps extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

export function Step03aCutoff(props: Step03aProps): ReactElement {
  const { adminBusinessId, id, onStatusChange, year, manualData } = props;
  const [isExpanded, setIsExpanded] = useState(false);
  const [months, setMonths] = useState(2);
  const [overriddenStatus, setOverriddenStatus] = useState<StepStatus | undefined>(undefined);
  const [openAccounts, setOpenAccounts] = useState<ReadonlySet<string>>(() => new Set());
  const [accruing, setAccruing] = useState<CutoffBill | null>(null);
  const [dismissing, setDismissing] = useState<CutoffBill | null>(null);
  const [acknowledging, setAcknowledging] = useState<CutoffAccount | null>(null);

  const [{ data, fetching, error }, refetch] = useQuery({
    query: AnnualAuditCutoffDocument,
    variables: { ownerId: adminBusinessId!, year, monthsAfterYearEnd: months },
    pause: !adminBusinessId,
  });
  const refetchCutoff = useCallback(() => refetch({ requestPolicy: 'network-only' }), [refetch]);

  const { fetching: updatingCharge, updateCharge } = useUpdateCharge();
  const { fetching: regenerating, regenerateLedgerRecords } = useRegenerateLedgerRecords();
  const { fetching: savingReview, setCutoffReview } = useSetAnnualAuditCutoffReview();

  const persistedStepRecord = useMemo(
    () => (Array.isArray(manualData) ? manualData.find(r => r.stepId === id) : undefined),
    [manualData, id],
  );
  useEffect(() => {
    if (persistedStepRecord?.status) {
      setOverriddenStatus(gqlStatusToStepStatus(persistedStepRecord.status));
    }
  }, [persistedStepRecord?.status]);

  const cutoff = data?.annualAuditCutoff;
  const status: StepStatus = useMemo(() => {
    if (!adminBusinessId || error) return 'blocked';
    if (fetching && !cutoff) return 'loading';
    if (!cutoff) return 'pending';
    return gqlStatusToStepStatus(cutoff.status);
  }, [adminBusinessId, cutoff, error, fetching]);

  const finalStatus = overriddenStatus ?? status;
  useEffect(() => {
    onStatusChange?.(id, finalStatus);
  }, [finalStatus, onStatusChange, id]);

  const openBills = cutoff?.bills.filter(bill => !bill.accrued && !bill.dismissal).length ?? 0;
  const openSwings =
    cutoff?.accounts.filter(account => account.flagged && !account.acknowledgement).length ?? 0;

  const toggleAccount = useCallback((accountId: string) => {
    setOpenAccounts(previous => {
      const next = new Set(previous);
      if (next.has(accountId)) next.delete(accountId);
      else next.add(accountId);
      return next;
    });
  }, []);

  const onAccrue = useCallback(
    async (bill: CutoffBill, closingYearShare: number | null) => {
      const charge = await updateCharge({
        chargeId: bill.chargeId,
        fields: { yearsOfRelevance: proposedSpread(year, closingYearShare) },
      });
      if (!charge) return;
      setAccruing(null);
      await regenerateLedgerRecords([bill.chargeId]);
      await refetchCutoff();
    },
    [refetchCutoff, regenerateLedgerRecords, updateCharge, year],
  );

  const saveReview = useCallback(
    async (kind: AnnualAuditCutoffReviewKind, key: string, note: string | null) => {
      if (!adminBusinessId) return false;
      const result = await setCutoffReview({
        input: { ownerId: adminBusinessId, year, kind, key, note, clear: note === null },
      });
      if (result) await refetchCutoff();
      return !!result;
    },
    [adminBusinessId, refetchCutoff, setCutoffReview, year],
  );

  const busy = updatingCharge || regenerating || savingReview;

  return (
    <BaseStepCard
      {...props}
      status={finalStatus}
      statusIndicator={
        fetching ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : overriddenStatus && overriddenStatus !== status ? (
          <Badge variant="outline" className="text-xs border-blue-200 text-blue-700">
            Manual override
          </Badge>
        ) : cutoff && (openBills || openSwings) ? (
          <Badge variant="outline" className="text-xs">
            {openBills} bills, {openSwings} swings to review
          </Badge>
        ) : undefined
      }
      isExpanded={isExpanded}
      onToggleExpanded={() => setIsExpanded(previous => !previous)}
    >
      {adminBusinessId && (
        <Collapsible open={isExpanded}>
          <CollapsibleContent>
            <CardContent className="pt-0 border-t space-y-6">
              {error && (
                <Alert variant="destructive" className="mt-3">
                  <AlertTitle>Could not load the cut-off data</AlertTitle>
                  <AlertDescription>{error.message}</AlertDescription>
                </Alert>
              )}
              {cutoff?.status === AnnualAuditStepStatus.Blocked && (
                <Alert variant="destructive" className="mt-3">
                  <AlertTitle>Accrual accounts are not set</AlertTitle>
                  <AlertDescription>
                    Set the four cross-year tax categories in the admin context before reviewing the
                    cut-off.
                  </AlertDescription>
                </Alert>
              )}
              <p className="mt-3 text-xs text-muted-foreground">
                Accrual basis: an expense or an income belongs to the period in which the service
                was received or given, whatever the document date. A bill dated after year end for a
                service in {year} is accrued in {year}; a payment in advance for a later period is a
                prepaid expense, or deferred income.
              </p>

              {/* (c) The four accounts, year on year */}
              <section className="space-y-2">
                <h4 className="text-sm font-semibold">Accrual accounts, year on year</h4>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Account</TableHead>
                      <TableHead className="text-right">31/12/{year - 1}</TableHead>
                      <TableHead className="text-right">31/12/{year}</TableHead>
                      <TableHead className="text-right">Change</TableHead>
                      <TableHead>Review</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {cutoff?.accounts.map(account => {
                      const open = openAccounts.has(account.id);
                      return (
                        <Fragment key={account.id}>
                          <TableRow>
                            <TableCell>
                              <button
                                type="button"
                                className="flex items-center gap-1 text-left"
                                onClick={() => toggleAccount(account.id)}
                                aria-label={`${open ? 'Hide' : 'Show'} the charges behind ${ACCRUAL_ACCOUNT_LABELS[account.account]}`}
                              >
                                {open ? (
                                  <ChevronDown className="h-4 w-4 shrink-0" />
                                ) : (
                                  <ChevronRight className="h-4 w-4 shrink-0" />
                                )}
                                <span>
                                  {ACCRUAL_ACCOUNT_LABELS[account.account]}
                                  <span className="block text-xs text-muted-foreground">
                                    {account.taxCategory?.name ?? 'Not set'}
                                  </span>
                                </span>
                              </button>
                            </TableCell>
                            <TableCell className="text-right">
                              {account.priorBalance.formatted}
                            </TableCell>
                            <TableCell className="text-right">
                              {account.closingBalance.formatted}
                            </TableCell>
                            <TableCell className="text-right">
                              {account.change.formatted}
                              {account.changeRatio != null && (
                                <span className="block text-xs text-muted-foreground">
                                  {(account.changeRatio * 100).toFixed(0)}%
                                </span>
                              )}
                            </TableCell>
                            <TableCell>
                              <SwingReviewCell
                                account={account}
                                busy={busy}
                                onAcknowledge={() => setAcknowledging(account)}
                                onReopen={() =>
                                  saveReview(
                                    AnnualAuditCutoffReviewKind.Swing,
                                    account.account,
                                    null,
                                  )
                                }
                              />
                            </TableCell>
                          </TableRow>
                          {open && (
                            <TableRow>
                              <TableCell colSpan={5} className="bg-muted/40">
                                {account.charges.length === 0 ? (
                                  <span className="text-xs text-muted-foreground">
                                    No charges at either year end
                                  </span>
                                ) : (
                                  <Table>
                                    <TableBody>
                                      {account.charges.map(charge => (
                                        <TableRow key={charge.id}>
                                          <TableCell>
                                            <a
                                              className="underline"
                                              href={ROUTES.CHARGES.DETAIL(charge.chargeId)}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                            >
                                              {charge.charge?.userDescription || charge.chargeId}
                                            </a>
                                          </TableCell>
                                          <TableCell className="text-right">
                                            {charge.priorAmount.formatted}
                                          </TableCell>
                                          <TableCell className="text-right">
                                            {charge.closingAmount.formatted}
                                          </TableCell>
                                        </TableRow>
                                      ))}
                                    </TableBody>
                                  </Table>
                                )}
                              </TableCell>
                            </TableRow>
                          )}
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </section>

              {/* (a) Bills after year end */}
              <section className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">
                    Bills dated after year end (to {cutoff?.windowEnd ?? '...'})
                  </h4>
                  <div className="flex items-center gap-2">
                    <Label className="text-xs text-muted-foreground">Months after year end</Label>
                    <Select
                      value={String(months)}
                      onValueChange={value => setMonths(Number(value))}
                    >
                      <SelectTrigger className="h-8 w-20 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MONTH_OPTIONS.map(option => (
                          <SelectItem key={option} value={String(option)} className="text-xs">
                            {option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {cutoff && cutoff.bills.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No expense or income documents dated in the window.
                  </p>
                ) : (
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
                      {cutoff?.bills.map(bill => (
                        <TableRow key={bill.id}>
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
                            </span>
                          </TableCell>
                          <TableCell>{bill.counterparty?.name ?? '-'}</TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            {bill.totalAmount.formatted}
                            <span className="block text-xs text-muted-foreground">
                              net {bill.netAmount.formatted}
                            </span>
                          </TableCell>
                          <TableCell className="text-xs">
                            {bill.servicePeriodHint && (
                              <Badge variant="secondary" className="mb-1">
                                {bill.servicePeriodHint}
                              </Badge>
                            )}
                            <span className="block text-muted-foreground">{bill.description}</span>
                          </TableCell>
                          <TableCell>
                            {bill.accrued ? (
                              <div className="flex items-center gap-1 text-xs">
                                <CheckCircle2 className="h-4 w-4 text-green-600" />
                                Accrued in {year}
                              </div>
                            ) : bill.dismissal ? (
                              <div className="flex items-start gap-2 text-xs">
                                <span>Dismissed: {bill.dismissal.note}</span>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() =>
                                    saveReview(
                                      AnnualAuditCutoffReviewKind.Bill,
                                      bill.chargeId,
                                      null,
                                    )
                                  }
                                >
                                  Reopen
                                </Button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                <Button size="sm" disabled={busy} onClick={() => setAccruing(bill)}>
                                  Accrue in {year}
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => setDismissing(bill)}
                                >
                                  Dismiss
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </section>
            </CardContent>

            <div className="px-6 pb-4 pt-2 border-t">
              <ApprovalControl
                ownerId={adminBusinessId}
                year={year}
                stepId={id}
                initialStatus={persistedStepRecord?.status as AnnualAuditStepStatus | undefined}
                initialNotes={persistedStepRecord?.notes ?? null}
                onSaved={saved => setOverriddenStatus(saved)}
              />
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}

      <AccrueBillDialog
        bill={accruing}
        year={year}
        saving={updatingCharge || regenerating}
        onOpenChange={open => !open && setAccruing(null)}
        onConfirm={onAccrue}
      />
      <ReviewNoteDialog
        open={!!dismissing}
        onOpenChange={open => !open && setDismissing(null)}
        title="Dismiss the bill"
        description={`The bill of ${dismissing?.counterparty?.name ?? 'an unknown counterparty'} dated ${dismissing?.documentDate ?? ''} does not belong to ${year}. Say why, for the audit file.`}
        confirmLabel="Dismiss"
        saving={savingReview}
        onConfirm={async note => {
          if (
            dismissing &&
            (await saveReview(AnnualAuditCutoffReviewKind.Bill, dismissing.chargeId, note))
          ) {
            setDismissing(null);
          }
        }}
      />
      <ReviewNoteDialog
        open={!!acknowledging}
        onOpenChange={open => !open && setAcknowledging(null)}
        title="Acknowledge the swing"
        description={
          acknowledging
            ? `${ACCRUAL_ACCOUNT_LABELS[acknowledging.account]} moved from ${acknowledging.priorBalance.formatted} to ${acknowledging.closingBalance.formatted}. Explain the change; the acknowledgement lapses if either balance changes.`
            : ''
        }
        confirmLabel="Acknowledge"
        saving={savingReview}
        onConfirm={async note => {
          if (
            acknowledging &&
            (await saveReview(AnnualAuditCutoffReviewKind.Swing, acknowledging.account, note))
          ) {
            setAcknowledging(null);
          }
        }}
      />
    </BaseStepCard>
  );
}
