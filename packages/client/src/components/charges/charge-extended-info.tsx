import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { Image } from 'lucide-react';
import { useQuery } from 'urql';
import {
  ChargeExpansionFieldsFragmentDoc,
  ChargeLedgerRecordsTableFieldsFragmentDoc,
  ChargesTableErrorsFieldsFragmentDoc,
  ChargeTableTransactionsFieldsFragmentDoc,
  ConversionChargeInfoFragmentDoc,
  CreditcardBankChargeInfoFragmentDoc,
  DocumentsGalleryFieldsFragmentDoc,
  ExchangeRatesInfoFragmentDoc,
  FetchChargeDocument,
  ForeignSecuritiesChargeInfoFragmentDoc,
  TableDocumentsFieldsFragmentDoc,
  TableMiscExpensesFieldsFragmentDoc,
  TableSalariesFieldsFragmentDoc,
  type ChargeExpansionFieldsFragment,
} from '../../gql/graphql.js';
import { getFragmentData, isFragmentReady, type FragmentType } from '../../gql/index.js';
import { useStableValue } from '../../hooks/use-stable-value.js';
import { t } from '../../i18n/index.js';
import { ChargeDepreciationDisposals } from '../common/depreciation/charge-depreciation-disposals.js';
import { Depreciation } from '../common/depreciation/index.js';
import {
  BusinessTripSummarizedReport,
  PreviewDocumentModal,
  RegenerateLedgerRecordsButton,
  Tooltip,
} from '../common/index.js';
import { DocumentsGallery } from '../documents-table/documents-gallery.js';
import { DocumentsTable } from '../documents-table/index.js';
import { LedgerTable } from '../ledger-table/index.js';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../ui/accordion.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { Badge } from '../ui/badge.js';
import { Button } from '../ui/button.js';
import { Collapsible, CollapsibleContent } from '../ui/collapsible.js';
import { BankValueDateRestatementsNotice } from './bank-value-date-restatements/index.js';
import { ChargeErrors } from './charge-errors.js';
import { ChargeTransactionsTable } from './charge-transactions-table.js';
import { BatchChargesExtendedInfoContext } from './charges-extended-info-loader.js';
import { ChargeDiscussionsSection } from './discussions/charge-discussions-section.js';
import type { ItemDiscussions } from './discussions/discussion-counter.js';
import {
  discussionItemsOf,
  documentItemKey,
  transactionItemKey,
} from './discussions/discussion-items.js';
import { ChargeBankDeposit } from './extended-info/bank-deposit.js';
import { ChargeMatches } from './extended-info/charge-matches.js';
import { ConversionInfo } from './extended-info/conversion-info.js';
import { CreditcardTransactionsInfo } from './extended-info/creditcard-transactions-info.js';
import { ExchangeRates } from './extended-info/exchange-rates.js';
import { ForeignSecuritiesInfo } from './extended-info/foreign-securities-info.js';
import { ChargeMiscExpensesTable } from './extended-info/misc-expenses.js';
import { SalariesTable } from './extended-info/salaries-info.js';
import { YearEndChargeInfo } from './extended-info/year-end-charge-info.js';
import { YearEndEstimateNotice } from './year-end-estimate-notice.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query FetchCharge($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      ...ChargeExpansionFields
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargeExpansionFields on Charge {
    id
    __typename
    ownerId
    metadata {
      transactionsCount
      documentsCount
      receiptsCount
      invoicesCount
      ledgerCount
      miscExpensesCount
      depreciationRecordsCount
      depreciationDisposalsCount
      isLedgerLocked
      openDocuments
      paymentsAwaitingReceipt {
        id
      }
    }
    totalAmount {
      raw
    }
    discussionSummary {
      total
      open
    }
    ...DocumentsGalleryFields @defer
    ...TableDocumentsFields @defer
    ...ChargeLedgerRecordsTableFields @defer
    ...ChargeTableTransactionsFields @defer
    ...ConversionChargeInfo @defer
    ...CreditcardBankChargeInfo @defer
    ...ForeignSecuritiesChargeInfo @defer
    ...TableSalariesFields @defer
    ... on BusinessTripCharge {
      businessTrip {
        id
        ...BusinessTripReportFields
      }
    }
    ...ChargesTableErrorsFields @defer
    ...TableMiscExpensesFields @defer
    ...ExchangeRatesInfo @defer
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment TableDocumentsFields on Charge {
    id
    additionalDocuments {
      id
      discussionSummary {
        total
        open
      }
      ...TableDocumentsRowFields
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargeLedgerRecordsTableFields on Charge {
    id
    # A charge with no stored ledger has it generated and stored before its records are read.
    ledger(generateIfMissing: true) {
      __typename
      records {
        id
        ...LedgerRecordsTableFields
      }
      ... on Ledger @defer {
        validate {
          ... on LedgerValidation @defer {
            matches
            proposedRecords {
              ...ProposedLedgerRecordFields
            }
          }
        }
      }
    }
  }
`;

interface Props {
  chargeID: string;
  onChange?: () => void;
  /**
   * Called when a mutation inside the expansion emptied this charge and the server deleted it.
   * Consumers should drop the charge from their list — refetching it would fail, since
   * `Query.charge` throws for a deleted id, leaving a stale "shadow charge" on screen.
   */
  onChargeDeleted?: (chargeId: string) => void;
  fetching: boolean;
}

export function ChargeExtendedInfo({
  chargeID,
  onChange = (): void => void 0,
  onChargeDeleted,
  fetching: parentFetching,
}: Props): ReactElement {
  const [chargeId, setChargeId] = useState<string>(chargeID);
  const [chargeState, setChargeState] = useState<ChargeExpansionFieldsFragment | undefined>(
    undefined,
  );

  // When the table is in batch-open mode, a single `chargesByIDs` query (the batch loader) hydrates
  // every expanded row. Consume that shared result instead of firing this component's own
  // `FetchCharge` query — which is paused while the loader is active.
  const batch = useContext(BatchChargesExtendedInfoContext);
  const [{ data, fetching: singleFetching }, refetchExtensionInfo] = useQuery({
    query: FetchChargeDocument,
    variables: {
      chargeId,
    },
    pause: batch.active,
  });

  const incomingCharge = getFragmentData(
    ChargeExpansionFieldsFragmentDoc,
    batch.active ? batch.getCharge(chargeID) : data?.charge,
  );
  const fetching = batch.active ? batch.fetching : singleFetching;

  // Keep a deeply-equal-stable reference so descendants only re-render when the
  // charge actually changed (urql yields a fresh object on every refetch).
  const charge = useStableValue(chargeState);

  const onExtendedChange = useCallback(() => {
    if (batch.active) {
      // A batched charge was mutated: refetch the whole batch so every row stays consistent.
      batch.refetch();
    } else {
      refetchExtensionInfo({ requestPolicy: 'network-only' });
    }
    onChange();
  }, [batch, refetchExtensionInfo, onChange]);

  // The charge itself was deleted (it was emptied by removing its last document): never refetch it
  // — `Query.charge` throws for a deleted id, so the refetch yields no data and the consumer keeps
  // rendering the stale row. Hand the deletion to the consumer instead, and in batch mode fall back
  // to re-running the shared query so the charge drops out of the batch.
  const onExtendedChargeDeleted = useCallback(
    (deletedChargeId: string) => {
      if (onChargeDeleted) {
        onChargeDeleted(deletedChargeId);
        return;
      }
      if (batch.active) {
        batch.refetch();
      }
      onChange();
    },
    [batch, onChange, onChargeDeleted],
  );

  useEffect(() => {
    const incoming = incomingCharge;
    if (!incoming) {
      return;
    }
    setChargeState(prev => {
      // Different charge (or first load): take the incoming data as-is.
      if (!prev || prev.id !== incoming.id) {
        return incoming;
      }
      // Same charge being refetched: a re-executed `@defer` query delivers its
      // non-deferred fields first and streams the deferred fragments in later
      // patches. Merging the incoming payload over the previous charge keeps the
      // already-loaded sections (`isFragmentReady` checks `field in data`)
      // rendering their last data until each fresh patch arrives — instead of
      // every section collapsing to empty and re-expanding ("blinking").
      // A not-yet-arrived deferred field is absent from the payload, so iterating
      // the present keys naturally retains the previous value; the `undefined`
      // guard is just belt-and-suspenders. Present values (including a legitimate
      // `null`) are applied as they arrive.
      const merged: Record<string, unknown> = { ...prev };
      for (const [key, value] of Object.entries(incoming)) {
        if (value !== undefined) {
          merged[key] = value;
        }
      }
      return merged as ChargeExpansionFieldsFragment;
    });
  }, [incomingCharge]);

  useEffect(() => {
    // The batch loader owns refetching while it's active; only nudge the single-charge query here.
    if (parentFetching && !batch.active) {
      refetchExtensionInfo();
    }
  }, [parentFetching, refetchExtensionInfo, batch.active]);

  // Switching to a different charge: sync the query variable and clear the
  // previous charge so the loader shows (instead of leaking stale details
  // through the `fetching && !charge` gate) until the new charge's data arrives.
  // Done during render — React's supported "adjust state on prop change" pattern
  // — to avoid a painted frame of stale data; urql re-executes the query
  // automatically when the `chargeId` variable changes.
  if (chargeID !== chargeId) {
    setChargeId(chargeID);
    setChargeState(undefined);
  }

  return (
    <ChargeExtendedInfoView
      charge={charge}
      fetching={fetching}
      failed={!incomingCharge}
      onChange={onExtendedChange}
      onChargeDeleted={onExtendedChargeDeleted}
    />
  );
}

type ViewProps = {
  /**
   * The charge's details, as far as they have arrived: each section shows once its fields are on
   * the object (the sections are deferred). Undefined before the first part is in.
   */
  charge: ChargeExpansionFieldsFragment | undefined;
  /** Whether the details are being fetched; shows the spinner while there is no `charge` yet. */
  fetching: boolean;
  /** Whether the fetch ended with nothing to show. */
  failed: boolean;
  /** Called after an action in a section changed the charge. */
  onChange: () => void;
  /** Called when an action emptied the charge and the server deleted it. */
  onChargeDeleted: (chargeId: string) => void;
};

/**
 * The expanded details of a charge, given their data. `ChargeExtendedInfo` above fetches that data
 * through urql; the All Charges screen fetches it through Relay (`relay/all-charges`).
 */
export function ChargeExtendedInfoView({
  charge,
  fetching,
  failed,
  onChange: onExtendedChange,
  onChargeDeleted: onExtendedChargeDeleted,
}: ViewProps): ReactElement {
  const [accordionItems, setAccordionItems] = useState<string[]>([]);
  const [opened, setOpened] = useState(false);

  const chargeType = charge?.__typename;

  const ledgerRecordsAreReady = isFragmentReady(
    ChargeExpansionFieldsFragmentDoc,
    ChargeLedgerRecordsTableFieldsFragmentDoc,
    charge,
  );
  // The count comes with the charge's first part, read before a charge with no stored ledger has
  // its ledger generated and stored (by the deferred ledger part, `ledger(generateIfMissing: true)`).
  // So once the ledger part is in, its records decide: they are the stored result.
  const hasLedgerRecords =
    ledgerRecordsAreReady && charge
      ? getFragmentData(ChargeLedgerRecordsTableFieldsFragmentDoc, charge).ledger.records.length > 0
      : !!charge?.metadata?.ledgerCount;
  // The count is read first, and reading the ledger generates a missing one.
  const ledgerGenerated = hasLedgerRecords && charge?.metadata?.ledgerCount === 0;
  const hasTransactions = !!charge?.metadata?.transactionsCount;
  const hasDocs = !!charge?.metadata?.documentsCount;
  const hasReceipts = !!charge?.metadata?.receiptsCount;
  const hasInvoices = !!charge?.metadata?.invoicesCount;
  const isSalaryCharge = chargeType === 'SalaryCharge';
  const hasMiscExpenses = !!charge?.metadata?.miscExpensesCount;
  const hasDepreciation = !!charge?.metadata?.depreciationRecordsCount;
  const hasDepreciationDisposals = !!charge?.metadata?.depreciationDisposalsCount;
  const hasOpenDocuments = charge?.metadata?.openDocuments;
  const isIncomeNoDocsCharge = (charge?.totalAmount?.raw ?? 0) > 0 && !hasReceipts;
  // Income paid in parts gets a receipt per payment, so one can have a receipt and still wait for
  // another: the issue button stays until every payment has its receipt
  const awaitsReceipt =
    isIncomeNoDocsCharge || (charge?.metadata?.paymentsAwaitingReceipt.length ?? 0) > 0;
  const hasAccountingDocs = hasInvoices || hasReceipts;
  const missingMatches = !hasAccountingDocs || !hasTransactions;
  const discussionSummary = charge?.discussionSummary ?? { total: 0, open: 0 };
  const hasDiscussions = discussionSummary.total > 0;
  const discussionItems = useMemo(() => discussionItemsOf(charge), [charge]);

  // The counter on a document or transaction row opens the section on that item.
  const [discussionItemKey, setDiscussionItemKey] = useState<string | null>(null);
  const discussionsItem = useRef<HTMLDivElement>(null);
  const showDiscussionsOf = useCallback((itemKey: string) => {
    setDiscussionItemKey(itemKey);
    setAccordionItems(items => (items.includes('discussions') ? items : [...items, 'discussions']));
    // The section is at the top of the details, and the row that was pressed is far below it.
    discussionsItem.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, []);
  const showDiscussionsOfDocument = useCallback(
    (documentId: string) => showDiscussionsOf(documentItemKey(documentId)),
    [showDiscussionsOf],
  );
  const showDiscussionsOfTransaction = useCallback(
    (transactionId: string) => showDiscussionsOf(transactionItemKey(transactionId)),
    [showDiscussionsOf],
  );
  const clearDiscussionItem = useCallback(() => setDiscussionItemKey(null), []);
  // A charge with no discussions has no section until an item is picked: scroll once it is there.
  useEffect(() => {
    if (discussionItemKey !== null) {
      discussionsItem.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    }
  }, [discussionItemKey]);

  useEffect(() => {
    if (hasDiscussions) {
      setAccordionItems(items =>
        items.includes('discussions') ? items : [...items, 'discussions'],
      );
    }
  }, [hasDiscussions]);

  useEffect(() => {
    if (hasTransactions) {
      setAccordionItems(items =>
        items.includes('transactions') ? items : [...items, 'transactions'],
      );
    }
  }, [hasTransactions]);

  useEffect(() => {
    if (hasDocs) {
      setAccordionItems(items => (items.includes('documents') ? items : [...items, 'documents']));
    }
  }, [hasDocs]);

  useEffect(() => {
    if (hasLedgerRecords) {
      setAccordionItems(items => (items.includes('ledger') ? items : [...items, 'ledger']));
    }
  }, [hasLedgerRecords]);

  const isConversionCharge = chargeType === 'ConversionCharge';
  useEffect(() => {
    if (isConversionCharge && hasTransactions) {
      setAccordionItems(items => (items.includes('conversion') ? items : [...items, 'conversion']));
    }
  }, [isConversionCharge, hasTransactions]);

  useEffect(() => {
    if (isSalaryCharge) {
      setAccordionItems(items => (items.includes('salaries') ? items : [...items, 'salaries']));
    }
  }, [isSalaryCharge]);

  useEffect(() => {
    if (hasMiscExpenses) {
      setAccordionItems(items =>
        items.includes('miscExpenses') ? items : [...items, 'miscExpenses'],
      );
    }
  }, [hasMiscExpenses]);

  useEffect(() => {
    if (hasDepreciation) {
      setAccordionItems(items =>
        items.includes('depreciation') ? items : [...items, 'depreciation'],
      );
    }
  }, [hasDepreciation]);

  useEffect(() => {
    if (hasDepreciationDisposals) {
      setAccordionItems(items =>
        items.includes('depreciationDisposals') ? items : [...items, 'depreciationDisposals'],
      );
    }
  }, [hasDepreciationDisposals]);

  const galleryIsReady = isFragmentReady(
    ChargeExpansionFieldsFragmentDoc,
    DocumentsGalleryFieldsFragmentDoc,
    charge,
  );

  const docsAreReady = isFragmentReady(
    ChargeExpansionFieldsFragmentDoc,
    TableDocumentsFieldsFragmentDoc,
    charge,
  );

  // The counts of the documents come with the charge's details, next to the rows: not in the rows'
  // own fragment, which other screens read too.
  const documentDiscussions = useMemo<ItemDiscussions | undefined>(() => {
    if (!docsAreReady) {
      return undefined;
    }
    const documents = getFragmentData(TableDocumentsFieldsFragmentDoc, charge)?.additionalDocuments;
    return {
      summaries: new Map(
        (documents ?? []).flatMap(({ id, discussionSummary }) =>
          discussionSummary ? [[id, discussionSummary] as const] : [],
        ),
      ),
      onOpen: showDiscussionsOfDocument,
    };
  }, [docsAreReady, charge, showDiscussionsOfDocument]);

  const transactionsAreReady = isFragmentReady(
    ChargeExpansionFieldsFragmentDoc,
    ChargeTableTransactionsFieldsFragmentDoc,
    charge,
  );

  const miscExpensesAreReady = isFragmentReady(
    ChargeExpansionFieldsFragmentDoc,
    TableMiscExpensesFieldsFragmentDoc,
    charge,
  );

  const conversionIsReady = useMemo(() => {
    return (
      chargeType === 'ConversionCharge' &&
      isFragmentReady(ChargeExpansionFieldsFragmentDoc, ConversionChargeInfoFragmentDoc, charge)
    );
  }, [charge, chargeType]);

  const exchangeRatesAreReady = useMemo(() => {
    return (
      chargeType === 'FinancialCharge' &&
      isFragmentReady(ChargeExpansionFieldsFragmentDoc, ExchangeRatesInfoFragmentDoc, charge)
    );
  }, [charge, chargeType]);

  const salariesAreReady =
    chargeType === 'SalaryCharge' &&
    isFragmentReady(ChargeExpansionFieldsFragmentDoc, TableSalariesFieldsFragmentDoc, charge);

  const creditcardTransactionsAreReady = useMemo(
    () =>
      chargeType === 'CreditcardBankCharge' &&
      isFragmentReady(
        ChargeExpansionFieldsFragmentDoc,
        CreditcardBankChargeInfoFragmentDoc,
        charge,
      ),
    [charge, chargeType],
  );

  const foreignSecuritiesAreReady = useMemo(
    () =>
      chargeType === 'ForeignSecuritiesCharge' &&
      isFragmentReady(
        ChargeExpansionFieldsFragmentDoc,
        ForeignSecuritiesChargeInfoFragmentDoc,
        charge,
      ),
    [charge, chargeType],
  );

  return (
    <div className="flex flex-col gap-5">
      {isFragmentReady(
        ChargeExpansionFieldsFragmentDoc,
        ChargesTableErrorsFieldsFragmentDoc,
        charge,
      ) && <ChargeErrors data={charge} onChange={onExtendedChange} />}
      {charge && <BankValueDateRestatementsNotice chargeId={charge.id} />}
      {charge && chargeType === 'FinancialCharge' && <YearEndEstimateNotice chargeId={charge.id} />}
      {charge ? (
        <div className="flex flex-row">
          <Accordion
            className="w-full"
            type="multiple"
            value={accordionItems}
            onValueChange={setAccordionItems}
          >
            {/* Shown once the charge has a discussion, and while a document or transaction is
                picked (its counter, or "Start Discussion" in its menu): the composer then starts
                on it. The charge's own first discussion is started from its actions menu. */}
            {(hasDiscussions || discussionItemKey !== null) && (
              <AccordionItem value="discussions" ref={discussionsItem}>
                <AccordionTrigger>
                  <div className="flex flex-row items-center gap-2 justify-start w-full">
                    {t('Discussions')}
                    {discussionSummary.open > 0 && (
                      <Badge
                        variant="outline"
                        className="border-amber-300 text-amber-800"
                        data-discussions-open-count
                      >
                        {t('{count} open', { count: discussionSummary.open })}
                      </Badge>
                    )}
                  </div>
                </AccordionTrigger>
                <AccordionContent>
                  <ChargeDiscussionsSection
                    chargeId={charge.id}
                    businessId={charge.ownerId}
                    summary={discussionSummary}
                    items={discussionItems}
                    itemKey={discussionItemKey}
                    onClearItem={clearDiscussionItem}
                    onChange={onExtendedChange}
                  />
                </AccordionContent>
              </AccordionItem>
            )}
            {chargeType === 'ConversionCharge' && (
              <AccordionItem value="conversion">
                <AccordionTrigger disabled={!hasTransactions}>
                  {t('Conversion Info')}
                </AccordionTrigger>
                <AccordionContent>
                  {conversionIsReady && (
                    <ConversionInfo
                      chargeProps={charge as FragmentType<typeof ConversionChargeInfoFragmentDoc>}
                    />
                  )}
                </AccordionContent>
              </AccordionItem>
            )}
            {chargeType === 'FinancialCharge' && <YearEndChargeInfo chargeId={charge.id} />}
            {chargeType === 'FinancialCharge' && (
              <AccordionItem value="exchangeRates">
                <AccordionTrigger disabled={!exchangeRatesAreReady}>
                  {t('Exchange Rates')}
                </AccordionTrigger>
                <AccordionContent>
                  {exchangeRatesAreReady && (
                    <ExchangeRates
                      chargeProps={charge as FragmentType<typeof ExchangeRatesInfoFragmentDoc>}
                    />
                  )}
                </AccordionContent>
              </AccordionItem>
            )}
            {hasTransactions && (
              <AccordionItem value="transactions">
                <AccordionTrigger disabled={!hasTransactions}>
                  <div className="flex flex-row items-center gap-2 justify-between w-full">
                    {t('Transactions')}
                    {awaitsReceipt && (
                      <PreviewDocumentModal chargeId={charge!.id} onIssued={onExtendedChange} />
                    )}
                  </div>
                </AccordionTrigger>
                <AccordionContent>
                  {transactionsAreReady && (
                    <ChargeTransactionsTable
                      transactionsProps={charge}
                      chargeType={chargeType}
                      onChange={onExtendedChange}
                      onOpenDiscussions={showDiscussionsOfTransaction}
                    />
                  )}
                </AccordionContent>
              </AccordionItem>
            )}
            {hasMiscExpenses && (
              <AccordionItem value="miscExpenses">
                <AccordionTrigger disabled={!hasMiscExpenses}>
                  {t('Misc Expenses')}
                </AccordionTrigger>
                <AccordionContent>
                  {miscExpensesAreReady && (
                    <ChargeMiscExpensesTable
                      miscExpensesData={charge}
                      onChange={onExtendedChange}
                    />
                  )}
                </AccordionContent>
              </AccordionItem>
            )}
            {hasDepreciation && (
              <AccordionItem value="depreciation">
                <AccordionTrigger disabled={!hasDepreciation}>{t('Depreciation')}</AccordionTrigger>
                <AccordionContent>
                  <Depreciation chargeId={charge.id} onChange={onExtendedChange} />
                </AccordionContent>
              </AccordionItem>
            )}
            {hasDepreciationDisposals && (
              <AccordionItem value="depreciationDisposals">
                <AccordionTrigger>{t('Asset Disposals & Cost Refunds')}</AccordionTrigger>
                <AccordionContent>
                  <ChargeDepreciationDisposals chargeId={charge.id} onChange={onExtendedChange} />
                </AccordionContent>
              </AccordionItem>
            )}
            {hasDocs && (
              <AccordionItem value="documents">
                <AccordionTrigger disabled={!hasDocs}>
                  <div className="flex flex-row items-center gap-2 justify-between w-full">
                    <div className="flex flex-row items-center gap-2 justify-start">
                      {hasDocs && (
                        <Tooltip content={t('Documents Gallery')}>
                          <Button
                            onClick={event => {
                              event.stopPropagation();
                              setOpened(value => !value);
                            }}
                            variant="outline"
                            disabled={!galleryIsReady}
                            size="icon"
                            className="size-7.5 text-gray-500"
                          >
                            <Image className="size-5" />
                          </Button>
                        </Tooltip>
                      )}
                      {t('Documents')}
                    </div>
                    {hasOpenDocuments && (
                      <PreviewDocumentModal chargeId={charge.id} onIssued={onExtendedChange} />
                    )}
                  </div>
                </AccordionTrigger>
                <AccordionContent>
                  {docsAreReady && (
                    <DocumentsTable
                      documentsProps={
                        getFragmentData(TableDocumentsFieldsFragmentDoc, charge)
                          ?.additionalDocuments
                      }
                      onChange={onExtendedChange}
                      onChargeDeleted={onExtendedChargeDeleted}
                      discussions={documentDiscussions}
                    />
                  )}
                </AccordionContent>
              </AccordionItem>
            )}
            {chargeType === 'SalaryCharge' && (
              <AccordionItem value="salaries">
                <AccordionTrigger disabled={!isSalaryCharge}>{t('Salaries')}</AccordionTrigger>
                <AccordionContent>
                  {salariesAreReady && (
                    <SalariesTable salaryRecordsProps={charge} ledgerGenerated={ledgerGenerated} />
                  )}
                </AccordionContent>
              </AccordionItem>
            )}
            {charge.__typename === 'BusinessTripCharge' && (
              <AccordionItem value="businessTrip">
                <AccordionTrigger>{t('Business Trip')}</AccordionTrigger>
                <AccordionContent>
                  <BusinessTripSummarizedReport data={charge.businessTrip!} />
                </AccordionContent>
              </AccordionItem>
            )}
            {chargeType === 'CreditcardBankCharge' && (
              <AccordionItem value="creditcard">
                <AccordionTrigger>{t('CreditCard Transactions')}</AccordionTrigger>
                <AccordionContent>
                  {creditcardTransactionsAreReady && (
                    <CreditcardTransactionsInfo
                      chargeProps={
                        charge as FragmentType<typeof CreditcardBankChargeInfoFragmentDoc>
                      }
                    />
                  )}
                </AccordionContent>
              </AccordionItem>
            )}

            {chargeType === 'ForeignSecuritiesCharge' && (
              <AccordionItem value="foreignSecurities">
                <AccordionTrigger>{t('Foreign Securities')}</AccordionTrigger>
                <AccordionContent>
                  {foreignSecuritiesAreReady && (
                    <ForeignSecuritiesInfo
                      chargeProps={
                        charge as FragmentType<typeof ForeignSecuritiesChargeInfoFragmentDoc>
                      }
                    />
                  )}
                </AccordionContent>
              </AccordionItem>
            )}

            {hasLedgerRecords && (
              <AccordionItem value="ledger">
                <AccordionTrigger
                  disabled={!hasLedgerRecords}
                  onClick={event => {
                    event.stopPropagation();
                  }}
                >
                  <div className="flex flex-row items-center gap-2 justify-start w-full">
                    <RegenerateLedgerRecordsButton
                      chargeId={charge.id}
                      onChange={onExtendedChange}
                      variant="outline"
                    />
                    {t('Ledger Records')}
                  </div>
                </AccordionTrigger>
                <AccordionContent>
                  {ledgerRecordsAreReady && <ChargeLedgerTable data={charge} />}
                </AccordionContent>
              </AccordionItem>
            )}

            {chargeType === 'BankDepositCharge' && (
              <AccordionItem value="bankDeposit">
                <AccordionTrigger>{t('Bank Deposit')}</AccordionTrigger>
                <AccordionContent>
                  <ChargeBankDeposit chargeId={charge.id} onChange={onExtendedChange} />
                </AccordionContent>
              </AccordionItem>
            )}

            {missingMatches && (
              <ChargeMatches
                chargeId={charge.id}
                onChange={onExtendedChange}
                isOpened={accordionItems.includes('charges-matches')}
              />
            )}
          </Accordion>
          {galleryIsReady && (
            <div>
              {/* The `Box` carried `maw="1/6"`, which is not a length — the browser dropped
                  the declaration, so it was a plain div. Mantine's `Collapse` animated height
                  over 500ms linear; the keyframes in index.css reproduce that on Radix's
                  --radix-collapsible-content-height. There is no trigger: `opened` is owned
                  by this component. */}
              <Collapsible open={opened}>
                <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
                  <DocumentsGallery
                    chargeProps={charge}
                    onChange={onExtendedChange}
                    onChargeDeleted={onExtendedChargeDeleted}
                  />
                </CollapsibleContent>
              </Collapsible>
            </div>
          )}
        </div>
      ) : fetching ? (
        <AccounterBarSpinner className="my-5 self-center text-gray-900" />
      ) : (
        <>
          {/* The urql container commits `charge` in an effect, one render after its fetch ends.
          `failed` is derived from the fetched data in that same render, which suppresses a spurious
          error during the one-render gap; a real "no data" result still shows it. */}
          {failed && <p>{t('Error fetching extended information for this charge')}</p>}
        </>
      )}
    </div>
  );
}

type ChargeLedgerTableProps = {
  data: FragmentType<typeof ChargeLedgerRecordsTableFieldsFragmentDoc>;
};

export const ChargeLedgerTable = ({ data }: ChargeLedgerTableProps): ReactElement => {
  const { ledger } = getFragmentData(ChargeLedgerRecordsTableFieldsFragmentDoc, data);

  return (
    <LedgerTable
      ledgerRecordsData={ledger.records}
      ledgerDiffData={ledger.validate?.proposedRecords}
      matches={ledger.validate?.matches}
    />
  );
};
