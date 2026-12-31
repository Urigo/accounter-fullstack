import { useContext, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { format, parseISO } from 'date-fns';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  CircleCheckBig,
  ExternalLink,
  Info,
  MinusCircle,
  Unplug,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router';
import { ManualAutomationStep, ManualAutomationStepState } from '../../gql/graphql.js';
import { useIgnoreBusinessAddressSuggestion } from '../../hooks/use-ignore-business-address-suggestion.js';
import { useRunManualAutomations } from '../../hooks/use-run-manual-automations.js';
import { useUpdateBusiness } from '../../hooks/use-update-business.js';
import { ltr, t, tc } from '../../i18n/index.js';
import { serverText } from '../../i18n/server-text.js';
import { UserContext } from '../../providers/index.js';
import { ROUTES } from '../../router/routes.js';
import { ConfirmationModal } from '../common/modals/confirmation-modal.js';
import { Tooltip } from '../common/tooltip.js';
import { PageLayout } from '../layout/page-layout.js';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';
import { Badge } from '../ui/badge.js';
import { Button } from '../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card.js';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '../ui/empty.js';
import { Spinner } from '../ui/spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.js';
import { canRunManualAutomations } from './manual-automations-access.js';
import {
  groupAutomationEvents,
  summarizeAutomationEvents,
  type AssignedCounterparty,
  type AutomationStepView,
  type BusinessDetailsOverride,
  type DeelCharge,
  type FilledBusinessDetails,
  type FilledDebitDate,
  type FlaggedFee,
  type ManualAutomationsRunEvent,
  type MergedCharges,
  type OwnTransferCounterparty,
} from './manual-automations-events.js';

/** Renders a date-only (`YYYY-MM-DD`) or ISO date-time value; date-only values stay local. */
function formatDate(value: string | Date | null | undefined): string {
  if (!value) {
    return '';
  }
  return format(typeof value === 'string' ? parseISO(value) : value, 'dd/MM/yy');
}

function ChargeLink({
  chargeId,
  children,
}: {
  chargeId: string;
  children: ReactNode;
}): ReactElement {
  return (
    <Link
      to={ROUTES.CHARGES.DETAIL(chargeId)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-hc-accent-fg hover:underline"
    >
      {children}
      <ExternalLink className="size-3 shrink-0" />
    </Link>
  );
}

function StepStateIcon({ state }: { state: AutomationStepView['state'] }): ReactElement {
  switch (state) {
    case ManualAutomationStepState.Running:
      return <Spinner className="size-5" />;
    case ManualAutomationStepState.Succeeded:
      return <CheckCircle2 className="size-5 text-green-600" aria-label={t('Succeeded')} />;
    case ManualAutomationStepState.CompletedWithErrors:
      return (
        <AlertTriangle className="size-5 text-amber-500" aria-label={t('Completed with errors')} />
      );
    case ManualAutomationStepState.Failed:
      return <XCircle className="size-5 text-destructive" aria-label={t('Failed')} />;
    case ManualAutomationStepState.Skipped:
      return <MinusCircle className="size-5 text-muted-foreground" aria-label={t('Skipped')} />;
    case ManualAutomationStepState.NotConfigured:
      return <Unplug className="size-5 text-muted-foreground" aria-label={t('Not configured')} />;
    default:
      return <Circle className="size-5 text-muted-foreground" aria-label={t('Pending')} />;
  }
}

function StepCard({
  title,
  step,
  itemsCount,
  notConfiguredHint,
  children,
}: {
  title: string;
  step: AutomationStepView;
  itemsCount: number;
  /** Shown when the step did not run because its integration is not set up */
  notConfiguredHint?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const isDone =
    step.state === ManualAutomationStepState.Succeeded ||
    step.state === ManualAutomationStepState.CompletedWithErrors;

  let placeholder: ReactNode = null;
  if (step.state === 'PENDING') {
    placeholder = t('Waiting for previous steps');
  } else if (step.state === ManualAutomationStepState.Skipped) {
    placeholder = t('Skipped, because a previous step failed');
  } else if (step.state === ManualAutomationStepState.NotConfigured) {
    placeholder = notConfiguredHint ?? t('Not configured for this business');
  } else if (itemsCount === 0 && isDone) {
    placeholder = t('Nothing to update');
  } else if (itemsCount === 0 && step.state === ManualAutomationStepState.Running) {
    placeholder = t('Running…');
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center gap-2 space-y-0">
        <StepStateIcon state={step.state} />
        <CardTitle className="text-base">{title}</CardTitle>
        {(itemsCount > 0 || isDone) && <Badge variant="secondary">{itemsCount}</Badge>}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {step.errors.length > 0 && (
          <Alert variant="destructive">
            <AlertTitle>
              {step.state === ManualAutomationStepState.Failed
                ? t('Step failed')
                : t('Some items failed')}
            </AlertTitle>
            <AlertDescription>
              <ul className="list-disc ps-4">
                {step.errors.map(error => (
                  <li key={error} className="whitespace-pre-wrap">
                    {serverText(error)}
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
        {step.notes.length > 0 && (
          <Alert>
            <Info className="size-4" />
            <AlertTitle>{t('Notes')}</AlertTitle>
            <AlertDescription>
              <ul className="list-disc ps-4">
                {step.notes.map(note => (
                  <li key={note} className="whitespace-pre-wrap">
                    {serverText(note)}
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
        {placeholder ? (
          <div className="text-sm text-muted-foreground">{placeholder}</div>
        ) : (
          itemsCount > 0 && children
        )}
      </CardContent>
    </Card>
  );
}

function MergedChargesTable({
  merges,
  referenceHeader = t('Reference'),
}: {
  merges: MergedCharges[];
  referenceHeader?: string;
}): ReactElement {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{referenceHeader}</TableHead>
          <TableHead>{t('Charge')}</TableHead>
          <TableHead>{t('Date')}</TableHead>
          <TableHead>{t('Amount')}</TableHead>
          <TableHead>{t('Merged in')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {merges.map(({ reference, baseCharge, mergedCharges }) => (
          <TableRow key={baseCharge.id}>
            <TableCell className="font-mono">{reference}</TableCell>
            <TableCell>
              <ChargeLink chargeId={baseCharge.id}>
                {baseCharge.counterparty?.name ?? baseCharge.userDescription ?? t('Charge')}
              </ChargeLink>
              {baseCharge.counterparty?.name && baseCharge.userDescription && (
                <div className="text-xs text-muted-foreground">{baseCharge.userDescription}</div>
              )}
            </TableCell>
            <TableCell>{formatDate(baseCharge.minEventDate)}</TableCell>
            <TableCell>
              <bdi dir="ltr">{baseCharge.totalAmount?.formatted}</bdi>
            </TableCell>
            <TableCell>
              <Tooltip
                content={
                  <ul>
                    {mergedCharges.map(charge => (
                      <li key={charge.id}>
                        {[
                          formatDate(charge.date),
                          charge.amount && ltr(charge.amount.formatted),
                          charge.description,
                        ]
                          .filter(Boolean)
                          .join(' · ') || charge.id}
                      </li>
                    ))}
                  </ul>
                }
              >
                <Badge variant="outline" className="cursor-default">
                  +{mergedCharges.length}
                </Badge>
              </Tooltip>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function DeelChargesTable({ charges }: { charges: DeelCharge[] }): ReactElement {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Charge')}</TableHead>
          <TableHead>{t('Date')}</TableHead>
          <TableHead>{t('Amount')}</TableHead>
          <TableHead>{t('Invoices')}</TableHead>
          <TableHead>{t('Change')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {charges.map(({ charge, isNew, invoiceCount }) => (
          <TableRow key={charge.id}>
            <TableCell>
              <ChargeLink chargeId={charge.id}>
                {charge.counterparty?.name ?? charge.userDescription ?? t('Charge')}
              </ChargeLink>
              {charge.counterparty?.name && charge.userDescription && (
                <div className="text-xs text-muted-foreground">{charge.userDescription}</div>
              )}
            </TableCell>
            <TableCell>{formatDate(charge.minDocumentsDate)}</TableCell>
            <TableCell>
              <bdi dir="ltr">{charge.totalAmount?.formatted}</bdi>
            </TableCell>
            <TableCell>{invoiceCount}</TableCell>
            <TableCell>
              <Badge variant={isNew ? 'default' : 'outline'}>
                {isNew ? t('New') : t('Updated')}
              </Badge>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const MATCH_REASON_LABELS: Record<AssignedCounterparty['reason'], string> = {
  ACCOUNT_HISTORY: t('Same beneficiary account as an earlier transfer'),
  SAVED_BENEFICIARY: t('Saved beneficiary set to this business'),
  SAVED_BENEFICIARY_HISTORY: t('Same saved beneficiary as an earlier transfer'),
  NAME_HISTORY: t('Same beneficiary name as an earlier transfer'),
  NAME: t('Business name'),
  PHRASE: t('Business suggestion phrase'),
};

function AssignedCounterpartiesTable({ rows }: { rows: AssignedCounterparty[] }): ReactElement {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Date')}</TableHead>
          <TableHead>{t('Amount')}</TableHead>
          <TableHead>{t('Beneficiary')}</TableHead>
          <TableHead>{t('Counterparty')}</TableHead>
          <TableHead>{t('Matched by')}</TableHead>
          <TableHead>{t('Charge')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(row => (
          <TableRow key={row.transaction.id}>
            <TableCell>{formatDate(row.transaction.eventDate)}</TableCell>
            <TableCell>
              <bdi dir="ltr">{row.transaction.amount.formatted}</bdi>
            </TableCell>
            <TableCell className="max-w-80 truncate" title={row.beneficiaryName}>
              {row.beneficiaryName}
            </TableCell>
            <TableCell>{row.counterparty.name}</TableCell>
            <TableCell>{MATCH_REASON_LABELS[row.reason]}</TableCell>
            <TableCell>
              <ChargeLink chargeId={row.transaction.chargeId}>{tc('action', 'Open')}</ChargeLink>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function FilledBusinessDetailsTable({ rows }: { rows: FilledBusinessDetails[] }): ReactElement {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Business')}</TableHead>
          <TableHead>{t('Address')}</TableHead>
          <TableHead>{t('Country')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(row => (
          <TableRow key={row.business.id}>
            <TableCell>{row.business.name}</TableCell>
            <TableCell>
              {[row.address, [row.zipCode, row.city].filter(Boolean).join(' ')]
                .filter(Boolean)
                .join(', ')}
            </TableCell>
            <TableCell>{row.country}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

type AddressDetails = BusinessDetailsOverride['current'];

/** "Street 1, 12345 City · USA", leaving out the parts it lacks. */
function formatAddressDetails(details: AddressDetails): string {
  const line = [details.address, [details.zipCode, details.city].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');
  return [line, details.country].filter(Boolean).join(' · ') || '—';
}

type ReviewState = 'applying' | 'applied' | 'ignoring' | 'ignored' | 'failed';

function BusinessDetailsOverridesTable({
  rows,
  onApply,
  onIgnore,
}: {
  rows: BusinessDetailsOverride[];
  /** Writes the bank's details over the business's own; resolves to whether it worked */
  onApply?: (row: BusinessDetailsOverride) => Promise<boolean>;
  /** Stops offering this bank address for the business; resolves to whether it worked */
  onIgnore?: (row: BusinessDetailsOverride) => Promise<boolean>;
}): ReactElement {
  const [states, setStates] = useState<Record<string, ReviewState>>({});
  const act = async (
    row: BusinessDetailsOverride,
    action: ((row: BusinessDetailsOverride) => Promise<boolean>) | undefined,
    pending: ReviewState,
    done: ReviewState,
  ) => {
    if (!action) return;
    setStates(current => ({ ...current, [row.business.id]: pending }));
    const ok = await action(row).catch(() => false);
    setStates(current => ({ ...current, [row.business.id]: ok ? done : 'failed' }));
  };

  return (
    // Fixed columns that wrap their text, so long addresses never push the table sideways
    <Table className="table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead className="w-[18%]">{t('Business')}</TableHead>
          <TableHead className="w-[32%]">{t('Now')}</TableHead>
          <TableHead className="w-[32%]">{t('From the bank')}</TableHead>
          <TableHead className="w-[18%]" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(row => {
          const state = states[row.business.id];
          const busy = state === 'applying' || state === 'ignoring';
          return (
            <TableRow key={row.business.id}>
              <TableCell className="align-top break-words whitespace-normal">
                {row.business.name}
              </TableCell>
              <TableCell className="align-top break-words whitespace-normal text-muted-foreground">
                {formatAddressDetails(row.current)}
              </TableCell>
              <TableCell className="align-top break-words whitespace-normal">
                {formatAddressDetails(row.proposed)}
              </TableCell>
              <TableCell className="align-top whitespace-normal">
                {state === 'applied' || state === 'ignored' ? (
                  <span className="text-sm text-muted-foreground">
                    {state === 'applied' ? t('Replaced') : t('Ignored')}
                  </span>
                ) : (
                  <div className="flex flex-wrap justify-end gap-2">
                    {onApply && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void act(row, onApply, 'applying', 'applied')}
                      >
                        {state === 'applying' && <Spinner />}
                        {state === 'failed' ? t('Retry') : t('Replace')}
                      </Button>
                    )}
                    {onIgnore && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        title={t(
                          "Keep the business's address, and don't offer this bank address again",
                        )}
                        onClick={() => void act(row, onIgnore, 'ignoring', 'ignored')}
                      >
                        {state === 'ignoring' && <Spinner />}
                        {t('Ignore')}
                      </Button>
                    )}
                  </div>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function TransactionsTable({
  rows,
  debitDateHeader,
  showCounterparty = false,
}: {
  rows: (FlaggedFee | FilledDebitDate | OwnTransferCounterparty)[];
  /** Adds a column for the debit date the automations filled in */
  debitDateHeader?: string;
  /** Adds a column for the counterparty the automations set */
  showCounterparty?: boolean;
}): ReactElement {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Date')}</TableHead>
          <TableHead>{t('Account')}</TableHead>
          <TableHead>{t('Amount')}</TableHead>
          <TableHead>{t('Description')}</TableHead>
          {debitDateHeader && <TableHead>{debitDateHeader}</TableHead>}
          {showCounterparty && <TableHead>{t('Counterparty')}</TableHead>}
          <TableHead>{t('Charge')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(row => (
          <TableRow key={row.transaction.id}>
            <TableCell>{formatDate(row.transaction.eventDate)}</TableCell>
            <TableCell>{row.transaction.account.name}</TableCell>
            <TableCell>
              <bdi dir="ltr">{row.transaction.amount.formatted}</bdi>
            </TableCell>
            <TableCell className="max-w-80 truncate" title={row.transaction.sourceDescription}>
              {row.transaction.sourceDescription}
            </TableCell>
            {debitDateHeader && (
              <TableCell>{'debitDate' in row ? formatDate(row.debitDate) : null}</TableCell>
            )}
            {showCounterparty && (
              <TableCell>{'counterparty' in row ? row.counterparty.name : null}</TableCell>
            )}
            <TableCell>
              <ChargeLink chargeId={row.transaction.chargeId}>{tc('action', 'Open')}</ChargeLink>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const PAGE_TITLE = t('Manual Automations');
const PAGE_DESCRIPTION = t(
  'Flag foreign transfer fees, merge charges that share a transaction reference, merge SWIFT fees and bank transfer fees into their transfers, merge Payoneer withdrawals with their bank deposits, merge payments into the invoices they name, set counterparties and business addresses from bank transfer orders, merge invoices into the transfers that name them, fill missing credit card debit dates, gather securities withholding corrections into one charge each, pull Deel documents, and merge bank transfers into the Deel payments they paid',
);

type ManualAutomationsViewProps = {
  /** True from the moment the run starts until its last streamed event arrives. */
  running: boolean;
  /** Events of the current run received so far. */
  events: readonly ManualAutomationsRunEvent[];
  onRun: () => void;
  /** The admin business, whose Admin Config tab is where Deel gets connected */
  adminBusinessId?: string | null;
  /** False when the server would refuse the run; the screen then explains instead of offering it. */
  canRun?: boolean;
  /** Replaces a business's details with the ones its bank transfer order has; resolves to success */
  onApplyBusinessDetails?: (row: BusinessDetailsOverride) => Promise<boolean>;
  /** Stops offering a bank address for a business in later runs; resolves to success */
  onIgnoreBusinessDetails?: (row: BusinessDetailsOverride) => Promise<boolean>;
};

/** The manual automations screen, driven by props, so its states can be rendered without a server. */
export function ManualAutomationsView({
  running,
  events,
  onRun,
  adminBusinessId,
  canRun = true,
  onApplyBusinessDetails,
  onIgnoreBusinessDetails,
}: ManualAutomationsViewProps): ReactElement {
  const {
    steps,
    flaggedFees,
    mergedCharges,
    swiftMerges,
    transferFeeMerges,
    ownTransferMerges,
    ownTransferCounterparties,
    invoicePaymentMerges,
    dividendCorrectionMerges,
    transferDocumentMerges,
    assignedCounterparties,
    filledBusinessDetails,
    businessDetailsOverrides,
    filledDebitDates,
    deelCharges,
    deelPaymentMerges,
  } = useMemo(() => groupAutomationEvents(events), [events]);
  const hasRun = running || events.length > 0;
  const deelNotConfiguredHint = (
    <>
      {t("Deel isn't connected for this business.")}
      {adminBusinessId && (
        <>
          {' '}
          <Link
            to={{
              pathname: ROUTES.BUSINESSES.DETAIL(adminBusinessId),
              search: '?tab=admin-config',
            }}
            className="text-hc-accent-fg hover:underline"
          >
            {t('Connect it in Admin Config')}
          </Link>
        </>
      )}
    </>
  );

  if (!canRun) {
    return (
      <PageLayout title={PAGE_TITLE} description={PAGE_DESCRIPTION}>
        <Alert>
          <AlertTitle>{t('Only business owners can run automations')}</AlertTitle>
          <AlertDescription>
            {t(
              'Running the manual automations requires the business owner role in the selected business. Ask a business owner to run them, or, if you own one of your businesses, narrow the business scope to it.',
            )}
          </AlertDescription>
        </Alert>
      </PageLayout>
    );
  }

  return (
    <PageLayout
      title={PAGE_TITLE}
      description={PAGE_DESCRIPTION}
      headerActions={
        <ConfirmationModal
          onConfirm={onRun}
          title={t('Are you sure you want to run the manual automations?')}
        >
          <Button disabled={running}>
            {running ? <Spinner /> : <CircleCheckBig className="size-4" />}
            {t('Run automations')}
          </Button>
        </ConfirmationModal>
      }
    >
      {hasRun ? (
        <div className="flex flex-col gap-4">
          {!running && (
            <p className="text-sm text-muted-foreground">
              {summarizeAutomationEvents(events).description}
            </p>
          )}
          <StepCard
            title={t('Transactions flagged as fees')}
            step={steps[ManualAutomationStep.FlagForeignFees]}
            itemsCount={flaggedFees.length}
          >
            <TransactionsTable rows={flaggedFees} />
          </StepCard>
          <StepCard
            title={t('Merged charges')}
            step={steps[ManualAutomationStep.MergeChargesByReference]}
            itemsCount={mergedCharges.length}
          >
            <MergedChargesTable merges={mergedCharges} />
          </StepCard>
          <StepCard
            title={t('SWIFT fees merged into their transfers')}
            step={steps[ManualAutomationStep.MergeSwiftCharges]}
            itemsCount={swiftMerges.length}
          >
            <MergedChargesTable merges={swiftMerges} referenceHeader={t('SWIFT reference')} />
          </StepCard>
          <StepCard
            title={t('Bank transfer fees merged into their transfers')}
            step={steps[ManualAutomationStep.MergeTransferFeeCharges]}
            itemsCount={transferFeeMerges.length}
          >
            <MergedChargesTable merges={transferFeeMerges} referenceHeader={t('Fee reference')} />
          </StepCard>
          <StepCard
            title={t('Payoneer withdrawals merged with their bank deposits')}
            step={steps[ManualAutomationStep.MergeOwnAccountTransfers]}
            itemsCount={ownTransferMerges.length + ownTransferCounterparties.length}
          >
            {ownTransferMerges.length > 0 && (
              <MergedChargesTable
                merges={ownTransferMerges}
                referenceHeader={t('Withdrawal reference')}
              />
            )}
            {ownTransferCounterparties.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-muted-foreground">
                  {t('Counterparties set, with nothing merged')}
                </p>
                <TransactionsTable rows={ownTransferCounterparties} showCounterparty />
              </div>
            )}
          </StepCard>
          <StepCard
            title={t('Payments merged into the invoices they name')}
            step={steps[ManualAutomationStep.MergeInvoicePayments]}
            itemsCount={invoicePaymentMerges.length}
          >
            <MergedChargesTable
              merges={invoicePaymentMerges}
              referenceHeader={t('Invoice number')}
            />
          </StepCard>
          <StepCard
            title={t('Counterparties set from bank transfer orders')}
            step={steps[ManualAutomationStep.AssignTransferOrderCounterparties]}
            itemsCount={assignedCounterparties.length}
          >
            <AssignedCounterpartiesTable rows={assignedCounterparties} />
          </StepCard>
          <StepCard
            title={t('Invoices merged into the bank transfers that paid them')}
            step={steps[ManualAutomationStep.MergeTransferOrderDocuments]}
            itemsCount={transferDocumentMerges.length}
          >
            <MergedChargesTable
              merges={transferDocumentMerges}
              referenceHeader={t('Invoice number')}
            />
          </StepCard>
          <StepCard
            title={t('Business addresses filled from bank transfer orders')}
            step={steps[ManualAutomationStep.FillBusinessDetailsFromTransferOrders]}
            itemsCount={filledBusinessDetails.length + businessDetailsOverrides.length}
          >
            {filledBusinessDetails.length > 0 && (
              <FilledBusinessDetailsTable rows={filledBusinessDetails} />
            )}
            {businessDetailsOverrides.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-muted-foreground">
                  {t(
                    'These businesses already have an address or country that differs from the bank transfer order that paid them. Nothing was changed: replace the ones the bank has right, and ignore the ones it has wrong so they are not offered again.',
                  )}
                </p>
                <BusinessDetailsOverridesTable
                  rows={businessDetailsOverrides}
                  onApply={onApplyBusinessDetails}
                  onIgnore={onIgnoreBusinessDetails}
                />
              </div>
            )}
          </StepCard>
          <StepCard
            title={t('Credit card debit dates filled')}
            step={steps[ManualAutomationStep.FillCreditcardDebitDates]}
            itemsCount={filledDebitDates.length}
          >
            <TransactionsTable rows={filledDebitDates} debitDateHeader={t('Debit date set')} />
          </StepCard>
          <StepCard
            title={t('Securities withholding corrections gathered into one charge')}
            step={steps[ManualAutomationStep.MergeDividendCorrectionCharges]}
            itemsCount={dividendCorrectionMerges.length}
          >
            <MergedChargesTable
              merges={dividendCorrectionMerges}
              referenceHeader={t('Security and posting date')}
            />
          </StepCard>
          <StepCard
            title={t('Deel documents pulled')}
            step={steps[ManualAutomationStep.FetchDeelDocuments]}
            itemsCount={deelCharges.length}
            notConfiguredHint={deelNotConfiguredHint}
          >
            <DeelChargesTable charges={deelCharges} />
          </StepCard>
          <StepCard
            title={t('Bank transfers merged into their Deel payments')}
            step={steps[ManualAutomationStep.MergeDeelPaymentCharges]}
            itemsCount={deelPaymentMerges.length}
            notConfiguredHint={deelNotConfiguredHint}
          >
            <MergedChargesTable merges={deelPaymentMerges} referenceHeader={t('Deel payment')} />
          </StepCard>
        </div>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t('No run yet')}</EmptyTitle>
            <EmptyDescription>
              {t(
                'Run the automations to see every change they make. Results are shown for the current run only. Changes already made stay in place even if a later step fails.',
              )}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </PageLayout>
  );
}

export function ManualAutomations(): ReactElement {
  const { running, events, runJobs } = useRunManualAutomations();
  const { updateBusiness } = useUpdateBusiness();
  const { ignoreBusinessAddressSuggestion } = useIgnoreBusinessAddressSuggestion();
  const { userContext } = useContext(UserContext);
  const applyBusinessDetails = async (row: BusinessDetailsOverride): Promise<boolean> => {
    const updated = await updateBusiness({
      businessId: row.business.id,
      ownerId: row.ownerId,
      fields: {
        address: row.proposed.address,
        city: row.proposed.city,
        zipCode: row.proposed.zipCode,
        country: row.proposed.country ?? undefined,
      },
    });
    return !!updated;
  };
  const ignoreBusinessDetails = async (row: BusinessDetailsOverride): Promise<boolean> => {
    const ignored = await ignoreBusinessAddressSuggestion({
      businessId: row.business.id,
      address: {
        address: row.proposed.address,
        city: row.proposed.city,
        zipCode: row.proposed.zipCode,
        country: row.proposed.country,
      },
    });
    return ignored === true;
  };
  return (
    <ManualAutomationsView
      running={running}
      events={events}
      onRun={() => void runJobs()}
      onApplyBusinessDetails={applyBusinessDetails}
      onIgnoreBusinessDetails={ignoreBusinessDetails}
      adminBusinessId={userContext?.context.adminBusinessId}
      canRun={canRunManualAutomations(userContext?.context)}
    />
  );
}
