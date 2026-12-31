import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { degradeChargesAccountantApproval } from '../../../accountant-approval/helpers/degrade-charges.helper.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import {
  chargesEmptiedByMove,
  deleteChargesIfEmpty,
} from '../../../charges/helpers/delete-empty-charges.helper.js';
import { mergeChargesExecutor } from '../../../charges/helpers/merge-charges.helper.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../../charges/types.js';
import { syncDeelDocuments } from '../../../deel/helpers/sync-deel-documents.helper.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { ForeignSecuritiesProvider } from '../../../foreign-securities/providers/foreign-securities.provider.js';
import { findChargesWithFrozenRecords } from '../../../ledger/helpers/ledger-lock.js';
import { ProviderCredentialsProvider } from '../../../provider-credentials/providers/provider-credentials.provider.js';
import { ChargeTagsProvider } from '../../../tags/providers/charge-tags.provider.js';
import { OwnTransfersProvider } from '../../../transactions/providers/own-transfers.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { TransferOrdersProvider } from '../../../transactions/providers/transfer-orders.provider.js';
import type { OwnTransfer } from '../../../transactions/helpers/own-transfer.helper.js';
import { ManualAutomationsProvider } from '../../providers/manual-automations.provider.js';
import type { IGetReferenceMergeCandidatesResult } from '../../types.js';
import { addressFingerprint } from '../business-details-from-transfer-order.helper.js';
import { loadDeelPaymentMergeCandidates } from '../load-deel-payment-candidates.helper.js';
import {
  buildMergedChargeSnapshots,
  runManualAutomations,
  type ManualAutomationEventProto,
} from '../run-manual-automations.helper.js';

vi.mock('../../../charges/helpers/merge-charges.helper.js', () => ({
  mergeChargesExecutor: vi.fn(),
}));
vi.mock('../../../accountant-approval/helpers/degrade-charges.helper.js', () => ({
  degradeChargesAccountantApproval: vi.fn(),
}));
vi.mock('../../../charges/helpers/delete-empty-charges.helper.js', () => ({
  chargesEmptiedByMove: vi.fn(),
  deleteChargesIfEmpty: vi.fn(),
}));
vi.mock('../../../ledger/helpers/ledger-lock.js', () => ({
  findChargesWithFrozenRecords: vi.fn(),
}));
vi.mock('../../../deel/helpers/sync-deel-documents.helper.js', () => ({
  syncDeelDocuments: vi.fn(),
}));
vi.mock('../load-deel-payment-candidates.helper.js', () => ({
  loadDeelPaymentMergeCandidates: vi.fn(),
}));

/** Whether the code runs inside the mocked transaction scope, to check what runs in it */
let inTransaction = false;
const transaction = vi.fn(async <T>(fn: (client: unknown) => Promise<T>): Promise<T> => {
  inTransaction = true;
  try {
    return await fn({});
  } finally {
    inTransaction = false;
  }
});

function buildCharge(
  id: string,
  overrides: Partial<IGetChargesByIdsResult> = {},
): IGetChargesByIdsResult {
  return {
    id,
    accountant_status: 'PENDING',
    created_at: new Date('2026-01-01T00:00:00.000Z'),
    documents_optional_flag: false,
    invoice_payment_currency_diff: null,
    is_property: false,
    optional_vat: false,
    owner_id: 'owner-1',
    tax_category_id: null,
    type: 'COMMON',
    updated_at: new Date('2026-01-01T00:00:00.000Z'),
    user_description: null,
    ...overrides,
  };
}

function buildCandidate(
  id: string,
  chargeId: string,
  overrides: Partial<IGetReferenceMergeCandidatesResult> = {},
): IGetReferenceMergeCandidatesResult {
  return {
    id,
    account_id: 'account-1',
    amount: '10.00',
    business_id: null,
    charge_id: chargeId,
    counter_account: null,
    created_at: new Date('2026-01-01T00:00:00.000Z'),
    currency: 'ILS',
    currency_rate: '1',
    current_balance: '0',
    debit_date: null,
    debit_date_override: null,
    debit_timestamp: null,
    event_date: '2026-01-10',
    is_fee: false,
    origin_key: 'origin-key',
    origin_user_description: null,
    owner_id: 'owner-1',
    source_description: null,
    source_id: `source-${id}`,
    source_origin: 'POALIM_ILS',
    source_reference: 'REF-1',
    updated_at: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

type ManualAutomationsProviderMock = {
  flagForeignFeeTransactions: ReturnType<typeof vi.fn>;
  getReferenceMergeCandidates: ReturnType<typeof vi.fn>;
  /** No SWIFT charges to merge when left out */
  getSwiftMergeCandidates?: ReturnType<typeof vi.fn>;
  /** No transfer fee charges to merge when left out */
  getTransferFeeMergeCandidates?: ReturnType<typeof vi.fn>;
  /** No payments naming invoices when left out */
  getInvoicePaymentCandidates?: ReturnType<typeof vi.fn>;
  /** No transfers naming invoices when left out */
  getTransferOrdersForDocumentMatch?: ReturnType<typeof vi.fn>;
  getUnpaidDocumentsForTransferMatch?: ReturnType<typeof vi.fn>;
  calculateCreditcardDebitDate: ReturnType<typeof vi.fn>;
  /** No ignored bank addresses when left out */
  getAddressSuggestionDismissals?: ReturnType<typeof vi.fn>;
  /** No transactions around a withholding correction when left out */
  getDividendCorrectionTransactions?: ReturnType<typeof vi.fn>;
};

function buildInjector(
  manualAutomationsProvider: ManualAutomationsProviderMock,
  charges: IGetChargesByIdsResult[],
  {
    deelCredentials = null,
    transferOrders = {},
    securities = {},
    chargesProvider = {},
    transactions = {},
    ownTransfers = [],
    taggedChargeIds = [],
  }: {
    taggedChargeIds?: string[];
    /** The pairs that could be transfers between own accounts */
    ownTransfers?: OwnTransfer[];
    deelCredentials?: { apiToken: string } | null;
    /** Replaces methods of the charges provider */
    chargesProvider?: Record<string, unknown>;
    /** Replaces methods of the transactions provider */
    transactions?: Record<string, unknown>;
    /** Replaces methods of the foreign securities provider, which otherwise has no executions */
    securities?: Record<string, unknown>;
    /** Replaces methods of the transfer orders provider, which otherwise has nothing to work on */
    transferOrders?: Record<string, unknown>;
  } = {},
) {
  const providers = new Map<unknown, unknown>([
    [ProviderCredentialsProvider, { getDeelCredentials: async () => deelCredentials }],
    [
      ManualAutomationsProvider,
      {
        getSwiftMergeCandidates: vi.fn().mockResolvedValue([]),
        getTransferFeeMergeCandidates: vi.fn().mockResolvedValue([]),
        getInvoicePaymentCandidates: vi.fn().mockResolvedValue([]),
        getTransferOrdersForDocumentMatch: vi.fn().mockResolvedValue([]),
        getUnpaidDocumentsForTransferMatch: vi.fn().mockResolvedValue([]),
        getAddressSuggestionDismissals: vi.fn().mockResolvedValue(new Map()),
        getDividendCorrectionTransactions: vi.fn().mockResolvedValue([]),
        ...manualAutomationsProvider,
      },
    ],
    [
      ChargesProvider,
      {
        getChargeByIdLoader: {
          load: async (id: string) => charges.find(charge => charge.id === id),
          loadMany: async (ids: string[]) =>
            ids.map(id => charges.find(charge => charge.id === id)),
        },
        ...chargesProvider,
      },
    ],
    [
      TransactionsProvider,
      {
        transactionByIdLoader: { clear: vi.fn() },
        transactionsByChargeIDLoader: { load: async () => [] },
        updateTransactions: vi.fn(),
        ...transactions,
      },
    ],
    // No transfer orders to work on: the two transfer order steps succeed without changes
    [
      TransferOrdersProvider,
      {
        linkTransferOrdersToTransactions: vi.fn().mockResolvedValue([]),
        fillSavedBeneficiaryBusinessesFromHistory: vi.fn().mockResolvedValue([]),
        getUnassignedLinkedTransferOrders: vi.fn().mockResolvedValue([]),
        getBusinessEnrichmentCandidates: vi.fn().mockResolvedValue([]),
        ...transferOrders,
      },
    ],
    [
      ChargeTagsProvider,
      {
        getTagsByChargeIDLoader: {
          load: async (id: string) => (taggedChargeIds.includes(id) ? [{ id: 'tag' }] : []),
        },
      },
    ],
    [OwnTransfersProvider, { getTransfers: async () => ownTransfers }],
    [BusinessesProvider, { invalidateBusinessById: vi.fn() }],
    [AdminContextProvider, { getVerifiedAdminContext: async () => ({ ledgerLock: undefined }) }],
    [
      ForeignSecuritiesProvider,
      {
        getOwnerExecutionsByPostingDates: vi.fn().mockResolvedValue([]),
        getAccountTuples: vi.fn().mockResolvedValue(new Map()),
        ...securities,
      },
    ],
    [TenantAwareDBClient, { transaction }],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

async function collect(events: AsyncIterable<ManualAutomationEventProto>) {
  const result: ManualAutomationEventProto[] = [];
  for await (const event of events) {
    result.push(event);
  }
  return result;
}

function statuses(events: ManualAutomationEventProto[]) {
  return events
    .filter(event => event.__typename === 'ManualAutomationStepStatus')
    .map(event => `${event.step}:${event.state}`);
}

describe('buildMergedChargeSnapshots', () => {
  it('describes each charge from its matched transactions', () => {
    const candidates = [
      buildCandidate('t1', 'charge-a', {
        amount: '-100.5',
        event_date: '2026-02-03',
        source_description: 'Bank transfer',
      }),
      buildCandidate('t2', 'charge-a', { amount: '-4.5', event_date: '2026-02-01' }),
      buildCandidate('t3', 'charge-b', { amount: '10', currency: 'USD' }),
      buildCandidate('t4', 'charge-b', { amount: '10', currency: 'EUR' }),
    ];
    const chargeById = new Map([
      ['charge-a', buildCharge('charge-a')],
      ['charge-b', buildCharge('charge-b', { user_description: ' Custom description ' })],
    ]);

    const [chargeA, chargeB] = buildMergedChargeSnapshots(
      ['charge-a', 'charge-b'],
      candidates,
      chargeById,
    );

    expect(chargeA).toMatchObject({
      id: 'charge-a',
      description: 'Bank transfer',
      date: '2026-02-01',
      amount: { raw: -105, currency: 'ILS' },
    });
    // mixed currencies have no meaningful total
    expect(chargeB).toMatchObject({
      id: 'charge-b',
      description: 'Custom description',
      amount: null,
    });
  });
});

/** Says which charges have a locked ledger record; the code asks about some of them at a time */
function mockFrozenCharges(...frozenIds: string[]) {
  vi.mocked(findChargesWithFrozenRecords).mockImplementation(
    async chargeIds => new Set([...chargeIds].filter(id => frozenIds.includes(id))),
  );
}

describe('runManualAutomations', () => {
  beforeEach(() => {
    vi.mocked(mergeChargesExecutor).mockReset().mockResolvedValue(undefined);
    vi.mocked(findChargesWithFrozenRecords).mockReset().mockResolvedValue(new Set());
    vi.mocked(chargesEmptiedByMove).mockReset().mockResolvedValue([]);
    vi.mocked(degradeChargesAccountantApproval).mockReset().mockResolvedValue(new Map());
    vi.mocked(deleteChargesIfEmpty).mockReset().mockResolvedValue([]);
    vi.mocked(syncDeelDocuments).mockReset().mockResolvedValue({ charges: [], bookingIssues: [], notes: [] });
    vi.mocked(loadDeelPaymentMergeCandidates)
      .mockReset()
      .mockResolvedValue({ receipts: [], transfers: [], transferTransactions: [] });
    transaction.mockClear();
  });

  it('streams every change and a status per step', async () => {
    const charges = [buildCharge('charge-a'), buildCharge('charge-b')];
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([{ id: 'fee-1' }, { id: 'fee-2' }]),
        getReferenceMergeCandidates: vi
          .fn()
          .mockResolvedValue([
            buildCandidate('t1', 'charge-a', { amount: '-100' }),
            buildCandidate('t2', 'charge-b', { amount: '-1', is_fee: true }),
          ]),
        calculateCreditcardDebitDate: vi
          .fn()
          .mockResolvedValue([{ id: 'cc-1', debit_date_override: '2026-03-02' }]),
      },
      charges,
      { deelCredentials: { apiToken: 'token' } },
    );
    const deelCharge = buildCharge('deel-charge');
    vi.mocked(syncDeelDocuments).mockResolvedValue({
      charges: [{ charge: deelCharge, isNew: true, invoiceCount: 2 }],
      bookingIssues: [],
      notes: [],
    });

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(statuses(events)).toEqual([
      'FLAG_FOREIGN_FEES:RUNNING',
      'FLAG_FOREIGN_FEES:SUCCEEDED',
      'MERGE_CHARGES_BY_REFERENCE:RUNNING',
      'MERGE_CHARGES_BY_REFERENCE:SUCCEEDED',
      'MERGE_SWIFT_CHARGES:RUNNING',
      'MERGE_SWIFT_CHARGES:SUCCEEDED',
      'MERGE_TRANSFER_FEE_CHARGES:RUNNING',
      'MERGE_TRANSFER_FEE_CHARGES:SUCCEEDED',
      'MERGE_OWN_ACCOUNT_TRANSFERS:RUNNING',
      'MERGE_OWN_ACCOUNT_TRANSFERS:SUCCEEDED',
      'MERGE_INVOICE_PAYMENTS:RUNNING',
      'MERGE_INVOICE_PAYMENTS:SUCCEEDED',
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:RUNNING',
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:SUCCEEDED',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:RUNNING',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:SUCCEEDED',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:RUNNING',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:SUCCEEDED',
      'FILL_CREDITCARD_DEBIT_DATES:RUNNING',
      'FILL_CREDITCARD_DEBIT_DATES:SUCCEEDED',
      'MERGE_DIVIDEND_CORRECTION_CHARGES:RUNNING',
      'MERGE_DIVIDEND_CORRECTION_CHARGES:SUCCEEDED',
      'FETCH_DEEL_DOCUMENTS:RUNNING',
      'FETCH_DEEL_DOCUMENTS:SUCCEEDED',
      'MERGE_DEEL_PAYMENT_CHARGES:RUNNING',
      'MERGE_DEEL_PAYMENT_CHARGES:SUCCEEDED',
    ]);
    expect(events.filter(event => event.__typename !== 'ManualAutomationStepStatus')).toEqual([
      { __typename: 'ForeignFeeTransactionFlagged', transaction: 'fee-1' },
      { __typename: 'ForeignFeeTransactionFlagged', transaction: 'fee-2' },
      {
        __typename: 'ChargesMergedByReference',
        reference: 'REF-1',
        baseCharge: charges[0],
        mergedCharges: [expect.objectContaining({ id: 'charge-b', date: '2026-01-10' })],
      },
      { __typename: 'CreditcardDebitDateFilled', transaction: 'cc-1', debitDate: '2026-03-02' },
      { __typename: 'DeelChargeSynced', charge: deelCharge, isNew: true, invoiceCount: 2 },
    ]);
    expect(mergeChargesExecutor).toHaveBeenCalledWith(['charge-b'], 'charge-a', injector);
    expect(syncDeelDocuments).toHaveBeenCalledWith(injector);
    expect(
      events.find(
        event =>
          event.__typename === 'ManualAutomationStepStatus' &&
          event.step === 'FILL_CREDITCARD_DEBIT_DATES' &&
          event.state === 'SUCCEEDED',
      ),
    ).toMatchObject({ affectedCount: 1, errors: null });
    // the Deel step's RUNNING, synced charge and SUCCEEDED, then the Deel payments step's RUNNING
    // and SUCCEEDED
    expect(events.at(-3)).toMatchObject({ affectedCount: 1, errors: null });
    expect(events.at(-1)).toMatchObject({ affectedCount: 0, errors: null });
    expect(loadDeelPaymentMergeCandidates).toHaveBeenCalledWith(injector, 'owner-1');
  });

  it('skips the remaining steps once a step fails', async () => {
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockRejectedValue(new Error('DB is down')),
        getReferenceMergeCandidates: vi.fn(),
        calculateCreditcardDebitDate: vi.fn(),
      },
      [],
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(statuses(events)).toEqual([
      'FLAG_FOREIGN_FEES:RUNNING',
      'FLAG_FOREIGN_FEES:FAILED',
      'MERGE_CHARGES_BY_REFERENCE:SKIPPED',
      'MERGE_SWIFT_CHARGES:SKIPPED',
      'MERGE_TRANSFER_FEE_CHARGES:SKIPPED',
      'MERGE_OWN_ACCOUNT_TRANSFERS:SKIPPED',
      'MERGE_INVOICE_PAYMENTS:SKIPPED',
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:SKIPPED',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:SKIPPED',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:SKIPPED',
      'FILL_CREDITCARD_DEBIT_DATES:SKIPPED',
      'MERGE_DIVIDEND_CORRECTION_CHARGES:SKIPPED',
      'FETCH_DEEL_DOCUMENTS:SKIPPED',
      'MERGE_DEEL_PAYMENT_CHARGES:SKIPPED',
    ]);
    expect(events[1]).toMatchObject({ errors: ['DB is down'] });
    expect(syncDeelDocuments).not.toHaveBeenCalled();
  });

  it('marks the Deel step as not configured when the business has no Deel credentials', async () => {
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      [],
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(statuses(events).slice(-4)).toEqual([
      'FETCH_DEEL_DOCUMENTS:RUNNING',
      'FETCH_DEEL_DOCUMENTS:NOT_CONFIGURED',
      'MERGE_DEEL_PAYMENT_CHARGES:RUNNING',
      'MERGE_DEEL_PAYMENT_CHARGES:NOT_CONFIGURED',
    ]);
    expect(events.at(-3)).toMatchObject({ affectedCount: 0, errors: null });
    expect(events.at(-1)).toMatchObject({ affectedCount: 0, errors: null });
    expect(syncDeelDocuments).not.toHaveBeenCalled();
    expect(loadDeelPaymentMergeCandidates).not.toHaveBeenCalled();
  });

  it('completes the Deel step with errors for the credits it could not book', async () => {
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      [],
      { deelCredentials: { apiToken: 'token' } },
    );
    const deelCharge = buildCharge('deel-charge');
    const issue =
      'REC-0001: prepaid credits used not booked: they were held in EUR, but the receipt is paid in USD';
    vi.mocked(syncDeelDocuments).mockResolvedValue({
      charges: [{ charge: deelCharge, isNew: true, invoiceCount: 1 }],
      bookingIssues: [issue],
      notes: [],
    });

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(statuses(events).slice(-4)).toEqual([
      'FETCH_DEEL_DOCUMENTS:RUNNING',
      'FETCH_DEEL_DOCUMENTS:COMPLETED_WITH_ERRORS',
      // credits left to book by hand do not fail the pull, so its receipts are still matched
      'MERGE_DEEL_PAYMENT_CHARGES:RUNNING',
      'MERGE_DEEL_PAYMENT_CHARGES:SUCCEEDED',
    ]);
    expect(
      events.find(
        event =>
          event.__typename === 'ManualAutomationStepStatus' &&
          event.step === 'FETCH_DEEL_DOCUMENTS' &&
          event.state === 'COMPLETED_WITH_ERRORS',
      ),
    ).toMatchObject({ affectedCount: 1, errors: [issue] });
  });

  it('reports the Deel fee invoices waiting for their receipt as notes, and succeeds', async () => {
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      [],
      { deelCredentials: { apiToken: 'token' } },
    );
    const note =
      'INV-0002: a fee invoice of 0 that Deel has not issued a receipt for yet. If Deel paid it from prepaid credits, a later sync books those credits once the receipt is issued. Do not book them by hand';
    vi.mocked(syncDeelDocuments).mockResolvedValue({
      charges: [{ charge: buildCharge('deel-charge'), isNew: true, invoiceCount: 1 }],
      bookingIssues: [],
      notes: [note],
    });

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(
      events.find(
        event =>
          event.__typename === 'ManualAutomationStepStatus' &&
          event.step === 'FETCH_DEEL_DOCUMENTS' &&
          event.state !== 'RUNNING',
      ),
    ).toMatchObject({ state: 'SUCCEEDED', affectedCount: 1, errors: null, notes: [note] });
  });

  it('reports the underlying cause when the Deel step fails', async () => {
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      [],
      { deelCredentials: { apiToken: 'token' } },
    );
    vi.mocked(syncDeelDocuments).mockRejectedValue(
      new Error('Error fetching Deel invoices', {
        cause: new Error('Deel contract ID [c-1] not found in DB'),
      }),
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(statuses(events)).toEqual([
      'FLAG_FOREIGN_FEES:RUNNING',
      'FLAG_FOREIGN_FEES:SUCCEEDED',
      'MERGE_CHARGES_BY_REFERENCE:RUNNING',
      'MERGE_CHARGES_BY_REFERENCE:SUCCEEDED',
      'MERGE_SWIFT_CHARGES:RUNNING',
      'MERGE_SWIFT_CHARGES:SUCCEEDED',
      'MERGE_TRANSFER_FEE_CHARGES:RUNNING',
      'MERGE_TRANSFER_FEE_CHARGES:SUCCEEDED',
      'MERGE_OWN_ACCOUNT_TRANSFERS:RUNNING',
      'MERGE_OWN_ACCOUNT_TRANSFERS:SUCCEEDED',
      'MERGE_INVOICE_PAYMENTS:RUNNING',
      'MERGE_INVOICE_PAYMENTS:SUCCEEDED',
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:RUNNING',
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:SUCCEEDED',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:RUNNING',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:SUCCEEDED',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:RUNNING',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:SUCCEEDED',
      'FILL_CREDITCARD_DEBIT_DATES:RUNNING',
      'FILL_CREDITCARD_DEBIT_DATES:SUCCEEDED',
      'MERGE_DIVIDEND_CORRECTION_CHARGES:RUNNING',
      'MERGE_DIVIDEND_CORRECTION_CHARGES:SUCCEEDED',
      'FETCH_DEEL_DOCUMENTS:RUNNING',
      'FETCH_DEEL_DOCUMENTS:FAILED',
      'MERGE_DEEL_PAYMENT_CHARGES:SKIPPED',
    ]);
    expect(events.at(-2)).toMatchObject({
      errors: ['Error fetching Deel invoices: Deel contract ID [c-1] not found in DB'],
    });
  });

  it.each([
    [
      'a GraphQLError cause',
      new GraphQLError('Deel credentials not configured for this tenant'),
      'Error fetching Deel receipts: Deel credentials not configured for this tenant',
    ],
    [
      'a database error cause',
      Object.assign(new (class DatabaseError extends Error {})('duplicate key value violates unique constraint "deel_invoices_pkey"'), {
        table: 'deel_invoices',
      }),
      'Error fetching Deel receipts',
    ],
    [
      'a plain cause wrapping a database error',
      new Error('Error inserting Deel invoice record', {
        cause: new (class DatabaseError extends Error {})('relation "deel_invoices" does not exist'),
      }),
      'Error fetching Deel receipts: Error inserting Deel invoice record',
    ],
  ])('shows only the displayable part of %s', async (_, cause, expected) => {
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      [],
      { deelCredentials: { apiToken: 'token' } },
    );
    vi.mocked(syncDeelDocuments).mockRejectedValue(
      new Error('Error fetching Deel receipts', { cause }),
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(events.at(-2)).toMatchObject({ state: 'FAILED', errors: [expected] });
  });

  it('still reports a merge whose accountant-review flagging failed', async () => {
    vi.mocked(degradeChargesAccountantApproval).mockRejectedValue(new Error('no permission'));
    const charges = [buildCharge('charge-a'), buildCharge('charge-b')];
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi
          .fn()
          .mockResolvedValue([
            buildCandidate('t1', 'charge-a', { amount: '-100' }),
            buildCandidate('t2', 'charge-b', { amount: '-1', is_fee: true }),
          ]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      charges,
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    // the merge is already committed, so it must show up even though the next write failed
    expect(events).toContainEqual(
      expect.objectContaining({
        __typename: 'ChargesMergedByReference',
        baseCharge: charges[0],
      }),
    );
    expect(statuses(events)).toContain('MERGE_CHARGES_BY_REFERENCE:COMPLETED_WITH_ERRORS');
    expect(
      events.find(
        event =>
          event.__typename === 'ManualAutomationStepStatus' &&
          event.step === 'MERGE_CHARGES_BY_REFERENCE' &&
          event.state === 'COMPLETED_WITH_ERRORS',
      ),
    ).toMatchObject({
      affectedCount: 1,
      errors: [
        'Merged reference "REF-1" into charge ID=charge-a, but failed to flag it for accountant review: no permission',
      ],
    });
  });

  describe('securities withholding corrections', () => {
    // All values are made up. A dividend paid on ORIGINAL_DAY is cancelled and paid again, both
    // posted on POSTING_DAY under the original's trade date; their cash is debited on the original
    // day, and the commission comes back (a refund the bank does not flag as a fee) and is charged
    // again on the posting day.
    const POSTING_DAY = '2025-03-19';
    const ORIGINAL_DAY = '2024-11-04';
    const account = { bankNumber: 12, branchNumber: 600, accountNumber: 123_456 };
    const execution = (id: string, overrides: Record<string, unknown> = {}) => ({
      id,
      security: '7654321',
      bank_number: account.bankNumber,
      branch_number: account.branchNumber,
      account_number: account.accountNumber,
      trade_date: ORIGINAL_DAY,
      value_date: ORIGINAL_DAY,
      settlement_date: POSTING_DAY,
      trade_type: 'דבידנד תשלום',
      trade_currency: 'דולר ארה"ב',
      settlement_currency: 'דולר ארה"ב',
      trade_gross_value_trade_currency: '1000',
      net_value_trade_currency: '750',
      net_value_settlement_currency: '750',
      net_value_nis: '0',
      is_cancel_transaction: null,
      nv: '0',
      commissions_currency: 'שקל חדש',
      trade_commission_value_nis: '10',
      trade_commission_value_trade_currency: '0',
      ...overrides,
    });
    const executions = [
      execution('cancellation', {
        net_value_trade_currency: '-700',
        net_value_settlement_currency: '-700',
        trade_commission_value_nis: '-10',
        is_cancel_transaction: 'כן',
      }),
      execution('repayment'),
    ];
    const row = (
      id: string,
      chargeId: string,
      amount: string,
      overrides: Record<string, unknown> = {},
    ) => ({
      id,
      charge_id: chargeId,
      amount,
      currency: 'USD',
      event_date: POSTING_DAY,
      debit_date: ORIGINAL_DAY,
      debit_date_override: null,
      account_id: 'account-usd',
      source_description: 'דיבידנד 0007654321',
      source_reference: '99',
      is_fee: false,
      ...overrides,
    });
    const commission = (id: string, chargeId: string, amount: string) =>
      row(id, chargeId, amount, {
        currency: 'ILS',
        account_id: 'account-ils',
        debit_date: POSTING_DAY,
        source_description: Number(amount) > 0 ? 'CANC SEC FEE' : 'FSEC PYMNT FEE',
        source_reference: '7654321',
        is_fee: Number(amount) < 0,
      });

    function setUp(
      rows: ReturnType<typeof row>[],
      charges: IGetChargesByIdsResult[],
      overrides: { chargesProvider?: Record<string, unknown> } = {},
    ) {
      const getOwnerExecutionsByPostingDates = vi.fn().mockResolvedValue(executions);
      const getDividendCorrectionTransactions = vi.fn().mockResolvedValue(rows);
      const updateTransactions = vi.fn().mockImplementation(async () => {
        expect(inTransaction).toBe(true);
        return [];
      });
      const injector = buildInjector(
        {
          flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
          getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
          calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
          getDividendCorrectionTransactions,
        },
        charges,
        {
          securities: {
            getOwnerExecutionsByPostingDates,
            getAccountTuples: vi.fn().mockResolvedValue(
              new Map([
                ['account-usd', account],
                ['account-ils', account],
              ]),
            ),
          },
          transactions: { updateTransactions },
          chargesProvider: overrides.chargesProvider,
        },
      );
      return { injector, getDividendCorrectionTransactions, updateTransactions };
    }

    it('gathers a correction into the charge of the re-payment, and flags the refund as a fee', async () => {
      const charges = [
        buildCharge('charge-cancellation'),
        buildCharge('charge-repayment'),
        buildCharge('charge-commissions'),
      ];
      const { injector, getDividendCorrectionTransactions, updateTransactions } = setUp(
        [
          row('tx-cancellation', 'charge-cancellation', '-700'),
          row('tx-repayment', 'charge-repayment', '750'),
          commission('tx-refund', 'charge-commissions', '10'),
          commission('tx-commission', 'charge-commissions', '-10'),
        ],
        charges,
      );

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(events).toContainEqual(
        expect.objectContaining({
          __typename: 'ChargesMergedByReference',
          reference: `7654321 ${POSTING_DAY}`,
          baseCharge: charges[1],
          mergedCharges: [
            expect.objectContaining({ id: 'charge-cancellation' }),
            expect.objectContaining({ id: 'charge-commissions' }),
          ],
        }),
      );
      expect(events).toContainEqual(
        expect.objectContaining({
          step: 'MERGE_DIVIDEND_CORRECTION_CHARGES',
          state: 'SUCCEEDED',
          affectedCount: 1,
        }),
      );
      expect(updateTransactions).toHaveBeenCalledWith({
        transactionIds: ['tx-refund'],
        isFee: true,
      });
      expect(mergeChargesExecutor).toHaveBeenCalledWith(
        ['charge-cancellation', 'charge-commissions'],
        'charge-repayment',
        injector,
      );
      expect(degradeChargesAccountantApproval).toHaveBeenCalledWith(injector, [
        'charge-repayment',
        'charge-cancellation',
        'charge-commissions',
      ]);
      // the cash and the commissions of a correction move within the settlement window of its
      // posting date, which is not its trade date
      const { dates } = getDividendCorrectionTransactions.mock.calls[0]![0] as { dates: string[] };
      expect(dates).toContain(POSTING_DAY);
      expect(dates).not.toContain(ORIGINAL_DAY);
      expect(dates).toHaveLength(21);
    });

    it('moves a correction out of the charge of the original payment into a new charge', async () => {
      const newCharge = buildCharge('charge-new', { type: 'FOREIGN_SECURITIES' });
      const charges = [buildCharge('charge-original'), buildCharge('charge-commissions')];
      const generateCharge = vi.fn().mockImplementation(async () => {
        expect(inTransaction).toBe(true);
        charges.push(newCharge);
        return newCharge;
      });
      const { injector, updateTransactions } = setUp(
        [
          row('tx-original', 'charge-original', '700', { event_date: ORIGINAL_DAY }),
          row('tx-cancellation', 'charge-original', '-700'),
          row('tx-repayment', 'charge-original', '750'),
          commission('tx-refund', 'charge-commissions', '10'),
          commission('tx-commission', 'charge-commissions', '-10'),
        ],
        charges,
        { chargesProvider: { generateCharge } },
      );

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(generateCharge).toHaveBeenCalledWith({ ownerId: 'owner-1', type: 'FOREIGN_SECURITIES' });
      expect(updateTransactions).toHaveBeenCalledWith({
        transactionIds: ['tx-cancellation', 'tx-repayment'],
        chargeId: 'charge-new',
      });
      expect(mergeChargesExecutor).toHaveBeenCalledWith(['charge-commissions'], 'charge-new', injector);
      expect(degradeChargesAccountantApproval).toHaveBeenCalledWith(injector, [
        'charge-new',
        'charge-commissions',
        'charge-original',
      ]);
      expect(deleteChargesIfEmpty).toHaveBeenCalledWith(['charge-original'], injector, {
        keepChargeIds: ['charge-new'],
      });
      expect(events).toContainEqual(
        expect.objectContaining({
          __typename: 'ChargesMergedByReference',
          reference: `7654321 ${POSTING_DAY} (moved out of charge ID=charge-original: regenerate its ledger)`,
          baseCharge: newCharge,
        }),
      );
    });

    describe('with locked ledger records', () => {
      const gathered = [
        row('tx-cancellation', 'charge-cancellation', '-700'),
        row('tx-repayment', 'charge-repayment', '750'),
        commission('tx-refund', 'charge-commissions', '10'),
        commission('tx-commission', 'charge-commissions', '-10'),
      ];
      const gatheredCharges = () => [
        buildCharge('charge-cancellation'),
        buildCharge('charge-repayment'),
        buildCharge('charge-commissions'),
      ];
      const stepOf = (events: ManualAutomationEventProto[]) =>
        events.findLast(
          event =>
            event.__typename === 'ManualAutomationStepStatus' &&
            event.step === 'MERGE_DIVIDEND_CORRECTION_CHARGES',
        );

      it('gathers a correction into a charge that has them', async () => {
        mockFrozenCharges('charge-repayment');
        const { injector } = setUp(gathered, gatheredCharges());

        const events = await collect(runManualAutomations(injector, 'owner-1'));

        expect(mergeChargesExecutor).toHaveBeenCalledTimes(1);
        expect(stepOf(events)).toMatchObject({ state: 'SUCCEEDED', affectedCount: 1 });
      });

      it('leaves a correction whose merged charge has them, and says which', async () => {
        mockFrozenCharges('charge-commissions');
        const { injector, updateTransactions } = setUp(gathered, gatheredCharges());

        const events = await collect(runManualAutomations(injector, 'owner-1'));

        expect(mergeChargesExecutor).not.toHaveBeenCalled();
        expect(updateTransactions).not.toHaveBeenCalled();
        expect(stepOf(events)).toMatchObject({
          state: 'COMPLETED_WITH_ERRORS',
          errors: [expect.stringContaining('ID=charge-commissions has locked ledger records')],
        });
      });

      it.each([
        ['moves a correction out of a charge that has them and keeps other movements', [], 1],
        ['leaves it when the move would empty that charge', ['charge-original'], 0],
      ])('%s', async (_, emptied, affectedCount) => {
        mockFrozenCharges('charge-original');
        vi.mocked(chargesEmptiedByMove).mockResolvedValue(emptied);
        const charges = [buildCharge('charge-original'), buildCharge('charge-commissions')];
        const newCharge = buildCharge('charge-new', { type: 'FOREIGN_SECURITIES' });
        const generateCharge = vi.fn(async () => {
          charges.push(newCharge);
          return newCharge;
        });
        const { injector } = setUp(
          [
            row('tx-original', 'charge-original', '700', { event_date: ORIGINAL_DAY }),
            row('tx-cancellation', 'charge-original', '-700'),
            row('tx-repayment', 'charge-original', '750'),
            commission('tx-refund', 'charge-commissions', '10'),
            commission('tx-commission', 'charge-commissions', '-10'),
          ],
          charges,
          { chargesProvider: { generateCharge } },
        );

        const events = await collect(runManualAutomations(injector, 'owner-1'));

        expect(generateCharge).toHaveBeenCalledTimes(affectedCount);
        expect(stepOf(events)).toMatchObject({ affectedCount });
      });
    });

    it('changes nothing when a write fails, and reports the correction', async () => {
      vi.mocked(mergeChargesExecutor).mockRejectedValue(new Error('locked'));
      const charges = [
        buildCharge('charge-cancellation'),
        buildCharge('charge-repayment'),
        buildCharge('charge-commissions'),
      ];
      const { injector } = setUp(
        [
          row('tx-cancellation', 'charge-cancellation', '-700'),
          row('tx-repayment', 'charge-repayment', '750'),
          commission('tx-refund', 'charge-commissions', '10'),
          commission('tx-commission', 'charge-commissions', '-10'),
        ],
        charges,
      );

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(events).toContainEqual(
        expect.objectContaining({
          step: 'MERGE_DIVIDEND_CORRECTION_CHARGES',
          state: 'COMPLETED_WITH_ERRORS',
          affectedCount: 0,
          errors: [`Failed to gather the correction "7654321 ${POSTING_DAY}": locked`],
        }),
      );
    });
  });

  it('keeps going when a single merge fails', async () => {
    vi.mocked(mergeChargesExecutor).mockRejectedValue(new Error('locked'));
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi
          .fn()
          .mockResolvedValue([
            buildCandidate('t1', 'charge-a', { amount: '-100' }),
            buildCandidate('t2', 'charge-b', { amount: '-1', is_fee: true }),
          ]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      [buildCharge('charge-a'), buildCharge('charge-b')],
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(statuses(events)).toEqual([
      'FLAG_FOREIGN_FEES:RUNNING',
      'FLAG_FOREIGN_FEES:SUCCEEDED',
      'MERGE_CHARGES_BY_REFERENCE:RUNNING',
      'MERGE_CHARGES_BY_REFERENCE:COMPLETED_WITH_ERRORS',
      'MERGE_SWIFT_CHARGES:RUNNING',
      'MERGE_SWIFT_CHARGES:SUCCEEDED',
      'MERGE_TRANSFER_FEE_CHARGES:RUNNING',
      'MERGE_TRANSFER_FEE_CHARGES:SUCCEEDED',
      'MERGE_OWN_ACCOUNT_TRANSFERS:RUNNING',
      'MERGE_OWN_ACCOUNT_TRANSFERS:SUCCEEDED',
      'MERGE_INVOICE_PAYMENTS:RUNNING',
      'MERGE_INVOICE_PAYMENTS:SUCCEEDED',
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:RUNNING',
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:SUCCEEDED',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:RUNNING',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:SUCCEEDED',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:RUNNING',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:SUCCEEDED',
      'FILL_CREDITCARD_DEBIT_DATES:RUNNING',
      'FILL_CREDITCARD_DEBIT_DATES:SUCCEEDED',
      'MERGE_DIVIDEND_CORRECTION_CHARGES:RUNNING',
      'MERGE_DIVIDEND_CORRECTION_CHARGES:SUCCEEDED',
      'FETCH_DEEL_DOCUMENTS:RUNNING',
      'FETCH_DEEL_DOCUMENTS:NOT_CONFIGURED',
      'MERGE_DEEL_PAYMENT_CHARGES:RUNNING',
      'MERGE_DEEL_PAYMENT_CHARGES:NOT_CONFIGURED',
    ]);
    expect(events[3]).toMatchObject({
      affectedCount: 0,
      errors: ['Failed to merge reference "REF-1" into charge ID=charge-a: locked'],
    });
  });
  it('merges a bank transfer fee charge into the charge of its transfer', async () => {
    const charges = [buildCharge('transfer'), buildCharge('fee'), buildCharge('earlier')];
    const row = (overrides: Record<string, unknown>) => ({
      account_id: 'account-1',
      currency: 'ILS',
      event_date: '2026-12-15',
      charge_transaction_count: 1,
      reference_shared: false,
      ...overrides,
    });
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        getTransferFeeMergeCandidates: vi.fn().mockResolvedValue([
          // an earlier charge with fee and transfer under one reference: what the kind costs
          row({
            id: 'earlier-transfer',
            charge_id: 'earlier',
            kind: 'TO_OTHER',
            amount: '-800.00',
            event_date: '2026-11-08',
            source_reference: '491000001',
            source_description: "ACME TR' TO OTH",
            charge_transaction_count: 2,
            reference_shared: true,
          }),
          row({
            id: 'earlier-fee',
            charge_id: 'earlier',
            kind: 'FEE',
            amount: '-2.55',
            event_date: '2026-11-08',
            source_reference: '491000001',
            source_description: 'TRANS/DEP FEE',
            charge_transaction_count: 2,
            reference_shared: true,
          }),
          row({
            id: 'transfer-tx',
            charge_id: 'transfer',
            kind: 'TO_OTHER',
            amount: '-500.00',
            source_reference: '499000448',
            source_description: "ACME TR' TO OTH",
          }),
          row({
            id: 'fee-tx',
            charge_id: 'fee',
            kind: 'FEE',
            amount: '-2.55',
            source_reference: '34900661',
            source_description: 'TRANS/DEP FEE',
          }),
        ]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      charges,
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(mergeChargesExecutor).toHaveBeenCalledWith(['fee'], 'transfer', injector);
    expect(events).toContainEqual({
      __typename: 'ChargesMergedByReference',
      reference: '34900661',
      baseCharge: charges[0],
      mergedCharges: [
        {
          id: 'fee',
          description: 'TRANS/DEP FEE',
          date: '2026-12-15',
          amount: expect.objectContaining({ raw: -2.55, currency: 'ILS' }),
        },
      ],
    });
    expect(events).toContainEqual(
      expect.objectContaining({
        step: 'MERGE_TRANSFER_FEE_CHARGES',
        state: 'SUCCEEDED',
        affectedCount: 1,
      }),
    );
  });

  it('merges a SWIFT fee charge into its transfer charge', async () => {
    const charges = [buildCharge('transfer'), buildCharge('swift')];
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        getSwiftMergeCandidates: vi.fn().mockResolvedValue([
          {
            id: 'fee',
            charge_id: 'swift',
            amount: '-7.50',
            currency: 'USD',
            event_date: '2026-11-16',
            source_description: 'Swift Fee: ACME',
            swift_reference: 'SWIFT-REF',
            transfer_charge_id: 'transfer',
            amount_match: true,
            name_match: true,
          },
        ]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      charges,
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(mergeChargesExecutor).toHaveBeenCalledWith(['swift'], 'transfer', injector);
    expect(events).toContainEqual({
      __typename: 'ChargesMergedByReference',
      reference: 'SWIFT-REF',
      baseCharge: charges[0],
      mergedCharges: [
        {
          id: 'swift',
          description: 'Swift Fee: ACME',
          date: '2026-11-16',
          amount: expect.objectContaining({ raw: -7.5, currency: 'USD' }),
        },
      ],
    });
    expect(events).toContainEqual(
      expect.objectContaining({ step: 'MERGE_SWIFT_CHARGES', state: 'SUCCEEDED', affectedCount: 1 }),
    );
  });

  it('merges the invoice a bank transfer names into the transfer charge', async () => {
    const charges = [buildCharge('transfer'), buildCharge('invoice')];
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
        getTransferOrdersForDocumentMatch: vi.fn().mockResolvedValue([
          {
            order_id: 'order',
            charge_id: 'transfer',
            business_id: 'supplier',
            amount: '1500.00',
            currency: 'EUR',
            reference: 'Invoice EX-100',
            payment_details: null,
          },
        ]),
        getUnpaidDocumentsForTransferMatch: vi.fn().mockResolvedValue([
          {
            id: 'document',
            charge_id: 'invoice',
            serial_number: 'EX-100',
            creditor_id: 'supplier',
            total_amount: 1500,
            currency_code: 'EUR',
            document_date: '2026-11-01',
          },
        ]),
      },
      charges,
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(mergeChargesExecutor).toHaveBeenCalledWith(['invoice'], 'transfer', injector);
    expect(events).toContainEqual({
      __typename: 'ChargesMergedByReference',
      reference: 'EX-100',
      baseCharge: charges[0],
      mergedCharges: [
        {
          id: 'invoice',
          description: 'Document EX-100',
          date: '2026-11-01',
          amount: expect.objectContaining({ raw: -1500, currency: 'EUR' }),
        },
      ],
    });
    expect(events).toContainEqual(
      expect.objectContaining({
        step: 'MERGE_TRANSFER_ORDER_DOCUMENTS',
        state: 'SUCCEEDED',
        affectedCount: 1,
      }),
    );
  });

  describe('own transfers and invoice payments', () => {
    const noOtherWork = {
      flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
      getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
      calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
    };

    function ownTransfer(withdrawal: string, deposit: string): OwnTransfer {
      return {
        withdrawalId: withdrawal,
        withdrawalChargeId: `charge-${withdrawal}`,
        withdrawalCounterpartyId: 'bank',
        depositId: deposit,
        depositChargeId: `charge-${deposit}`,
        depositCounterpartyId: 'wallet',
        candidate: {
          withdrawal_id: withdrawal,
          withdrawal_charge_id: `charge-${withdrawal}`,
          withdrawal_business_id: null,
          withdrawal_origin: 'PAYONEER',
          withdrawal_reference: `ref-${withdrawal}`,
          withdrawal_description: null,
          withdrawal_date: '2024-03-04',
          withdrawal_amount: '-980.00',
          currency: 'USD',
          withdrawal_charge_main_transactions: 1,
          deposit_id: deposit,
          deposit_charge_id: `charge-${deposit}`,
          deposit_business_id: null,
          deposit_origin: 'POALIM',
          deposit_description: 'Transfer EXAMPLE SOF',
          deposit_date: '2024-03-06',
          deposit_amount: '972.50',
          deposit_charge_fees: '7.50',
          deposit_charge_main_transactions: 1,
          has_documents: false,
        },
      };
    }

    it('merges a deposit into its withdrawal with both counterparties, in one transaction', async () => {
      const charges = [buildCharge('charge-w1'), buildCharge('charge-d1')];
      const updateTransactions = vi.fn(async () => {
        expect(inTransaction).toBe(true);
      });
      vi.mocked(mergeChargesExecutor).mockImplementation(async () => {
        expect(inTransaction).toBe(true);
      });
      const injector = buildInjector(noOtherWork, charges, {
        ownTransfers: [ownTransfer('w1', 'd1')],
        transactions: { updateTransactions },
      });

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(updateTransactions.mock.calls).toEqual([
        [{ transactionIds: ['w1'], businessId: 'bank' }],
        [{ transactionIds: ['d1'], businessId: 'wallet' }],
      ]);
      expect(mergeChargesExecutor).toHaveBeenCalledWith(['charge-d1'], 'charge-w1', injector);
      expect(events).toContainEqual({
        __typename: 'ChargesMergedByReference',
        reference: 'ref-w1',
        baseCharge: charges[0],
        mergedCharges: [
          {
            id: 'charge-d1',
            description: 'Transfer EXAMPLE SOF',
            date: '2024-03-06',
            amount: expect.objectContaining({ raw: 972.5, currency: 'USD' }),
          },
        ],
      });
    });

    it('keeps the charge of the deposit when only that one has a description', async () => {
      const injector = buildInjector(
        noOtherWork,
        [buildCharge('charge-w1'), buildCharge('charge-d1', { user_description: 'Savings' })],
        { ownTransfers: [ownTransfer('w1', 'd1')] },
      );

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(mergeChargesExecutor).toHaveBeenCalledWith(['charge-w1'], 'charge-d1', injector);
      expect(events).toContainEqual(
        expect.objectContaining({
          __typename: 'ChargesMergedByReference',
          mergedCharges: [
            expect.objectContaining({
              id: 'charge-w1',
              amount: expect.objectContaining({ raw: -980, currency: 'USD' }),
            }),
          ],
        }),
      );
    });

    describe('equal transfers', () => {
      const row = (id: string, amount: string, reference: string, isFee = false) => ({
        id,
        account_id: amount.startsWith('-980') ? 'wallet-account' : 'bank-account',
        amount,
        currency: 'USD',
        event_date: '2024-03-04',
        debit_date: '2024-03-04',
        debit_date_override: null,
        is_fee: isFee,
        source_reference: reference,
        source_description: 'Example',
      });
      // both fees came in on the charge of the second deposit
      const transactionsByCharge: Record<string, unknown[]> = {
        'charge-w1': [row('w1', '-980.00', '101')],
        'charge-w2': [row('w2', '-980.00', '102')],
        'charge-d1': [row('d1', '972.50', '201')],
        'charge-d2': [
          row('d2', '972.50', '202'),
          row('fee1', '-7.50', 'F1', true),
          row('fee2', '-7.50', 'F2', true),
        ],
      };
      const ownTransfers = [
        ownTransfer('w1', 'd1'),
        ownTransfer('w1', 'd2'),
        ownTransfer('w2', 'd1'),
        ownTransfer('w2', 'd2'),
      ];
      const charges = ['w1', 'w2', 'd1', 'd2'].map(id => buildCharge(`charge-${id}`));
      const transactionsByChargeIDLoader = {
        load: async (id: string) => transactionsByCharge[id] ?? [],
      };

      it('gives each deposit one fee, then merges the pairs and notes how they were paired', async () => {
        const updateTransactions = vi.fn(async () => {
          expect(inTransaction).toBe(true);
          expect(mergeChargesExecutor).toHaveBeenCalledTimes(
            updateTransactions.mock.calls.length > 3 ? 1 : 0,
          );
        });
        const injector = buildInjector(noOtherWork, charges, {
          ownTransfers,
          transactions: { updateTransactions, transactionsByChargeIDLoader },
        });

        const events = await collect(runManualAutomations(injector, 'owner-1'));

        expect(updateTransactions.mock.calls[0]).toEqual([
          { transactionIds: ['fee1'], chargeId: 'charge-d1' },
        ]);
        expect(degradeChargesAccountantApproval).toHaveBeenCalledWith(injector, [
          'charge-d2',
          'charge-d1',
        ]);
        expect(vi.mocked(mergeChargesExecutor).mock.calls).toEqual([
          [['charge-d1'], 'charge-w1', injector],
          [['charge-d2'], 'charge-w2', injector],
        ]);
        expect(events).toContainEqual(
          expect.objectContaining({
            step: 'MERGE_OWN_ACCOUNT_TRANSFERS',
            state: 'SUCCEEDED',
            affectedCount: 2,
            notes: [
              expect.stringContaining('Paired the withdrawals "ref-w1", "ref-w2"'),
              expect.stringContaining('bank fees of the withdrawals "ref-w1", "ref-w2"'),
            ],
          }),
        );
      });

      it('merges none of them when the fees could not be moved', async () => {
        const injector = buildInjector(noOtherWork, charges, {
          ownTransfers,
          transactions: {
            updateTransactions: vi.fn().mockRejectedValue(new Error('No connection')),
            transactionsByChargeIDLoader,
          },
        });

        const events = await collect(runManualAutomations(injector, 'owner-1'));

        expect(mergeChargesExecutor).not.toHaveBeenCalled();
        expect(events).toContainEqual(
          expect.objectContaining({
            step: 'MERGE_OWN_ACCOUNT_TRANSFERS',
            state: 'COMPLETED_WITH_ERRORS',
            errors: [expect.stringContaining('No connection')],
            notes: null,
          }),
        );
      });
    });

    it('sets the counterparties of transfers it cannot pair, and reports that they need a person', async () => {
      const charges = ['w1', 'w2', 'd1', 'd2'].map(id => buildCharge(`charge-${id}`));
      const injector = buildInjector(noOtherWork, charges, {
        ownTransfers: [
          ownTransfer('w1', 'd1'),
          ownTransfer('w1', 'd2'),
          ownTransfer('w2', 'd1'),
          ownTransfer('w2', 'd2'),
        ],
      });

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(mergeChargesExecutor).not.toHaveBeenCalled();
      expect(events.filter(event => event.__typename === 'OwnTransferCounterpartySet')).toHaveLength(4);
      expect(degradeChargesAccountantApproval).toHaveBeenCalledWith(injector, ['charge-w1']);
      expect(events).toContainEqual(
        expect.objectContaining({
          step: 'MERGE_OWN_ACCOUNT_TRANSFERS',
          state: 'COMPLETED_WITH_ERRORS',
          affectedCount: 4,
          errors: [expect.stringContaining('ref-w1'), expect.stringContaining('ref-w2')],
        }),
      );
    });

    it('merges a payment into the charge of the invoice it names', async () => {
      const charges = [buildCharge('payment'), buildCharge('invoice')];
      const updateTransactions = vi.fn();
      const injector = buildInjector(
        {
          ...noOtherWork,
          getInvoicePaymentCandidates: vi.fn().mockResolvedValue([
            {
              id: 'p1',
              charge_id: 'payment',
              business_id: null,
              currency: 'USD',
              event_date: '2024-03-04',
              amount: '1500.00',
              source_description: 'Payment from ACME | 10234',
              invoice_number: '10234',
              invoice_charge_id: 'invoice',
              customer_id: 'customer',
            },
          ]),
        },
        charges,
        { transactions: { updateTransactions } },
      );

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(updateTransactions).toHaveBeenCalledWith({
        transactionIds: ['p1'],
        businessId: 'customer',
      });
      expect(mergeChargesExecutor).toHaveBeenCalledWith(['payment'], 'invoice', injector);
      expect(events).toContainEqual(
        expect.objectContaining({
          __typename: 'ChargesMergedByReference',
          reference: '10234',
          baseCharge: charges[1],
        }),
      );
    });

    it('leaves a transfer between two charges with locked records as it is', async () => {
      mockFrozenCharges('charge-w1', 'charge-d1');
      const injector = buildInjector(
        noOtherWork,
        [buildCharge('charge-w1'), buildCharge('charge-d1')],
        { ownTransfers: [ownTransfer('w1', 'd1')] },
      );

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(mergeChargesExecutor).not.toHaveBeenCalled();
      expect(events.some(event => event.__typename !== 'ManualAutomationStepStatus')).toBe(false);
    });

    it('keeps the charge of the deposit when that one has locked records', async () => {
      mockFrozenCharges('charge-d1');
      const injector = buildInjector(
        noOtherWork,
        [buildCharge('charge-w1'), buildCharge('charge-d1')],
        { ownTransfers: [ownTransfer('w1', 'd1')] },
      );

      await collect(runManualAutomations(injector, 'owner-1'));

      expect(mergeChargesExecutor).toHaveBeenCalledWith(['charge-w1'], 'charge-d1', injector);
    });

    it.each([
      ['description', { user_description: 'Savings' }, []],
      ['tags', {}, ['charge-w1']],
    ])('reports it when that would lose the %s of the withdrawal', async (_, details, tagged) => {
      mockFrozenCharges('charge-d1');
      const injector = buildInjector(
        noOtherWork,
        [
          buildCharge('charge-w1', details),
          buildCharge('charge-d1', { user_description: 'Transfer' }),
        ],
        { ownTransfers: [ownTransfer('w1', 'd1')], taggedChargeIds: tagged },
      );

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(mergeChargesExecutor).not.toHaveBeenCalled();
      expect(events).toContainEqual(
        expect.objectContaining({
          step: 'MERGE_OWN_ACCOUNT_TRANSFERS',
          errors: [expect.stringContaining('has a description or tags')],
        }),
      );
    });
  });

  describe('Deel payment charges', () => {
    const deelReceipt = {
      chargeId: 'receipt-charge',
      paymentId: 'payment-1',
      currency: 'USD',
      totalCents: 250_000,
      date: '2026-04-01' as const,
    };
    const deelTransfer = {
      chargeId: 'transfer-charge',
      transactionId: 'transfer',
      currency: 'USD',
      amountCents: -250_000,
      date: '2026-04-03' as const,
    };
    const transferTransactions = [
      buildCandidate('transfer', 'transfer-charge', {
        amount: '-2500.00',
        currency: 'USD',
        event_date: '2026-04-03',
        source_description: 'Transfer to payroll provider',
      }),
    ];

    function buildDeelInjector(charges: IGetChargesByIdsResult[]) {
      return buildInjector(
        {
          flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
          getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
          calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
        },
        charges,
        { deelCredentials: { apiToken: 'token' } },
      );
    }

    function deelStepStatus(events: ManualAutomationEventProto[]) {
      return events.findLast(
        event =>
          event.__typename === 'ManualAutomationStepStatus' &&
          event.step === 'MERGE_DEEL_PAYMENT_CHARGES',
      );
    }

    it('merges the bank transfer charge into the Deel payment charge, in one transaction', async () => {
      const charges = [
        buildCharge('receipt-charge', { accountant_status: 'APPROVED' }),
        buildCharge('transfer-charge'),
      ];
      const degradedReceiptCharge = { ...charges[0], accountant_status: 'PENDING' as const };
      const injector = buildDeelInjector(charges);
      vi.mocked(loadDeelPaymentMergeCandidates).mockResolvedValue({
        receipts: [deelReceipt],
        transfers: [deelTransfer],
        transferTransactions,
      });
      const ranInTransaction: string[] = [];
      vi.mocked(mergeChargesExecutor).mockImplementation(async () => {
        if (inTransaction) ranInTransaction.push('merge');
      });
      vi.mocked(degradeChargesAccountantApproval).mockImplementation(async () => {
        if (inTransaction) ranInTransaction.push('degrade');
        return new Map([['receipt-charge', degradedReceiptCharge]]);
      });

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(transaction).toHaveBeenCalledTimes(1);
      expect(ranInTransaction).toEqual(['merge', 'degrade']);
      expect(mergeChargesExecutor).toHaveBeenCalledWith(
        ['transfer-charge'],
        'receipt-charge',
        injector,
      );
      expect(degradeChargesAccountantApproval).toHaveBeenCalledWith(injector, [
        'receipt-charge',
        'transfer-charge',
      ]);
      expect(events).toContainEqual({
        __typename: 'ChargesMergedByReference',
        reference: 'payment-1',
        baseCharge: degradedReceiptCharge,
        mergedCharges: [
          {
            id: 'transfer-charge',
            description: 'Transfer to payroll provider',
            date: '2026-04-03',
            amount: expect.objectContaining({ raw: -2500, currency: 'USD' }),
          },
        ],
      });
      expect(deelStepStatus(events)).toMatchObject({
        state: 'SUCCEEDED',
        affectedCount: 1,
        errors: null,
      });
    });

    it('reports an ambiguous Deel payment and merges nothing', async () => {
      const injector = buildDeelInjector([]);
      vi.mocked(loadDeelPaymentMergeCandidates).mockResolvedValue({
        receipts: [deelReceipt],
        transfers: [deelTransfer, { ...deelTransfer, chargeId: 'other-transfer-charge' }],
        transferTransactions,
      });

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(mergeChargesExecutor).not.toHaveBeenCalled();
      expect(deelStepStatus(events)).toMatchObject({
        state: 'COMPLETED_WITH_ERRORS',
        affectedCount: 0,
        errors: [
          'Skipping Deel payment "payment-1" (charge ID=receipt-charge): 2 bank transfers match it (charge IDs transfer-charge, other-transfer-charge); merge the right one by hand',
        ],
      });
    });

    it('reports a Deel payment merge as failed when its re-flagging fails, as both roll back', async () => {
      vi.mocked(degradeChargesAccountantApproval).mockRejectedValue(new Error('no permission'));
      const injector = buildDeelInjector([
        buildCharge('receipt-charge'),
        buildCharge('transfer-charge'),
      ]);
      vi.mocked(loadDeelPaymentMergeCandidates).mockResolvedValue({
        receipts: [deelReceipt],
        transfers: [deelTransfer],
        transferTransactions,
      });

      const events = await collect(runManualAutomations(injector, 'owner-1'));

      expect(events.some(event => event.__typename === 'ChargesMergedByReference')).toBe(false);
      expect(deelStepStatus(events)).toMatchObject({
        state: 'COMPLETED_WITH_ERRORS',
        affectedCount: 0,
        errors: [
          'Failed to merge reference "payment-1" into charge ID=receipt-charge: no permission',
        ],
      });
    });
  });

  it('fills empty addresses and placeholder countries, and only proposes the rest', async () => {
    const order = {
      beneficiary_street: 'MARKET ST',
      beneficiary_building_number: '00575',
      beneficiary_city: 'SAN FRANCISCO',
      beneficiary_zip_code: '94105',
      beneficiary_country: 'UNITED STATES',
      beneficiary_country_code: 'USA',
    };
    const candidates = [
      // nothing typed yet: filled, country included, read from the bank's name for it
      {
        business_id: 'empty',
        order_id: 'order-1',
        owner_id: 'owner-1',
        ...order,
        beneficiary_country_code: null,
        business_address: null,
        business_city: null,
        business_zip_code: null,
        business_country: 'GAB',
      },
      // a typed address that differs: the placeholder country is replaced, the address proposed
      {
        business_id: 'typed',
        order_id: 'order-2',
        owner_id: 'owner-1',
        ...order,
        business_address: '1 Other Rd',
        business_city: 'Oakland',
        business_zip_code: null,
        business_country: 'GAB',
      },
      // the same address in other words, but a real country that differs: only proposed
      {
        business_id: 'country',
        order_id: 'order-3',
        owner_id: 'owner-1',
        ...order,
        business_address: '575 Market St.',
        business_city: 'San Francisco',
        business_zip_code: '94105',
        business_country: 'ISR',
      },
      // already the bank's details: nothing at all
      {
        business_id: 'same',
        order_id: 'order-4',
        owner_id: 'owner-1',
        ...order,
        business_address: 'Market St 575',
        business_city: 'San Francisco',
        business_zip_code: '94105',
        business_country: 'USA',
      },
    ];
    const fillBusinessDetailsFromTransferOrder = vi.fn(
      async (params: { businessId: string; address: string | null; city: string | null; zipCode: string | null; country: string | null }) => {
        const candidate = candidates.find(c => c.business_id === params.businessId)!;
        return {
          id: params.businessId,
          address: candidate.business_address ?? params.address,
          city: candidate.business_city ?? params.city,
          zip_code: candidate.business_zip_code ?? params.zipCode,
          country: candidate.business_country === 'GAB' ? (params.country ?? 'GAB') : candidate.business_country,
        };
      },
    );
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      [],
      {
        transferOrders: {
          getBusinessEnrichmentCandidates: vi.fn().mockResolvedValue(candidates),
          fillBusinessDetailsFromTransferOrder,
        },
      },
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(fillBusinessDetailsFromTransferOrder.mock.calls.map(([params]) => params)).toEqual([
      {
        businessId: 'empty',
        paddedAddress: null,
        address: 'MARKET ST 575',
        city: 'SAN FRANCISCO',
        zipCode: '94105',
        country: 'USA',
      },
      {
        businessId: 'typed',
        paddedAddress: null,
        address: null,
        city: null,
        zipCode: null,
        country: 'USA',
      },
    ]);
    expect(events.filter(event => event.__typename === 'BusinessDetailsOverrideProposed')).toEqual([
      {
        __typename: 'BusinessDetailsOverrideProposed',
        business: 'typed',
        ownerId: 'owner-1',
        current: { address: '1 Other Rd', city: 'Oakland', zipCode: null, country: 'USA' },
        proposed: {
          address: 'MARKET ST 575',
          city: 'SAN FRANCISCO',
          zipCode: '94105',
          country: 'USA',
        },
      },
      {
        __typename: 'BusinessDetailsOverrideProposed',
        business: 'country',
        ownerId: 'owner-1',
        current: {
          address: '575 Market St.',
          city: 'San Francisco',
          zipCode: '94105',
          country: 'ISR',
        },
        proposed: {
          address: 'MARKET ST 575',
          city: 'SAN FRANCISCO',
          zipCode: '94105',
          country: 'USA',
        },
      },
    ]);
    // proposals change nothing, so only the two fills count
    expect(
      events.find(
        event =>
          event.__typename === 'ManualAutomationStepStatus' &&
          event.step === 'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS' &&
          event.state === 'SUCCEEDED',
      ),
    ).toMatchObject({ affectedCount: 2 });
  });

  it('does not offer a bank address a person ignored for the business', async () => {
    const candidate = {
      business_id: 'typed',
      order_id: 'order-1',
      owner_id: 'owner-1',
      beneficiary_street: 'MARKET ST',
      beneficiary_building_number: '00575',
      beneficiary_city: 'SAN FRANCISCO',
      beneficiary_zip_code: '94105',
      beneficiary_country: 'UNITED STATES',
      beneficiary_country_code: 'USA',
      business_address: '1 Other Rd',
      business_city: 'Oakland',
      business_zip_code: null,
      business_country: 'USA',
    };
    const ignoredFingerprint = addressFingerprint({
      address: 'Market St 575',
      city: 'San Francisco',
      zipCode: '94105',
      country: 'USA',
    });
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
        getAddressSuggestionDismissals: vi
          .fn()
          .mockResolvedValue(new Map([['typed', new Set([ignoredFingerprint])]])),
      },
      [],
      {
        transferOrders: {
          getBusinessEnrichmentCandidates: vi.fn().mockResolvedValue([candidate]),
          fillBusinessDetailsFromTransferOrder: vi.fn(),
        },
      },
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(events.some(event => event.__typename === 'BusinessDetailsOverrideProposed')).toBe(
      false,
    );
  });
});
