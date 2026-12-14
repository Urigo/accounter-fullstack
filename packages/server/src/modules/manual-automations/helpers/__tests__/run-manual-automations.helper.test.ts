import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChargeTypeEnum } from '../../../../shared/enums.js';
import { degradeChargesAccountantApproval } from '../../../accountant-approval/helpers/degrade-charges.helper.js';
import { forgetDerivedChargeType, getChargeType } from '../../../charges/helpers/charge-type.js';
import {
  getChargeBusinesses,
  getChargeDocumentsMeta,
} from '../../../charges/helpers/common.helper.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { mergeChargesExecutor } from '../../../charges/helpers/merge-charges.helper.js';
import { forgetChargeValidation } from '../../../charges/helpers/validate.helper.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../../charges/types.js';
import { syncDeelDocuments } from '../../../deel/helpers/sync-deel-documents.helper.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { ProviderCredentialsProvider } from '../../../provider-credentials/providers/provider-credentials.provider.js';
import {
  autoLinkCreditCardStatements,
  type AutoLinkedStatements,
  type AutoLinkOutcome,
} from '../../../transactions/helpers/link-creditcard-statements.helper.js';
import { CreditCardStatementsProvider } from '../../../transactions/providers/creditcard-statements.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { TransferOrdersProvider } from '../../../transactions/providers/transfer-orders.provider.js';
import { ManualAutomationsProvider } from '../../providers/manual-automations.provider.js';
import type { IGetReferenceMergeCandidatesResult } from '../../types.js';
import { addressFingerprint } from '../business-details-from-transfer-order.helper.js';
import { loadDeelPaymentMergeCandidates } from '../load-deel-payment-candidates.helper.js';
import {
  buildMergedChargeSnapshots,
  creditcardLinksChangeAccounting,
  runManualAutomations,
  type ManualAutomationEventProto,
} from '../run-manual-automations.helper.js';

vi.mock('../../../charges/helpers/merge-charges.helper.js', () => ({
  mergeChargesExecutor: vi.fn(),
}));
vi.mock('../../../accountant-approval/helpers/degrade-charges.helper.js', () => ({
  degradeChargesAccountantApproval: vi.fn(),
}));
vi.mock('../../../deel/helpers/sync-deel-documents.helper.js', () => ({
  syncDeelDocuments: vi.fn(),
}));
vi.mock('../../../transactions/helpers/link-creditcard-statements.helper.js', () => ({
  autoLinkCreditCardStatements: vi.fn(),
}));
vi.mock('../../../charges/helpers/common.helper.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../charges/helpers/common.helper.js')>()),
  getChargeBusinesses: vi.fn(),
  getChargeDocumentsMeta: vi.fn(),
}));
vi.mock('../../../charges/helpers/charge-type.js', () => ({
  getChargeType: vi.fn(),
  forgetDerivedChargeType: vi.fn(),
}));
vi.mock('../../../charges/helpers/validate.helper.js', () => ({
  forgetChargeValidation: vi.fn(),
}));

function linkingRun(
  linked: AutoLinkedStatements[],
  outcome: Partial<AutoLinkOutcome> = {},
): AsyncGenerator<AutoLinkedStatements, AutoLinkOutcome, undefined> {
  return (async function* () {
    yield* linked;
    return { linkedCount: linked.length, errors: [], ...outcome };
  })();
}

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
  /** No transfers naming invoices when left out */
  getTransferOrdersForDocumentMatch?: ReturnType<typeof vi.fn>;
  getUnpaidDocumentsForTransferMatch?: ReturnType<typeof vi.fn>;
  calculateCreditcardDebitDate: ReturnType<typeof vi.fn>;
  /** No ignored bank addresses when left out */
  getAddressSuggestionDismissals?: ReturnType<typeof vi.fn>;
};

function buildInjector(
  manualAutomationsProvider: ManualAutomationsProviderMock,
  charges: IGetChargesByIdsResult[],
  {
    deelCredentials = null,
    transferOrders = {},
  }: {
    deelCredentials?: { apiToken: string } | null;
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
        getTransferOrdersForDocumentMatch: vi.fn().mockResolvedValue([]),
        getUnpaidDocumentsForTransferMatch: vi.fn().mockResolvedValue([]),
        getAddressSuggestionDismissals: vi.fn().mockResolvedValue(new Map()),
        ...manualAutomationsProvider,
      },
    ],
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: 'owner-1',
          financialAccounts: { creditCardIds: ['issuer-1'] },
        }),
      },
    ],
    [
      ChargesProvider,
      {
        getChargeByIdLoader: {
          loadMany: async (ids: string[]) =>
            ids.map(id => charges.find(charge => charge.id === id)),
        },
      },
    ],
    [TransactionsProvider, { transactionByIdLoader: { clear: vi.fn() } }],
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
    [BusinessesProvider, { invalidateBusinessById: vi.fn() }],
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

describe('runManualAutomations', () => {
  beforeEach(() => {
    vi.mocked(mergeChargesExecutor).mockReset().mockResolvedValue(undefined);
    vi.mocked(degradeChargesAccountantApproval).mockReset().mockResolvedValue(new Map());
    vi.mocked(syncDeelDocuments).mockReset().mockResolvedValue({ charges: [], bookingIssues: [] });
    vi.mocked(loadDeelPaymentMergeCandidates)
      .mockReset()
      .mockResolvedValue({ receipts: [], transfers: [], transferTransactions: [] });
    vi.mocked(autoLinkCreditCardStatements)
      .mockReset()
      .mockImplementation(() => linkingRun([]));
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
    });
    const linkedStatement = {
      cardAccountId: 'card-1',
      currency: 'ILS',
      debitDate: '2026-03-02' as const,
      bankTransactionId: 'bank-1',
      linkMethod: 'REFERENCE' as const,
      confirmed: true,
    };
    vi.mocked(autoLinkCreditCardStatements).mockImplementation(() =>
      linkingRun([
        {
          bankTransactionId: 'bank-1',
          chargeId: 'charge-card',
          method: 'REFERENCE',
          statements: [linkedStatement],
          changesAccounting: false,
        },
      ]),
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
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:RUNNING',
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:SUCCEEDED',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:RUNNING',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:SUCCEEDED',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:RUNNING',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:SUCCEEDED',
      'FILL_CREDITCARD_DEBIT_DATES:RUNNING',
      'FILL_CREDITCARD_DEBIT_DATES:SUCCEEDED',
      'LINK_CREDITCARD_STATEMENTS:RUNNING',
      'LINK_CREDITCARD_STATEMENTS:SUCCEEDED',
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
      {
        __typename: 'CreditcardStatementsLinked',
        bankTransaction: 'bank-1',
        method: 'REFERENCE',
        statements: [linkedStatement],
        degradedCharge: null,
      },
      { __typename: 'DeelChargeSynced', charge: deelCharge, isNew: true, invoiceCount: 2 },
    ]);
    expect(mergeChargesExecutor).toHaveBeenCalledWith(['charge-b'], 'charge-a', injector);
    expect(syncDeelDocuments).toHaveBeenCalledWith(injector);
    expect(
      injector.get(ManualAutomationsProvider).calculateCreditcardDebitDate,
    ).toHaveBeenCalledWith({ ownerId: 'owner-1', creditCardBusinessIds: ['issuer-1'] });
    expect(autoLinkCreditCardStatements).toHaveBeenCalledWith(injector, {
      ownerId: 'owner-1',
      creditCardBusinessIds: ['issuer-1'],
      assessLink: expect.any(Function),
    });
    // the link changed nothing the accountant approved
    expect(degradeChargesAccountantApproval).not.toHaveBeenCalledWith(injector, ['charge-card']);
    // linking step status, then the Deel step's RUNNING, synced charge and SUCCEEDED, then the
    // Deel payments step's RUNNING and SUCCEEDED
    expect(events.at(-6)).toMatchObject({
      step: 'LINK_CREDITCARD_STATEMENTS',
      affectedCount: 1,
      errors: null,
    });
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
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:SKIPPED',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:SKIPPED',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:SKIPPED',
      'FILL_CREDITCARD_DEBIT_DATES:SKIPPED',
      'LINK_CREDITCARD_STATEMENTS:SKIPPED',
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
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:RUNNING',
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:SUCCEEDED',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:RUNNING',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:SUCCEEDED',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:RUNNING',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:SUCCEEDED',
      'FILL_CREDITCARD_DEBIT_DATES:RUNNING',
      'FILL_CREDITCARD_DEBIT_DATES:SUCCEEDED',
      'LINK_CREDITCARD_STATEMENTS:RUNNING',
      'LINK_CREDITCARD_STATEMENTS:SUCCEEDED',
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
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:RUNNING',
      'ASSIGN_TRANSFER_ORDER_COUNTERPARTIES:SUCCEEDED',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:RUNNING',
      'MERGE_TRANSFER_ORDER_DOCUMENTS:SUCCEEDED',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:RUNNING',
      'FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS:SUCCEEDED',
      'FILL_CREDITCARD_DEBIT_DATES:RUNNING',
      'FILL_CREDITCARD_DEBIT_DATES:SUCCEEDED',
      'LINK_CREDITCARD_STATEMENTS:RUNNING',
      'LINK_CREDITCARD_STATEMENTS:SUCCEEDED',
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

  it('reports item-level linking errors without failing the step', async () => {
    vi.mocked(autoLinkCreditCardStatements).mockImplementation(() =>
      linkingRun([], { errors: ['Failed to link bank transaction ID=bank-1: taken'] }),
    );
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      [],
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(statuses(events)).toContain('LINK_CREDITCARD_STATEMENTS:COMPLETED_WITH_ERRORS');
    expect(statuses(events).at(-1)).toBe('MERGE_DEEL_PAYMENT_CHARGES:NOT_CONFIGURED');
  });

  it('re-flags a charge whose accounting a link changed, and reports it', async () => {
    const statement = {
      cardAccountId: 'card-1',
      currency: 'ILS',
      debitDate: '2026-03-02' as const,
      bankTransactionId: 'bank-1',
      linkMethod: 'AMOUNT' as const,
      confirmed: true,
    };
    vi.mocked(autoLinkCreditCardStatements).mockImplementation(() =>
      linkingRun([
        {
          bankTransactionId: 'bank-1',
          chargeId: 'charge-changed',
          method: 'AMOUNT',
          statements: [statement],
          changesAccounting: true,
        },
        {
          bankTransactionId: 'bank-2',
          chargeId: 'charge-unchanged',
          method: 'REFERENCE',
          statements: [{ ...statement, bankTransactionId: 'bank-2' }],
          changesAccounting: false,
        },
      ]),
    );
    const degradedCharge = buildCharge('charge-changed', { accountant_status: 'PENDING' });
    vi.mocked(degradeChargesAccountantApproval).mockResolvedValue(
      new Map([['charge-changed', degradedCharge]]),
    );
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      [],
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(degradeChargesAccountantApproval).toHaveBeenCalledTimes(1);
    expect(degradeChargesAccountantApproval).toHaveBeenCalledWith(injector, ['charge-changed']);
    // the link changed what the charge's type and missing info are derived from
    expect(forgetDerivedChargeType).toHaveBeenCalledWith(injector, 'charge-changed');
    expect(forgetChargeValidation).toHaveBeenCalledWith(injector, 'charge-changed');
    expect(events.filter(event => event.__typename === 'CreditcardStatementsLinked')).toEqual([
      expect.objectContaining({ bankTransaction: 'bank-1', degradedCharge }),
      expect.objectContaining({ bankTransaction: 'bank-2', degradedCharge: null }),
    ]);
    expect(statuses(events)).toContain('LINK_CREDITCARD_STATEMENTS:SUCCEEDED');
  });

  it('reports a link whose accountant-review flagging failed', async () => {
    vi.mocked(autoLinkCreditCardStatements).mockImplementation(() =>
      linkingRun([
        {
          bankTransactionId: 'bank-1',
          chargeId: 'charge-changed',
          method: 'AMOUNT',
          statements: [],
          changesAccounting: true,
        },
      ]),
    );
    vi.mocked(degradeChargesAccountantApproval).mockRejectedValue(new Error('no permission'));
    const injector = buildInjector(
      {
        flagForeignFeeTransactions: vi.fn().mockResolvedValue([]),
        getReferenceMergeCandidates: vi.fn().mockResolvedValue([]),
        calculateCreditcardDebitDate: vi.fn().mockResolvedValue([]),
      },
      [],
    );

    const events = await collect(runManualAutomations(injector, 'owner-1'));

    expect(events).toContainEqual(
      expect.objectContaining({
        step: 'LINK_CREDITCARD_STATEMENTS',
        state: 'COMPLETED_WITH_ERRORS',
        affectedCount: 1,
        errors: [
          'Linked bank transaction ID=bank-1 to its card statements, but failed to flag charge ID=charge-changed for accountant review: no permission',
        ],
      }),
    );
  });
});

describe('creditcardLinksChangeAccounting', () => {
  const LEGACY_CARD = 'card-legacy';
  const OTHER_CARD = 'card-other';

  function statementOf(cardAccountId: string) {
    return { cardAccountId, currency: 'ILS', debitDate: '2026-03-02' as const };
  }

  const ISSUER = 'business-issuer';

  function injectorFor(charge: IGetChargesByIdsResult, legacyAccountIds: string[]) {
    const providers = new Map<unknown, unknown>([
      [ChargesProvider, { getChargeByIdLoader: { load: async () => charge } }],
      [
        AdminContextProvider,
        {
          getVerifiedAdminContext: async () => ({
            financialAccounts: { internalWalletsIds: ['business-bank', ISSUER] },
          }),
        },
      ],
      [
        CreditCardStatementsProvider,
        {
          getLegacyReferenceAccountIdsByBankTransactionIdLoader: {
            load: async () => legacyAccountIds,
          },
        },
      ],
    ]);
    return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  }

  const bankRow = { id: 'bank-1', charge_id: 'charge-1' };
  const approved = buildCharge('charge-1', { accountant_status: 'APPROVED', type: null });

  function withMainBusiness(mainBusinessId: string | null) {
    vi.mocked(getChargeBusinesses).mockResolvedValue({
      allBusinessIds: mainBusinessId ? [mainBusinessId] : [],
      mainBusinessIds: mainBusinessId ? [mainBusinessId] : [],
      offsettingBusinessIds: [],
      mainBusinessId,
    });
  }

  function withDocuments(invoiceCount: number, receiptCount = 0) {
    vi.mocked(getChargeDocumentsMeta).mockResolvedValue({
      invoiceCount,
      receiptCount,
    } as Awaited<ReturnType<typeof getChargeDocumentsMeta>>);
  }

  beforeEach(() => {
    vi.mocked(getChargeType).mockReset().mockResolvedValue(ChargeTypeEnum.CreditcardBankCharge);
    withMainBusiness(ISSUER);
    withDocuments(0);
  });

  it('flags an approved card debit whose main business is not an internal wallet', async () => {
    withMainBusiness('business-supplier');

    await expect(
      creditcardLinksChangeAccounting(injectorFor(approved, [LEGACY_CARD]), bankRow, [
        statementOf(LEGACY_CARD),
      ]),
    ).resolves.toBe(true);
  });

  it('flags an approved card debit without a main business', async () => {
    withMainBusiness(null);

    await expect(
      creditcardLinksChangeAccounting(injectorFor(approved, [LEGACY_CARD]), bankRow, [
        statementOf(LEGACY_CARD),
      ]),
    ).resolves.toBe(true);
  });

  it('flags an approved card debit booked from its documents', async () => {
    withDocuments(0, 1);

    await expect(
      creditcardLinksChangeAccounting(injectorFor(approved, [LEGACY_CARD]), bankRow, [
        statementOf(LEGACY_CARD),
      ]),
    ).resolves.toBe(true);
  });

  it('keeps an approved card debit linked to the account its reference resolved to', async () => {
    await expect(
      creditcardLinksChangeAccounting(injectorFor(approved, [LEGACY_CARD]), bankRow, [
        statementOf(LEGACY_CARD),
      ]),
    ).resolves.toBe(false);
  });

  it('flags an approved charge that becomes a card debit with the link', async () => {
    vi.mocked(getChargeType).mockResolvedValue(ChargeTypeEnum.Common);

    await expect(
      creditcardLinksChangeAccounting(injectorFor(approved, [LEGACY_CARD]), bankRow, [
        statementOf(LEGACY_CARD),
      ]),
    ).resolves.toBe(true);
  });

  it('flags an approved card debit linked to another card account', async () => {
    await expect(
      creditcardLinksChangeAccounting(injectorFor(approved, [LEGACY_CARD]), bankRow, [
        statementOf(OTHER_CARD),
      ]),
    ).resolves.toBe(true);
  });

  it('flags an approved card debit linked to several card accounts', async () => {
    await expect(
      creditcardLinksChangeAccounting(injectorFor(approved, [LEGACY_CARD]), bankRow, [
        statementOf(LEGACY_CARD),
        statementOf(OTHER_CARD),
      ]),
    ).resolves.toBe(true);
  });

  it('flags an approved card debit whose reference resolved to no account', async () => {
    await expect(
      creditcardLinksChangeAccounting(injectorFor(approved, []), bankRow, [
        statementOf(LEGACY_CARD),
      ]),
    ).resolves.toBe(true);
  });

  it('leaves charges that are not approved alone', async () => {
    const pending = buildCharge('charge-1', { accountant_status: 'PENDING', type: null });
    vi.mocked(getChargeType).mockResolvedValue(ChargeTypeEnum.Common);

    await expect(
      creditcardLinksChangeAccounting(injectorFor(pending, []), bankRow, [statementOf(OTHER_CARD)]),
    ).resolves.toBe(false);
    expect(getChargeType).not.toHaveBeenCalled();
  });
});
