import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { CloudinaryProvider } from '../../../app-providers/cloudinary.js';
import { DeelClientProvider } from '../../../app-providers/deel/deel-client.provider.js';
import type { Invoice, PaymentReceipts } from '../../../app-providers/deel/schemas.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { uploadToCloudinary } from '../../../documents/helpers/upload.helper.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import type { IGetDocumentsByChargeIdResult } from '../../../documents/types.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { MiscExpensesProvider } from '../../../misc-expenses/providers/misc-expenses.provider.js';
import { ProviderCredentialsProvider } from '../../../provider-credentials/providers/provider-credentials.provider.js';
import { DeelContractsProvider } from '../../providers/deel-contracts.provider.js';
import { DeelInvoicesProvider } from '../../providers/deel-invoices.provider.js';
import {
  convertMatchToDeelInvoiceRecord,
  createDeelInvoiceMatchFromUnmatchedInvoice,
  DEFAULT_DEEL_BUSINESS_ID,
  fetchReceipts,
  getChargeMatchesForPayments,
  getContractsFromPaymentBreakdowns,
  getDeelBookkeepingSettings,
  getDeelBusinessId,
  getDeelChargeDescription,
  getDeelContractWorkerName,
  getDeelDocumentDescription,
  insertDeelInvoiceRecord,
  isDeelDocument,
  matchInvoicesWithPayments,
  updateDeelInvoiceRecord,
  validateContracts,
  fetchAndFilterInvoices,
  getDeelDocumentChanges,
  getDeelDocumentType,
  getDeelInvoiceRecordChanges,
  getDeelInvoicesIssuedOn,
  refreshDeelInvoiceRecord,
  type DecoratedPaymentBreakdown,
  type DeelInvoiceMatch,
} from '../deel.helper.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { IGetInvoicesByIdsResult, IGetInvoicesByIssueDatesResult } from '../../types.js';
import { Currency, DocumentType } from '../../../../shared/enums.js';
import type { DeelMiscExpense } from '../deel-bookkeeping.helper.js';

vi.mock('../../../documents/helpers/upload.helper.js', () => ({
  uploadToCloudinary: vi.fn(),
}));

/** The tenant's Deel business, as stored on its Deel integration */
const DEEL_BUSINESS = 'business-deel';

const invoice = { id: 'invoice-1', currency: 'GBP', amount: '120.00' } as Invoice;

function breakdown(fields: Partial<DecoratedPaymentBreakdown>) {
  return {
    invoice_id: 'invoice-1',
    receipt_id: 'receipt-1',
    payment_currency: 'USD',
    total_payment_currency: '150.00',
    ...fields,
  } as DecoratedPaymentBreakdown;
}

describe('matchInvoicesWithPayments', () => {
  it("keeps the breakdown's payment currency and amount", async () => {
    const { matches } = await matchInvoicesWithPayments([invoice], [breakdown({})]);
    expect(matches[0]).toMatchObject({
      breakdown_payment_currency: 'USD',
      breakdown_total_payment_currency: '150.00',
    });
  });

  it("falls back to the invoice's currency and amount for a zero-amount invoice whose breakdown has no payment currency", async () => {
    const { matches } = await matchInvoicesWithPayments(
      [{ ...invoice, amount: '0.00' }],
      [breakdown({ payment_currency: '', total_payment_currency: '' })],
    );
    expect(matches[0]).toMatchObject({
      breakdown_payment_currency: 'GBP',
      breakdown_total_payment_currency: '0.00',
    });
  });

  it('fails for a non-zero invoice whose breakdown has no payment currency', async () => {
    await expect(
      matchInvoicesWithPayments(
        [invoice],
        [breakdown({ payment_currency: '', total_payment_currency: '' })],
      ),
    ).rejects.toThrow('Deel payment breakdown for invoice invoice-1 has no payment currency');
  });
});

function match(fields: Partial<DeelInvoiceMatch>) {
  return {
    id: 'invoice-1',
    contract_id: 'contract-1',
    breakdown_contract_country: 'IL',
    breakdown_contract_start_date: '2024-01-01',
    breakdown_contract_type: 'ongoing_time_based',
    breakdown_contractor_email: 'worker@example.com',
    breakdown_contractor_employee_name: 'Worker',
    breakdown_contractor_unique_identifier: 'worker-1',
    ...fields,
  } as DeelInvoiceMatch;
}

/** A Deel fee row on a worker's contract: placeholder name, blank contractor fields */
const feeRow = match({
  id: 'fee-invoice',
  breakdown_contract_country: '',
  breakdown_contract_start_date: '',
  breakdown_contract_type: 'ic_contract_fees',
  breakdown_contractor_email: '',
  breakdown_contractor_employee_name: 'IC contract fees - (contract-1)',
  breakdown_contractor_unique_identifier: '',
});

describe('getContractsFromPaymentBreakdowns', () => {
  it('collects one contract per contract ID', () => {
    const contracts = getContractsFromPaymentBreakdowns([match({}), match({ id: 'invoice-2' })]);
    expect([...contracts.keys()]).toEqual(['contract-1']);
  });

  it.each([
    ['before', () => [feeRow, match({})]],
    ['after', () => [match({}), feeRow]],
  ])("takes the worker's details, not a fee row's, when the fee row comes %s", (_, rows) => {
    const contracts = getContractsFromPaymentBreakdowns(rows());
    expect(contracts.get('contract-1')).toEqual({
      contract_start_date: '2024-01-01',
      contractor_employee_name: 'Worker',
      contractor_unique_identifier: 'worker-1',
    });
  });

  it('does not collect a contract that only has fee rows', () => {
    expect(getContractsFromPaymentBreakdowns([feeRow]).size).toBe(0);
  });

  it('ignores differences in details it does not store', () => {
    expect(() =>
      getContractsFromPaymentBreakdowns([
        match({}),
        match({
          id: 'invoice-2',
          breakdown_contract_country: 'PL',
          breakdown_contract_type: 'pay_as_you_go_time_based',
          breakdown_contractor_email: 'other@example.com',
        }),
      ]),
    ).not.toThrow();
  });

  it('shows both versions of an inconsistent contract and marks the differing fields', () => {
    expect(() =>
      getContractsFromPaymentBreakdowns([
        match({}),
        match({ id: 'invoice-2', breakdown_contractor_employee_name: 'Renamed Worker' }),
      ]),
    ).toThrow(
      [
        'Inconsistent contract info for contract_id [contract-1]',
        'Current (from invoice [invoice-1]) → received (from invoice [invoice-2]):',
        '  contract_start_date: "2024-01-01"',
        '  contractor_employee_name: "Worker" → "Renamed Worker" (differs)',
        '  contractor_unique_identifier: "worker-1"',
      ].join('\n'),
    );
  });
});

describe('convertMatchToDeelInvoiceRecord', () => {
  it("does not link an IC contract fee to the worker's contract", () => {
    expect(convertMatchToDeelInvoiceRecord(feeRow, 'document-1').contractId).toBeNull();
  });

  it("links a worker's invoice to their contract", () => {
    expect(convertMatchToDeelInvoiceRecord(match({}), 'document-1').contractId).toBe('contract-1');
  });

  it('keeps the Deel fee, VAT total and recipient legal entity Deel sends', () => {
    const record = convertMatchToDeelInvoiceRecord(
      match({
        deel_fee: '12.50',
        vat_total: '21.00',
        recipient_legal_entity_id: '00000000-0000-4000-8000-000000000001',
      }),
      'document-1',
    );
    expect(record).toMatchObject({
      deelFee: '12.50',
      vatTotal: '21.00',
      recipientLegalEntityId: '00000000-0000-4000-8000-000000000001',
    });
  });

  it('stores a missing Deel fee as 0 and a missing recipient legal entity as null', () => {
    const record = convertMatchToDeelInvoiceRecord(
      match({ deel_fee: null, vat_total: null, recipient_legal_entity_id: undefined }),
      'document-1',
    );
    expect(record).toMatchObject({
      deelFee: '0.00',
      vatTotal: null,
      recipientLegalEntityId: null,
    });
  });
});

describe('getDeelChargeDescription', () => {
  const paidReceipt = {
    id: 'receipt-1',
    status: 'paid',
    label: 'REC-2025-0001',
    payment_currency: 'USD',
    paid_at: '2025-12-03T09:00:00.000Z',
  } as PaymentReceipts;

  /** A breakdown row of the receipt, dated in November 2025 */
  function row(
    invoiceId: string,
    employeeName: string,
    contractType = 'ongoing_time_based',
  ): DecoratedPaymentBreakdown {
    return {
      receipt_id: 'receipt-1',
      invoice_id: invoiceId,
      contractor_employee_name: employeeName,
      contract_type: contractType,
      payment_currency: 'USD',
      date: '2025-11-28T00:00:00.000Z',
    } as DecoratedPaymentBreakdown;
  }

  function fetchedInvoice(id: string, issuedAt: string, billingType: Invoice['billing_type']) {
    return { id, issued_at: issuedAt, billing_type: billingType } as Invoice;
  }

  it('names every worker once, contractors and EOR employees alike, without fee rows or "Deel"', () => {
    const rows = [
      row('invoice-1', 'Bob Fictional'),
      row('invoice-2', 'Alice Example', 'eor'),
      row('invoice-3', 'Bob Fictional'),
      row('invoice-4', 'Deel Carol Sample', 'eor'),
      row('invoice-5', 'Deel platform fee', 'unknown'),
      row('invoice-6', 'IC contract fees - (contract-1)', 'ic_contract_fees'),
      row('invoice-7', 'EOR management fee', 'eor_management_fee'),
      row('invoice-8', 'Payment processing fee', 'payment_processing_fee'),
      // another receipt's worker
      { ...row('invoice-9', 'Zed Other'), receipt_id: 'receipt-2' },
    ];

    expect(getDeelChargeDescription(paidReceipt, rows, [])).toBe(
      'Deel Nov 2025 USD payroll — Alice, Bob, Carol · REC-2025-0001',
    );
  });

  it("takes the month most of the receipt's invoices were issued in, on the tenant's calendar", () => {
    const rows = [row('invoice-1', 'Alice'), row('invoice-2', 'Bob'), row('invoice-3', 'Carol')];
    const invoices = [
      // 23:30 UTC on 31 October is already 1 November in Asia/Jerusalem
      fetchedInvoice('invoice-1', '2025-10-31T23:30:00.000Z', 'WORK'),
      fetchedInvoice('invoice-2', '2025-11-14T10:00:00.000Z', 'WORK'),
      fetchedInvoice('invoice-3', '2025-12-01T10:00:00.000Z', 'WORK'),
    ];

    expect(getDeelChargeDescription(paidReceipt, rows, invoices)).toBe(
      'Deel Nov 2025 USD payroll — Alice, Bob, Carol · REC-2025-0001',
    );
  });

  it("leaves out rows whose invoice is one of Deel's fees", () => {
    const rows = [row('invoice-1', 'Alice'), row('invoice-2', 'Deel billing', '')];
    const invoices = [
      fetchedInvoice('invoice-1', '2025-11-14T10:00:00.000Z', 'WORK'),
      fetchedInvoice('invoice-2', '2025-11-14T10:00:00.000Z', 'FEE'),
    ];

    expect(getDeelChargeDescription(paidReceipt, rows, invoices)).toBe(
      'Deel Nov 2025 USD payroll — Alice · REC-2025-0001',
    );
  });

  it('describes a receipt of fees only as fees', () => {
    const rows = [
      row('invoice-1', 'Deel platform fee', 'unknown'),
      row('invoice-2', 'Payment processing fee', 'payment_processing_fee'),
    ];

    expect(getDeelChargeDescription(paidReceipt, rows, [])).toBe(
      'Deel Nov 2025 USD fees · REC-2025-0001',
    );
  });

  it('falls back to the payment date, and leaves out what Deel does not provide', () => {
    expect(
      getDeelChargeDescription({ ...paidReceipt, label: undefined, payment_currency: undefined }, [], []),
    ).toBe('Deel Dec 2025 payroll');
  });
});

describe('getDeelDocumentDescription', () => {
  /** A paid invoice issued on 15 October 2025, with its payment row */
  function paidMatch(fields: Partial<DeelInvoiceMatch>) {
    return match({
      billing_type: 'WORK',
      issued_at: '2025-10-15T10:00:00.000Z',
      breakdown_contractor_employee_name: 'Alice Example',
      ...fields,
    });
  }

  it("names a contractor's work by the worker its payment row names", () => {
    expect(getDeelDocumentDescription(paidMatch({}), 'Someone Else')).toBe(
      'Alice Example - Work for October 2025',
    );
  });

  it('names an EOR employee without the word "Deel" their row carries', () => {
    expect(
      getDeelDocumentDescription(
        paidMatch({
          breakdown_contract_type: 'eor',
          breakdown_contractor_employee_name: 'Deel Bob Sample',
        }),
      ),
    ).toBe('Bob Sample - Payroll for October 2025');
  });

  it("names a fee by its payment row, and its worker by the invoice's contract", () => {
    expect(
      getDeelDocumentDescription(
        paidMatch({
          billing_type: 'FEE',
          breakdown_contract_type: 'unknown',
          breakdown_contractor_employee_name: 'Deel platform fee',
        }),
        'Alice Example',
      ),
    ).toBe('Alice Example - Deel platform fee for October 2025');
    expect(
      getDeelDocumentDescription(
        paidMatch({
          breakdown_contract_type: 'ic_contract_fees',
          breakdown_contractor_employee_name: 'IC contract fees - (contract-1)',
        }),
        'Alice Example',
      ),
    ).toBe('Alice Example - IC contract fees for October 2025');
  });

  it('names a fee whose row has no fee name by its contract type', () => {
    expect(
      getDeelDocumentDescription(
        paidMatch({
          billing_type: 'FEE',
          breakdown_contract_type: 'eor_management_fee',
          breakdown_contractor_employee_name: '',
        }),
        'Alice Example',
      ),
    ).toBe('Alice Example - EOR management fee for October 2025');
  });

  it('describes an invoice without a payment by its billing type and contract worker', () => {
    const unmatched = (billingType: Invoice['billing_type']) =>
      createDeelInvoiceMatchFromUnmatchedInvoice({
        id: 'invoice-1',
        contract_id: 'contract-1',
        billing_type: billingType,
        currency: 'USD',
        amount: '0.00',
        issued_at: '2025-10-15T10:00:00.000Z',
      } as Invoice);

    expect(getDeelDocumentDescription(unmatched('FEE'), 'Alice Example')).toBe(
      'Alice Example - Deel fees for October 2025',
    );
    expect(getDeelDocumentDescription(unmatched('WORK'), 'Alice Example')).toBe(
      'Alice Example - Work for October 2025',
    );
    expect(getDeelDocumentDescription(unmatched('RESERVE'), 'Alice Example')).toBe(
      'Alice Example - Deposit for October 2025',
    );
  });

  it('leaves out the worker when there is none', () => {
    expect(
      getDeelDocumentDescription(
        paidMatch({
          billing_type: 'PREPAID_BILLING',
          contract_id: null,
          breakdown_contract_type: 'prepaid_billing',
          breakdown_contractor_employee_name: 'Prepaid billing',
        }),
        'Alice Example',
      ),
    ).toBe('Prepaid credits for October 2025');
    expect(
      getDeelDocumentDescription(
        paidMatch({ billing_type: 'FEE', contract_id: null, breakdown_contractor_employee_name: '' }),
        null,
      ),
    ).toBe('Deel fees for October 2025');
  });

  it("takes the month on the tenant's calendar", () => {
    // 22:30 UTC on 31 October is already 1 November in Asia/Jerusalem
    expect(getDeelDocumentDescription(paidMatch({ issued_at: '2025-10-31T22:30:00.000Z' }))).toBe(
      'Alice Example - Work for November 2025',
    );
  });
});

describe('getDeelContractWorkerName', () => {
  function buildInjector(
    worker: { business_id: string | null; contractor_name: string | null } | undefined,
    business?: { name: string },
  ) {
    const providers = new Map<unknown, unknown>([
      [DeelContractsProvider, { getEmployeeByContractIdLoader: { load: vi.fn(async () => worker) } }],
      [
        FinancialEntitiesProvider,
        { getFinancialEntityByIdLoader: { load: vi.fn(async () => business) } },
      ],
    ]);
    return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  }

  it("takes the name of the worker's business", async () => {
    const injector = buildInjector(
      { business_id: 'business-worker', contractor_name: 'A. Example' },
      { name: 'Alice Example' },
    );

    await expect(getDeelContractWorkerName(injector, 'contract-1', DEEL_BUSINESS)).resolves.toBe(
      'Alice Example',
    );
  });

  it("takes Deel's contractor name for a contract still linked to the Deel business", async () => {
    const injector = buildInjector(
      { business_id: DEEL_BUSINESS, contractor_name: 'Alice Example' },
      { name: 'Deel' },
    );

    await expect(getDeelContractWorkerName(injector, 'contract-1', DEEL_BUSINESS)).resolves.toBe(
      'Alice Example',
    );
  });

  it('is null without a contract, or for a contract not recorded', async () => {
    const injector = buildInjector(undefined);

    await expect(getDeelContractWorkerName(injector, null, DEEL_BUSINESS)).resolves.toBeNull();
    await expect(
      getDeelContractWorkerName(injector, 'contract-1', DEEL_BUSINESS),
    ).resolves.toBeNull();
  });

  it('is null when the lookup fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const injector = {
      get: () => ({
        getEmployeeByContractIdLoader: { load: vi.fn(async () => Promise.reject(new Error('down'))) },
      }),
    } as unknown as Injector;

    await expect(
      getDeelContractWorkerName(injector, 'contract-1', DEEL_BUSINESS),
    ).resolves.toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('getChargeMatchesForPayments', () => {
  it("maps a charged receipt's invoices through its breakdown and lists the receipts without a charge", async () => {
    const receipts = [
      { id: 'r-old', status: 'paid' },
      { id: 'r-new', status: 'paid' },
    ] as PaymentReceipts[];
    const breakdowns = [
      { invoice_id: 'invoice-a', receipt_id: 'r-old' },
      { invoice_id: 'invoice-b', receipt_id: 'r-new' },
    ] as DecoratedPaymentBreakdown[];
    const invoicesProvider = {
      getReceiptToCharge: async () => new Map([['r-old', 'charge-1']]),
    };
    const injector = {
      get: (token: unknown) => (token === DeelInvoicesProvider ? invoicesProvider : undefined),
    } as unknown as Injector;

    const { invoiceChargeMap, newReceipts } = await getChargeMatchesForPayments(
      injector,
      receipts,
      breakdowns,
    );

    expect([...invoiceChargeMap]).toEqual([['invoice-a', 'charge-1']]);
    expect(newReceipts.map(r => r.id)).toEqual(['r-new']);
  });
});

describe('fetchReceipts', () => {
  const receipt = (id: string, status: string) => ({ id, status }) as PaymentReceipts;

  it('skips receipts that are not paid yet', async () => {
    const deelClient = {
      getPaymentReceipts: async () => [
        receipt('r-paid', 'paid'),
        receipt('r-processing', 'processing'),
        receipt('r-unknown', 'some_new_status'),
      ],
    };
    const injector = {
      get: (token: unknown) => (token === DeelClientProvider ? deelClient : undefined),
    } as unknown as Injector;

    const receipts = await fetchReceipts(injector);

    expect(receipts.map(r => r.id)).toEqual(['r-paid']);
  });
});

describe('insertDeelInvoiceRecord', () => {
  const invoiceMatch = match({
    id: 'invoice-1',
    label: 'INV-0001',
    // 1 December in Jerusalem, still 30 November in UTC
    issued_at: '2025-11-30T22:30:00.000Z',
    status: 'paid',
    vat_total: null,
    breakdown_payment_currency: 'USD',
    breakdown_total_payment_currency: '1000.00',
  });

  /** A fake transaction records each step and runs the scope on its own client */
  function buildInjector({
    existingDocuments = [],
    insertRecordError,
  }: {
    existingDocuments?: Array<{ id: string; charge_id: string | null }>;
    insertRecordError?: Error;
  } = {}) {
    const loadWorker = vi.fn(async (contractId: string) =>
      contractId === 'contract-1'
        ? { contract_id: contractId, business_id: 'business-worker', contractor_name: 'Worker' }
        : undefined,
    );
    const loadFinancialEntity = vi.fn(async (id: string) =>
      id === 'business-worker' ? { id, name: 'Alice Example' } : undefined,
    );
    const steps: string[] = [];
    const client = { name: 'transaction-client' };
    const transaction = vi.fn(async (scope: (scopeClient: typeof client) => Promise<unknown>) => {
      steps.push('begin');
      const result = await scope(client);
      steps.push('commit');
      return result;
    });
    const getSalaryInvoiceFile = vi.fn(async () => {
      steps.push('download');
      return new Blob(['fictional invoice file']);
    });
    vi.mocked(uploadToCloudinary).mockImplementation(async () => {
      steps.push('upload');
      return {
        fileUrl: 'https://files.example.com/invoice.pdf',
        imageUrl: 'https://files.example.com/invoice.png',
        publicId: 'invoice',
        resourceType: 'raw' as const,
      };
    });
    const generateCharge = vi.fn(async () => {
      steps.push('generate charge');
      return { id: 'new-charge' };
    });
    const insertDocuments = vi.fn(async () => {
      steps.push('insert document');
      return [{ id: 'document-new' }];
    });
    const insertDeelInvoiceRecords = vi.fn(async () => {
      steps.push('insert invoice record');
      if (insertRecordError) {
        throw insertRecordError;
      }
      return [];
    });
    const getExpensesByChargeIdWithChargeLock = vi.fn(async (chargeId: string) => {
      steps.push(`lock ${chargeId}`);
      return [];
    });
    const insertExpenses = vi.fn(async ({ miscExpenses }: { miscExpenses: unknown[] }) => {
      steps.push(`book ${miscExpenses.length} entries`);
      return [];
    });
    const discardUploads = vi.fn(async (uploads: Array<{ publicId: string }>) => {
      steps.push(`delete ${uploads.map(upload => upload.publicId).join(', ')}`);
    });
    const providers = new Map<unknown, unknown>([
      [TenantAwareDBClient, { transaction }],
      [CloudinaryProvider, { discardUploads }],
      [DeelClientProvider, { getSalaryInvoiceFile }],
      [AdminContextProvider, { getVerifiedAdminContext: async () => ({ ownerId: 'owner-1' }) }],
      [ChargesProvider, { generateCharge }],
      [DocumentsProvider, { insertDocuments }],
      [
        DeelInvoicesProvider,
        {
          insertDeelInvoiceRecords,
          getDocumentsByDeelInvoiceIdLoader: { load: async () => existingDocuments },
        },
      ],
      [MiscExpensesProvider, { getExpensesByChargeIdWithChargeLock, insertExpenses }],
      [DeelContractsProvider, { getEmployeeByContractIdLoader: { load: loadWorker } }],
      [FinancialEntitiesProvider, { getFinancialEntityByIdLoader: { load: loadFinancialEntity } }],
    ]);
    const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
    return {
      injector,
      loadWorker,
      steps,
      client,
      transaction,
      getSalaryInvoiceFile,
      generateCharge,
      insertDocuments,
      insertDeelInvoiceRecords,
      getExpensesByChargeIdWithChargeLock,
      insertExpenses,
      discardUploads,
    };
  }

  /** A credits purchase entry, as `getCreditPurchaseBookings` makes them */
  const PURCHASE_ENTRY: DeelMiscExpense = {
    debtorId: 'category-credits',
    creditorId: 'category-fees',
    amount: 1000,
    currency: Currency.Usd,
    description: 'INV-0001: prepaid Deel credits purchase',
    invoiceDate: '2025-12-01' as TimelessDateString,
    valueDate: new Date('2025-11-30T22:30:00.000Z'),
  };
  /** A receipt credits entry, as `getReceiptCreditBookings` makes them */
  const RECEIPT_ENTRY: DeelMiscExpense = {
    debtorId: DEEL_BUSINESS,
    creditorId: 'category-credits',
    amount: 50,
    currency: Currency.Usd,
    description: 'REC-0001: 50.00 USD paid from Deel granted credits',
    invoiceDate: '2025-12-01' as TimelessDateString,
    valueDate: new Date('2025-11-30T22:30:00.000Z'),
  };

  it("books the invoice's entries on its charge, after its records, in the same transaction", async () => {
    const { injector, steps, client, insertExpenses } = buildInjector();

    await insertDeelInvoiceRecord(
      injector,
      invoiceMatch,
      { chargeId: 'charge-1' },
      DEEL_BUSINESS,
      [PURCHASE_ENTRY],
    );

    expect(steps.slice(steps.indexOf('begin'))).toEqual([
      'begin',
      'insert document',
      'insert invoice record',
      'lock charge-1',
      'book 1 entries',
      'commit',
    ]);
    expect(insertExpenses).toHaveBeenCalledWith(
      {
        miscExpenses: [
          {
            chargeId: 'charge-1',
            ownerId: 'owner-1',
            debtorId: 'category-credits',
            creditorId: 'category-fees',
            amount: 1000,
            currency: Currency.Usd,
            description: 'INV-0001: prepaid Deel credits purchase',
            invoiceDate: '2025-12-01',
            valueDate: new Date('2025-11-30T22:30:00.000Z'),
          },
        ],
      },
      client,
    );
  });

  it("books a new charge's entries when it creates it, and the invoice's own after its records", async () => {
    const { injector, steps, client, getExpensesByChargeIdWithChargeLock, insertExpenses } =
      buildInjector();

    await insertDeelInvoiceRecord(
      injector,
      invoiceMatch,
      { newCharge: { userDescription: 'Deel payroll', expenses: [RECEIPT_ENTRY] } },
      DEEL_BUSINESS,
      [PURCHASE_ENTRY],
    );

    expect(steps.slice(steps.indexOf('begin'))).toEqual([
      'begin',
      'generate charge',
      'lock new-charge',
      'book 1 entries',
      'insert document',
      'insert invoice record',
      'lock new-charge',
      'book 1 entries',
      'commit',
    ]);
    expect(getExpensesByChargeIdWithChargeLock).toHaveBeenCalledWith('new-charge', client);
    expect(insertExpenses).toHaveBeenNthCalledWith(
      1,
      {
        miscExpenses: [
          expect.objectContaining({
            chargeId: 'new-charge',
            ownerId: 'owner-1',
            description: RECEIPT_ENTRY.description,
          }),
        ],
      },
      client,
    );
    expect(insertExpenses).toHaveBeenNthCalledWith(
      2,
      {
        miscExpenses: [
          expect.objectContaining({
            chargeId: 'new-charge',
            ownerId: 'owner-1',
            description: PURCHASE_ENTRY.description,
          }),
        ],
      },
      client,
    );
  });

  it('books nothing when it links a document an earlier sync left behind', async () => {
    const { injector, getExpensesByChargeIdWithChargeLock, insertExpenses } = buildInjector({
      existingDocuments: [{ id: 'document-oldest', charge_id: 'charge-earlier' }],
    });

    const inserted = await insertDeelInvoiceRecord(
      injector,
      invoiceMatch,
      { newCharge: { userDescription: 'Deel payroll', expenses: [RECEIPT_ENTRY] } },
      DEEL_BUSINESS,
      [PURCHASE_ENTRY],
    );

    expect(inserted.linkedExistingDocument).toBe(true);
    expect(getExpensesByChargeIdWithChargeLock).not.toHaveBeenCalled();
    expect(insertExpenses).not.toHaveBeenCalled();
  });

  it('rolls the entries back with the invoice when its records cannot be written', async () => {
    const { injector, steps, insertExpenses } = buildInjector({
      insertRecordError: new Error('duplicate key value violates unique constraint'),
    });

    await expect(
      insertDeelInvoiceRecord(
        injector,
        invoiceMatch,
        { newCharge: { userDescription: 'Deel payroll', expenses: [RECEIPT_ENTRY] } },
        DEEL_BUSINESS,
        [PURCHASE_ENTRY],
      ),
    ).rejects.toThrow('Error recording Deel invoice invoice-1');
    // the receipt's entries were booked in the transaction, which is not committed
    expect(insertExpenses).toHaveBeenCalledTimes(1);
    expect(steps).not.toContain('commit');
    // and the uploaded file goes with them
    expect(steps.at(-1)).toBe('delete invoice');
  });

  beforeEach(() => {
    vi.mocked(uploadToCloudinary).mockReset();
  });

  it('uploads the file first, then writes the document and the invoice record in one transaction', async () => {
    const { injector, steps, client, insertDocuments, insertDeelInvoiceRecords, generateCharge } =
      buildInjector();

    const inserted = await insertDeelInvoiceRecord(
      injector,
      invoiceMatch,
      { chargeId: 'charge-1' },
      DEEL_BUSINESS,
    );

    expect(steps).toEqual([
      'download',
      'upload',
      'begin',
      'insert document',
      'insert invoice record',
      'commit',
    ]);
    // filed under the owner's folder
    expect(uploadToCloudinary).toHaveBeenCalledWith(injector, expect.anything(), 'owner-1');
    expect(insertDocuments).toHaveBeenCalledWith(
      {
        documents: [
          expect.objectContaining({
            chargeId: 'charge-1',
            remarks: 'invoice-1',
            amount: 1000,
            // issued by the tenant's Deel business to its owner
            creditorId: DEEL_BUSINESS,
            debtorId: 'owner-1',
            // dated on the tenant's day of the issue instant
            date: '2025-12-01',
            description: 'Worker - Work for December 2025',
          }),
        ],
      },
      client,
    );
    expect(insertDeelInvoiceRecords).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'invoice-1', documentId: 'document-new' }),
      client,
    );
    expect(generateCharge).not.toHaveBeenCalled();
    expect(inserted).toEqual({
      documentId: 'document-new',
      chargeId: 'charge-1',
      isNewCharge: false,
      linkedExistingDocument: false,
    });
  });

  it("describes an invoice without a payment by its contract's worker", async () => {
    const { injector, insertDocuments, loadWorker } = buildInjector();
    const feeInvoice = createDeelInvoiceMatchFromUnmatchedInvoice({
      id: 'invoice-1',
      label: 'INV-0001',
      contract_id: 'contract-1',
      billing_type: 'FEE',
      currency: 'USD',
      amount: '0.00',
      status: 'paid',
      issued_at: '2025-10-15T10:00:00.000Z',
      vat_total: null,
    } as Invoice);

    await insertDeelInvoiceRecord(injector, feeInvoice, { chargeId: 'charge-1' }, DEEL_BUSINESS);

    expect(loadWorker).toHaveBeenCalledWith('contract-1');
    expect(insertDocuments).toHaveBeenCalledWith(
      {
        documents: [
          expect.objectContaining({ description: 'Alice Example - Deel fees for October 2025' }),
        ],
      },
      expect.anything(),
    );
  });

  it('creates a requested new charge inside the same transaction', async () => {
    const { injector, steps, client, generateCharge, insertDocuments } = buildInjector();

    const inserted = await insertDeelInvoiceRecord(
      injector,
      invoiceMatch,
      { newCharge: { userDescription: 'Deel invoice INV-0001' } },
      DEEL_BUSINESS,
    );

    expect(steps.slice(steps.indexOf('begin'))).toEqual([
      'begin',
      'generate charge',
      'insert document',
      'insert invoice record',
      'commit',
    ]);
    expect(generateCharge).toHaveBeenCalledWith(
      { ownerId: 'owner-1', userDescription: 'Deel invoice INV-0001' },
      client,
    );
    expect(insertDocuments).toHaveBeenCalledWith(
      { documents: [expect.objectContaining({ chargeId: 'new-charge' })] },
      client,
    );
    expect(inserted).toMatchObject({ chargeId: 'new-charge', isNewCharge: true });
  });

  it('links an invoice that already has a document instead of creating a second one', async () => {
    const {
      injector,
      transaction,
      getSalaryInvoiceFile,
      insertDocuments,
      insertDeelInvoiceRecords,
    } = buildInjector({
      existingDocuments: [
        { id: 'document-oldest', charge_id: 'charge-earlier' },
        { id: 'document-duplicate', charge_id: 'charge-other' },
      ],
    });

    const inserted = await insertDeelInvoiceRecord(
      injector,
      invoiceMatch,
      { newCharge: { userDescription: 'Deel invoice INV-0001' } },
      DEEL_BUSINESS,
    );

    expect(getSalaryInvoiceFile).not.toHaveBeenCalled();
    expect(uploadToCloudinary).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(insertDocuments).not.toHaveBeenCalled();
    expect(insertDeelInvoiceRecords).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'invoice-1', documentId: 'document-oldest' }),
    );
    expect(inserted).toEqual({
      documentId: 'document-oldest',
      chargeId: 'charge-earlier',
      isNewCharge: false,
      linkedExistingDocument: true,
    });
  });

  it('fails without committing when the invoice record cannot be written', async () => {
    const { injector, steps, discardUploads } = buildInjector({
      insertRecordError: new Error('duplicate key value violates unique constraint'),
    });

    await expect(
      insertDeelInvoiceRecord(injector, invoiceMatch, { chargeId: 'charge-1' }, DEEL_BUSINESS),
    ).rejects.toThrow('Error recording Deel invoice invoice-1');
    // the document is rolled back with the transaction, and its uploaded file is deleted
    expect(steps).not.toContain('commit');
    expect(steps.at(-1)).toBe('delete invoice');
    expect(discardUploads).toHaveBeenCalledWith([{ publicId: 'invoice', resourceType: 'raw' }]);
  });

  it('deletes the uploaded file when building the document fails after the upload', async () => {
    const { injector, steps, transaction, getSalaryInvoiceFile } = buildInjector();
    // the file uploads, but reading it for its hash fails
    getSalaryInvoiceFile.mockImplementationOnce(async () => {
      steps.push('download');
      const file = new Blob(['fictional invoice file']);
      file.text = async () => {
        throw new Error('unreadable file');
      };
      return file;
    });

    await expect(
      insertDeelInvoiceRecord(injector, invoiceMatch, { chargeId: 'charge-1' }, DEEL_BUSINESS),
    ).rejects.toThrow('Error recording Deel invoice invoice-1');

    expect(transaction).not.toHaveBeenCalled();
    expect(steps).toEqual(['download', 'upload', 'delete invoice']);
  });

  it('deletes the uploaded file when the document itself cannot be built', async () => {
    const { injector, steps, transaction } = buildInjector();
    // `new Date('not a date')` is an invalid date, which the tenant's calendar day cannot take
    const badDate = { ...invoiceMatch, issued_at: 'not a date' } as DeelInvoiceMatch;

    await expect(
      insertDeelInvoiceRecord(injector, badDate, { chargeId: 'charge-1' }, DEEL_BUSINESS),
    ).rejects.toThrow('Error recording Deel invoice invoice-1');

    expect(transaction).not.toHaveBeenCalled();
    expect(steps).toEqual(['download', 'upload', 'delete invoice']);
  });

  it('uploads nothing when the invoice fails before its upload starts', async () => {
    const { injector, steps } = buildInjector();
    vi.mocked(uploadToCloudinary).mockClear();
    // A breakdown without a worker name fails while deciding how to name the worker
    const unreadable = {
      ...invoiceMatch,
      breakdown_contractor_employee_name: null,
    } as unknown as DeelInvoiceMatch;

    await expect(
      insertDeelInvoiceRecord(injector, unreadable, { chargeId: 'charge-1' }, DEEL_BUSINESS),
    ).rejects.toThrow('Error recording Deel invoice invoice-1');

    expect(steps).toEqual(['download']);
    expect(uploadToCloudinary).not.toHaveBeenCalled();
  });
});

describe('updateDeelInvoiceRecord', () => {
  const paidMatch = match({ id: 'invoice-1', breakdown_receipt_id: 'receipt-1' });

  /**
   * A fake transaction records each step and runs the scope on its own client. The stored
   * document and misc expenses keep what the writes change, so a second run sees the first's.
   */
  function buildInjector({
    documentChargeId = 'unmatched-charge',
    documentType = 'INVOICE',
    existingExpenses = [],
  }: {
    documentChargeId?: string;
    documentType?: string;
    existingExpenses?: Array<Record<string, unknown>>;
  } = {}) {
    const steps: string[] = [];
    const client = { name: 'transaction-client' };
    const transaction = vi.fn(async (scope: (scopeClient: typeof client) => Promise<unknown>) => {
      steps.push('begin');
      const result = await scope(client);
      steps.push('commit');
      return result;
    });
    const storedDocument = { id: 'document-1', charge_id: documentChargeId, type: documentType };
    const storedExpenses = [...existingExpenses];
    const loadDocument = vi.fn(async () => {
      steps.push('read document');
      return { ...storedDocument };
    });
    const updateDocument = vi.fn(
      async ({ chargeId, type }: { documentId: string; chargeId?: string; type?: string }) => {
        steps.push(type ? `move document, as ${type}` : 'move document');
        storedDocument.charge_id = chargeId ?? storedDocument.charge_id;
        storedDocument.type = type ?? storedDocument.type;
        return [];
      },
    );
    const updateDeelInvoiceRecords = vi.fn(async () => {
      steps.push('update invoice record');
      return [];
    });
    const generateCharge = vi.fn(async () => {
      steps.push('generate charge');
      return { id: 'new-charge' };
    });
    const getExpensesByChargeIdWithChargeLock = vi.fn(async (chargeId: string) => {
      steps.push(`lock ${chargeId}`);
      return storedExpenses.filter(expense => expense.charge_id === chargeId);
    });
    const insertExpenses = vi.fn(
      async ({ miscExpenses }: { miscExpenses: Array<Record<string, unknown>> }) => {
        steps.push(`book ${miscExpenses.length} entries`);
        storedExpenses.push(
          ...miscExpenses.map(expense => ({
            charge_id: expense.chargeId,
            debtor_id: expense.debtorId,
            creditor_id: expense.creditorId,
            amount: String(expense.amount),
            description: expense.description,
          })),
        );
        return [];
      },
    );
    const providers = new Map<unknown, unknown>([
      [TenantAwareDBClient, { transaction }],
      [AdminContextProvider, { getVerifiedAdminContext: async () => ({ ownerId: 'owner-1' }) }],
      [ChargesProvider, { generateCharge }],
      [DocumentsProvider, { updateDocument, getDocumentsByIdLoader: { load: loadDocument } }],
      [
        DeelInvoicesProvider,
        {
          updateDeelInvoiceRecords,
          getInvoicesByIdLoader: {
            load: async () => ({ id: 'invoice-1', document_id: 'document-1', payment_id: '' }),
          },
        },
      ],
      [MiscExpensesProvider, { getExpensesByChargeIdWithChargeLock, insertExpenses }],
    ]);
    const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
    return {
      injector,
      steps,
      client,
      updateDocument,
      updateDeelInvoiceRecords,
      generateCharge,
      insertExpenses,
    };
  }

  it("books a new charge's entries when it creates it, in the same transaction", async () => {
    const { injector, steps, client, insertExpenses } = buildInjector();
    const entry: DeelMiscExpense = {
      debtorId: DEEL_BUSINESS,
      creditorId: 'category-credits',
      amount: 75.5,
      currency: Currency.Eur,
      description: 'REC-0001: 75.50 EUR paid from prepaid credits',
      invoiceDate: '2025-12-01' as TimelessDateString,
      valueDate: new Date('2025-11-30T22:30:00.000Z'),
    };

    await updateDeelInvoiceRecord(injector, paidMatch, {
      newCharge: { userDescription: 'Deel payroll', expenses: [entry] },
    });

    expect(steps.slice(steps.indexOf('begin'))).toEqual([
      'begin',
      'generate charge',
      'lock new-charge',
      'book 1 entries',
      'move document',
      'update invoice record',
      'commit',
    ]);
    expect(insertExpenses).toHaveBeenCalledWith(
      {
        miscExpenses: [
          {
            chargeId: 'new-charge',
            ownerId: 'owner-1',
            debtorId: DEEL_BUSINESS,
            creditorId: 'category-credits',
            amount: 75.5,
            currency: Currency.Eur,
            description: 'REC-0001: 75.50 EUR paid from prepaid credits',
            invoiceDate: '2025-12-01',
            valueDate: new Date('2025-11-30T22:30:00.000Z'),
          },
        ],
      },
      client,
    );
  });

  it("moves the document and stores the payment in one transaction, reporting the charge it left", async () => {
    const { injector, steps, client, updateDocument, updateDeelInvoiceRecords } = buildInjector();

    const updated = await updateDeelInvoiceRecord(injector, paidMatch, {
      chargeId: 'receipt-charge',
    });

    expect(steps).toEqual([
      'read document',
      'begin',
      'move document',
      'update invoice record',
      'commit',
    ]);
    expect(updateDocument).toHaveBeenCalledWith(
      { documentId: 'document-1', chargeId: 'receipt-charge' },
      client,
    );
    expect(updateDeelInvoiceRecords).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'invoice-1', paymentId: 'receipt-1' }),
      client,
    );
    expect(updated).toEqual({
      chargeId: 'receipt-charge',
      formerChargeId: 'unmatched-charge',
      isNewCharge: false,
      creditsPurchase: null,
    });
  });

  it('reports no former charge when the document is already on the target charge', async () => {
    const { injector } = buildInjector({ documentChargeId: 'receipt-charge' });

    const updated = await updateDeelInvoiceRecord(injector, paidMatch, {
      chargeId: 'receipt-charge',
    });

    expect(updated.formerChargeId).toBeNull();
  });

  it('creates a requested new charge inside the same transaction', async () => {
    const { injector, steps, client, generateCharge, updateDocument } = buildInjector();

    const updated = await updateDeelInvoiceRecord(injector, paidMatch, {
      newCharge: { userDescription: 'Deel payroll' },
    });

    expect(steps.slice(steps.indexOf('begin'))).toEqual([
      'begin',
      'generate charge',
      'move document',
      'update invoice record',
      'commit',
    ]);
    expect(generateCharge).toHaveBeenCalledWith(
      { ownerId: 'owner-1', userDescription: 'Deel payroll' },
      client,
    );
    expect(updateDocument).toHaveBeenCalledWith(
      { documentId: 'document-1', chargeId: 'new-charge' },
      client,
    );
    expect(updated).toEqual({
      chargeId: 'new-charge',
      formerChargeId: 'unmatched-charge',
      isNewCharge: true,
      creditsPurchase: null,
    });
  });

  describe('a credits purchase recorded before it was paid', () => {
    const paidPurchase = match({
      id: 'invoice-1',
      label: 'INV-0001',
      breakdown_receipt_id: 'receipt-1',
      breakdown_contract_type: 'prepaid_billing',
    });
    /** Its entry, as `getCreditPurchaseBookings` makes it */
    const PURCHASE_ENTRY: DeelMiscExpense = {
      debtorId: 'category-credits',
      creditorId: 'category-fees',
      amount: 3000,
      currency: Currency.Usd,
      description: 'INV-0001: prepaid Deel credits purchase',
      invoiceDate: '2025-12-01' as TimelessDateString,
      valueDate: new Date('2025-11-30T22:30:00.000Z'),
    };

    it('keeps its invoice document and books it, in the same transaction', async () => {
      const { injector, steps, client, updateDocument, insertExpenses } = buildInjector();

      const updated = await updateDeelInvoiceRecord(
        injector,
        paidPurchase,
        { chargeId: 'receipt-charge' },
        [PURCHASE_ENTRY],
      );

      expect(steps).toEqual([
        'read document',
        'begin',
        'move document',
        'update invoice record',
        'lock receipt-charge',
        'book 1 entries',
        'commit',
      ]);
      expect(updateDocument).toHaveBeenCalledWith(
        { documentId: 'document-1', chargeId: 'receipt-charge' },
        client,
      );
      expect(insertExpenses).toHaveBeenCalledWith(
        {
          miscExpenses: [
            {
              chargeId: 'receipt-charge',
              ownerId: 'owner-1',
              debtorId: 'category-credits',
              creditorId: 'category-fees',
              amount: 3000,
              currency: Currency.Usd,
              description: 'INV-0001: prepaid Deel credits purchase',
              invoiceDate: '2025-12-01',
              valueDate: new Date('2025-11-30T22:30:00.000Z'),
            },
          ],
        },
        client,
      );
      expect(updated.creditsPurchase).toEqual({ booked: true, documentType: 'INVOICE' });
    });

    it('books it on the charge it creates for the payment, after the payment entries', async () => {
      const { injector, steps } = buildInjector();

      await updateDeelInvoiceRecord(
        injector,
        paidPurchase,
        { newCharge: { userDescription: 'Deel payroll' } },
        [PURCHASE_ENTRY],
      );

      expect(steps.slice(steps.indexOf('begin'))).toEqual([
        'begin',
        'generate charge',
        'move document',
        'update invoice record',
        'lock new-charge',
        'book 1 entries',
        'commit',
      ]);
    });

    it('books it once when the payment is recorded again', async () => {
      const { injector, updateDocument, insertExpenses } = buildInjector();

      await updateDeelInvoiceRecord(injector, paidPurchase, { chargeId: 'receipt-charge' }, [
        PURCHASE_ENTRY,
      ]);
      const again = await updateDeelInvoiceRecord(
        injector,
        paidPurchase,
        { chargeId: 'receipt-charge' },
        [PURCHASE_ENTRY],
      );

      // the second run finds the entry the first booked on the charge
      expect(updateDocument).toHaveBeenLastCalledWith(
        { documentId: 'document-1', chargeId: 'receipt-charge' },
        expect.anything(),
      );
      expect(insertExpenses).toHaveBeenCalledTimes(1);
      expect(again.creditsPurchase).toEqual({ booked: true, documentType: 'INVOICE' });
    });

    it('does not book again an entry the charge holds', async () => {
      // the entry was booked by hand on the payment's charge
      const { injector, insertExpenses, updateDocument } = buildInjector({
        existingExpenses: [
          {
            charge_id: 'receipt-charge',
            debtor_id: 'category-credits',
            creditor_id: 'category-fees',
            amount: '3000.00',
            description: 'INV-0001: prepaid Deel credits purchase',
          },
        ],
      });

      const updated = await updateDeelInvoiceRecord(
        injector,
        paidPurchase,
        { chargeId: 'receipt-charge' },
        [PURCHASE_ENTRY],
      );

      expect(updateDocument).toHaveBeenCalledWith(
        { documentId: 'document-1', chargeId: 'receipt-charge' },
        expect.anything(),
      );
      expect(insertExpenses).not.toHaveBeenCalled();
      expect(updated.creditsPurchase).toEqual({ booked: true, documentType: 'INVOICE' });
    });

    it.each(['OTHER', 'RECEIPT', 'CREDIT_INVOICE'])(
      'leaves a document changed by hand to %s as it is, and books nothing',
      async documentType => {
        const { injector, client, updateDocument, insertExpenses } = buildInjector({
          documentType,
        });

        const updated = await updateDeelInvoiceRecord(
          injector,
          paidPurchase,
          { chargeId: 'receipt-charge' },
          [PURCHASE_ENTRY],
        );

        expect(updateDocument).toHaveBeenCalledWith(
          { documentId: 'document-1', chargeId: 'receipt-charge' },
          client,
        );
        expect(insertExpenses).not.toHaveBeenCalled();
        expect(updated.creditsPurchase).toEqual({ booked: false, documentType });
      },
    );

    it('keeps the invoice document while there is nothing to book, so the purchase stays in the books', async () => {
      const { injector, client, updateDocument, insertExpenses } = buildInjector();

      // no entries: the prepaid credits tax category is not set, or Deel's data does not allow one
      const updated = await updateDeelInvoiceRecord(injector, paidPurchase, {
        chargeId: 'receipt-charge',
      });

      expect(updateDocument).toHaveBeenCalledWith(
        { documentId: 'document-1', chargeId: 'receipt-charge' },
        client,
      );
      expect(insertExpenses).not.toHaveBeenCalled();
      expect(updated.creditsPurchase).toEqual({ booked: false, documentType: 'INVOICE' });
    });

    it('books nothing for an invoice that is not a credits purchase', async () => {
      const { injector, client, updateDocument, insertExpenses } = buildInjector();

      const updated = await updateDeelInvoiceRecord(
        injector,
        paidMatch,
        { chargeId: 'receipt-charge' },
        [PURCHASE_ENTRY],
      );

      expect(updateDocument).toHaveBeenCalledWith(
        { documentId: 'document-1', chargeId: 'receipt-charge' },
        client,
      );
      expect(insertExpenses).not.toHaveBeenCalled();
      expect(updated.creditsPurchase).toBeNull();
    });
  });
});

describe('getDeelBusinessId and getDeelBookkeepingSettings', () => {
  function buildInjector(
    statuses: {
      provider: string;
      businessId: string | null;
      prepaidCreditsTaxCategoryId?: string | null;
      feesTaxCategoryId?: string | null;
    }[],
  ) {
    const getProviderStatuses = vi.fn(async () =>
      statuses.map(status => ({ ...status, configuredAt: '2025-01-01T00:00:00.000Z' })),
    );
    return {
      get: (token: unknown) => {
        if (token === ProviderCredentialsProvider) {
          return { getProviderStatuses };
        }
        throw new Error(`Unexpected provider requested: ${String(token)}`);
      },
    } as unknown as Injector;
  }

  it('returns the business set on the tenant Deel integration', async () => {
    const injector = buildInjector([
      { provider: 'green_invoice', businessId: 'business-green-invoice' },
      { provider: 'deel', businessId: DEEL_BUSINESS },
    ]);

    await expect(getDeelBusinessId(injector)).resolves.toBe(DEEL_BUSINESS);
  });

  it('falls back to the default Deel business when the integration has none set', async () => {
    const injector = buildInjector([{ provider: 'deel', businessId: null }]);

    await expect(getDeelBusinessId(injector)).resolves.toBe(DEFAULT_DEEL_BUSINESS_ID);
  });

  it('falls back to the default Deel business when the tenant has no Deel integration', async () => {
    const injector = buildInjector([
      { provider: 'green_invoice', businessId: 'business-green-invoice' },
    ]);

    await expect(getDeelBusinessId(injector)).resolves.toBe(DEFAULT_DEEL_BUSINESS_ID);
  });

  it('returns the tax categories set on the tenant Deel integration', async () => {
    const injector = buildInjector([
      {
        provider: 'green_invoice',
        businessId: 'business-green-invoice',
        prepaidCreditsTaxCategoryId: 'category-other',
        feesTaxCategoryId: 'category-other',
      },
      {
        provider: 'deel',
        businessId: DEEL_BUSINESS,
        prepaidCreditsTaxCategoryId: 'category-credits',
        feesTaxCategoryId: 'category-fees',
      },
    ]);

    await expect(getDeelBookkeepingSettings(injector)).resolves.toEqual({
      deelBusinessId: DEEL_BUSINESS,
      prepaidCreditsTaxCategoryId: 'category-credits',
      feesTaxCategoryId: 'category-fees',
    });
  });

  it('sets no tax categories while the integration has none, or the tenant has no integration', async () => {
    await expect(
      getDeelBookkeepingSettings(
        buildInjector([
          {
            provider: 'deel',
            businessId: null,
            prepaidCreditsTaxCategoryId: null,
            feesTaxCategoryId: 'category-fees',
          },
        ]),
      ),
    ).resolves.toEqual({
      deelBusinessId: DEFAULT_DEEL_BUSINESS_ID,
      prepaidCreditsTaxCategoryId: null,
      feesTaxCategoryId: 'category-fees',
    });
    await expect(getDeelBookkeepingSettings(buildInjector([]))).resolves.toEqual({
      deelBusinessId: DEFAULT_DEEL_BUSINESS_ID,
      prepaidCreditsTaxCategoryId: null,
      feesTaxCategoryId: null,
    });
  });
});

describe('isDeelDocument', () => {
  function document(fields: Partial<IGetDocumentsByChargeIdResult>) {
    return {
      creditor_id: 'business-other',
      debtor_id: 'owner-1',
      type: 'INVOICE',
      ...fields,
    } as IGetDocumentsByChargeIdResult;
  }

  it('matches a financial document of the given Deel business on either side', () => {
    expect(isDeelDocument(document({ creditor_id: DEEL_BUSINESS }), DEEL_BUSINESS)).toBe(true);
    expect(
      isDeelDocument(
        document({ debtor_id: DEEL_BUSINESS, creditor_id: 'owner-1', type: 'CREDIT_INVOICE' }),
        DEEL_BUSINESS,
      ),
    ).toBe(true);
  });

  it('does not match another business or a non-financial document', () => {
    // a document of the default Deel business is not a Deel document of a tenant set to another
    expect(
      isDeelDocument(document({ creditor_id: DEFAULT_DEEL_BUSINESS_ID }), DEEL_BUSINESS),
    ).toBe(false);
    expect(
      isDeelDocument(document({ creditor_id: DEEL_BUSINESS, type: 'OTHER' }), DEEL_BUSINESS),
    ).toBe(false);
  });
});

describe('validateContracts', () => {
  it('links a contract missing from the DB to the given Deel business', async () => {
    const insertDeelContract = vi.fn(async () => []);
    const injector = {
      get: (token: unknown) => {
        if (token === DeelContractsProvider) {
          return {
            getEmployeeByContractIdLoader: {
              load: vi.fn(async (contractId: string) =>
                contractId === 'contract-known' ? { contract_id: contractId } : undefined,
              ),
            },
            insertDeelContract,
          };
        }
        throw new Error(`Unexpected provider requested: ${String(token)}`);
      },
    } as unknown as Injector;
    const contractsInfo: Parameters<typeof validateContracts>[0] = new Map([
      [
        'contract-known',
        {
          contract_start_date: '2025-01-01',
          contractor_employee_name: 'Alice Example',
          contractor_unique_identifier: 'worker-1',
        },
      ],
      [
        'contract-new',
        {
          contract_start_date: '2025-02-01',
          contractor_employee_name: 'Bob Example',
          contractor_unique_identifier: 'worker-2',
        },
      ],
    ]);

    await validateContracts(contractsInfo, injector, DEEL_BUSINESS);

    expect(insertDeelContract).toHaveBeenCalledTimes(1);
    expect(insertDeelContract).toHaveBeenCalledWith({
      contractId: 'contract-new',
      contractorId: 'worker-2',
      contractorName: 'Bob Example',
      contractStartDate: '2025-02-01',
      businessId: DEEL_BUSINESS,
    });
  });
});

/** A Deel invoice as the API returns it, and the record it was stored as, unchanged */
function storedInvoice(
  invoiceFields: Partial<Invoice> = {},
  recordFields: Partial<IGetInvoicesByIdsResult> = {},
) {
  const invoice = {
    id: 'invoice-1',
    amount: '1000',
    currency: 'USD',
    deel_fee: null,
    is_overdue: false,
    issued_at: '2025-11-30T22:30:00.000Z',
    label: 'INV-0001',
    paid_at: '2025-12-02T10:00:00.000Z',
    status: 'paid',
    total: '1000',
    vat_total: null,
    ...invoiceFields,
  } as Invoice;
  const record = {
    id: 'invoice-1',
    amount: '1000.00',
    contract_type: 'eor',
    deel_fee: '0.00',
    document_id: 'document-1',
    is_overdue: false,
    paid_at: new Date('2025-12-02T10:00:00.000Z'),
    payment_id: 'receipt-1',
    status: 'paid',
    total: '1000.00',
    total_payment_currency: '1000.00',
    vat_total: null,
    ...recordFields,
  } as IGetInvoicesByIdsResult;
  return { invoice, record };
}

describe('getDeelDocumentType', () => {
  it('records a refunded invoice as a credit invoice, and any other as an invoice', () => {
    expect(getDeelDocumentType('refunded')).toBe(DocumentType.CreditInvoice);
    expect(getDeelDocumentType('paid')).toBe(DocumentType.Invoice);
    expect(getDeelDocumentType('credited')).toBe(DocumentType.Invoice);
  });
});

describe('getDeelInvoiceRecordChanges', () => {
  it('finds no change when the amounts differ only in format', () => {
    // a missing VAT total or fee is a zero one, and "1000" is "1000.00"
    const { invoice, record } = storedInvoice({}, { vat_total: '0.00' });

    expect(getDeelInvoiceRecordChanges(record, invoice)).toBeNull();
  });

  it('sets only the status and amounts that changed', () => {
    const { invoice, record } = storedInvoice({
      status: 'refunded',
      total: '1100',
      vat_total: '100',
      deel_fee: '25',
      is_overdue: true,
    });

    expect(getDeelInvoiceRecordChanges(record, invoice)).toEqual({
      id: 'invoice-1',
      status: 'refunded',
      total: '1100',
      vatTotal: '100',
      deelFee: '25',
      isOverdue: true,
    });
  });

  it('carries a changed amount to the payment total of a record without a payment', () => {
    const { invoice, record } = storedInvoice({ amount: '900' }, { payment_id: '' });

    expect(getDeelInvoiceRecordChanges(record, invoice)).toEqual({
      id: 'invoice-1',
      amount: '900',
      totalPaymentCurrency: '900',
    });
  });

  it('sets a VAT total that is gone to 0, and keeps the payment date of an invoice Deel sends without one', () => {
    const { invoice, record } = storedInvoice({ paid_at: '' }, { vat_total: '100.00' });

    expect(getDeelInvoiceRecordChanges(record, invoice)).toEqual({
      id: 'invoice-1',
      vatTotal: '0.00',
    });
  });

  it('stores the billing type of a record stored without one', () => {
    const { invoice, record } = storedInvoice({ billing_type: 'FEE' }, { billing_type: null });

    expect(getDeelInvoiceRecordChanges(record, invoice)).toEqual({
      id: 'invoice-1',
      billingType: 'FEE',
    });
  });

  it('finds no change when the billing type is the stored one', () => {
    const { invoice, record } = storedInvoice({ billing_type: 'FEE' }, { billing_type: 'FEE' });

    expect(getDeelInvoiceRecordChanges(record, invoice)).toBeNull();
  });

  it('sets a new payment date', () => {
    const { invoice, record } = storedInvoice({ paid_at: '2025-12-03T08:00:00.000Z' });

    expect(getDeelInvoiceRecordChanges(record, invoice)).toEqual({
      id: 'invoice-1',
      paidAt: '2025-12-03T08:00:00.000Z',
    });
  });
});

describe('getDeelDocumentChanges', () => {
  it('turns the document of a refunded invoice into a credit invoice', () => {
    const { invoice, record } = storedInvoice({ status: 'refunded' });

    expect(getDeelDocumentChanges(record, invoice)).toEqual({ type: DocumentType.CreditInvoice });
  });

  it('leaves the document alone when the change does not reach it', () => {
    // a paid invoice's document carries its payment breakdown's total, not the invoice amount
    const { invoice, record } = storedInvoice({ amount: '900', status: 'credited' });

    expect(getDeelDocumentChanges(record, invoice)).toBeNull();
  });

  it('credits back a refunded credits purchase too, as the invoice it is', () => {
    const { invoice, record } = storedInvoice(
      { status: 'refunded' },
      { contract_type: 'prepaid_billing' },
    );

    expect(getDeelDocumentChanges(record, invoice)).toEqual({ type: DocumentType.CreditInvoice });
  });

  it('updates the amount of a document without a payment, and the VAT of any document', () => {
    const { invoice, record } = storedInvoice(
      { amount: '900', vat_total: '90' },
      { payment_id: '' },
    );

    expect(getDeelDocumentChanges(record, invoice)).toEqual({ totalAmount: 900, vatAmount: 90 });
  });
});

describe('refreshDeelInvoiceRecord', () => {
  function buildInjector({ document = { id: 'document-1', charge_id: 'charge-1' } } = {}) {
    const steps: string[] = [];
    const client = { name: 'transaction client' };
    const updateDeelInvoiceRecords = vi.fn(async () => {
      steps.push('update invoice record');
      return [];
    });
    const updateDocument = vi.fn(async () => {
      steps.push('update document');
      return [];
    });
    const loadDocument = vi.fn(async () => {
      steps.push('load document');
      return document;
    });
    const injector = {
      get: (token: unknown) => {
        switch (token) {
          case DeelInvoicesProvider:
            return { updateDeelInvoiceRecords };
          case DocumentsProvider:
            return { getDocumentsByIdLoader: { load: loadDocument }, updateDocument };
          case TenantAwareDBClient:
            return {
              transaction: async (callback: (client: unknown) => Promise<unknown>) => {
                steps.push('begin');
                try {
                  const result = await callback(client);
                  steps.push('commit');
                  return result;
                } catch (error) {
                  steps.push('rollback');
                  throw error;
                }
              },
            };
          default:
            throw new Error(`Unexpected provider requested: ${String(token)}`);
        }
      },
    } as unknown as Injector;
    return { injector, steps, client, updateDeelInvoiceRecords, updateDocument };
  }

  it('updates the invoice record and its document in one transaction', async () => {
    const { injector, steps, client, updateDeelInvoiceRecords, updateDocument } = buildInjector();

    const refreshed = await refreshDeelInvoiceRecord(
      injector,
      storedInvoice({ status: 'refunded', vat_total: '50' }),
    );

    expect(steps).toEqual([
      'load document',
      'begin',
      'update invoice record',
      'update document',
      'commit',
    ]);
    expect(updateDeelInvoiceRecords).toHaveBeenCalledWith(
      { id: 'invoice-1', status: 'refunded', vatTotal: '50' },
      client,
    );
    expect(updateDocument).toHaveBeenCalledWith(
      { documentId: 'document-1', type: DocumentType.CreditInvoice, vatAmount: 50 },
      client,
    );
    expect(refreshed).toEqual({ chargeId: 'charge-1', documentChanged: true });
  });

  it('updates only the invoice record when the document is not affected', async () => {
    const { injector, steps, updateDocument } = buildInjector();

    const refreshed = await refreshDeelInvoiceRecord(injector, storedInvoice({ is_overdue: true }));

    expect(steps).toEqual(['begin', 'update invoice record', 'commit']);
    expect(updateDocument).not.toHaveBeenCalled();
    expect(refreshed).toEqual({ chargeId: null, documentChanged: false });
  });

  it('rolls the invoice record back when the document update fails', async () => {
    const { injector, steps, updateDocument } = buildInjector();
    updateDocument.mockRejectedValueOnce(new Error('update failed'));

    await expect(
      refreshDeelInvoiceRecord(injector, storedInvoice({ status: 'refunded' })),
    ).rejects.toThrow('Error refreshing Deel invoice invoice-1');
    expect(steps).toContain('rollback');
    expect(steps).not.toContain('commit');
  });
});

describe('fetchAndFilterInvoices', () => {
  it('sorts the invoices into new, unpaid recorded and changed recorded ones', async () => {
    const unchanged = storedInvoice({ id: 'invoice-paid' }, { id: 'invoice-paid' });
    const refunded = storedInvoice(
      { id: 'invoice-refunded', status: 'refunded' },
      { id: 'invoice-refunded' },
    );
    const unpaid = storedInvoice(
      { id: 'invoice-unpaid', paid_at: '', status: 'pending', is_overdue: true },
      { id: 'invoice-unpaid', payment_id: '', status: 'pending' },
    );
    const fresh = { ...unchanged.invoice, id: 'invoice-new' };
    const records = new Map(
      [unchanged.record, refunded.record, unpaid.record].map(record => [record.id, record]),
    );
    const injector = {
      get: (token: unknown) => {
        switch (token) {
          case DeelClientProvider:
            return {
              getSalaryInvoices: async () => [
                unchanged.invoice,
                refunded.invoice,
                unpaid.invoice,
                fresh,
              ],
            };
          case DeelContractsProvider:
            return { getEmployeeByContractIdLoader: { loadMany: async () => [] } };
          case DeelInvoicesProvider:
            return { getInvoicesByIdLoader: { load: async (id: string) => records.get(id) } };
          default:
            throw new Error(`Unexpected provider requested: ${String(token)}`);
        }
      },
    } as unknown as Injector;

    const { newInvoices, unmatchedExistingInvoices, changedInvoices } =
      await fetchAndFilterInvoices(injector);

    expect(newInvoices).toEqual([fresh]);
    expect(unmatchedExistingInvoices).toEqual([unpaid.invoice]);
    expect(changedInvoices).toEqual([
      { invoice: refunded.invoice, record: refunded.record },
      { invoice: unpaid.invoice, record: unpaid.record },
    ]);
  });
});

describe('getDeelInvoicesIssuedOn', () => {
  it("finds the records issued on the tenant's day, and the older ones dated by their UTC day", async () => {
    const record = (id: string, issuedAt: string) =>
      ({ id, issued_at: new Date(issuedAt) }) as IGetInvoicesByIssueDatesResult;
    const records = [
      // 1 December in Jerusalem (UTC+2), 30 November in UTC: dated by the tenant's day
      record('tenant-day', '2025-11-30T22:30:00.000Z'),
      // 2 December in Jerusalem, 1 December in UTC: an older record, dated by its UTC day
      record('utc-day', '2025-12-01T23:00:00.000Z'),
      // 30 November on both
      record('day-before', '2025-11-30T21:00:00.000Z'),
    ];
    const getInvoicesByIssueDates = vi.fn(async () => records);
    const injector = {
      get: (token: unknown) => {
        if (token === DeelInvoicesProvider) {
          return { getInvoicesByIssueDates };
        }
        throw new Error(`Unexpected provider requested: ${String(token)}`);
      },
    } as unknown as Injector;

    const issued = await getDeelInvoicesIssuedOn(injector, '2025-12-01' as TimelessDateString);

    // from the start of the tenant's day to the end of the UTC day
    expect(getInvoicesByIssueDates).toHaveBeenCalledWith(
      new Date('2025-11-30T22:00:00.000Z'),
      new Date('2025-12-01T23:59:59.999Z'),
    );
    expect(issued.map(({ id }) => id)).toEqual(['tenant-day', 'utc-day']);
  });
});
