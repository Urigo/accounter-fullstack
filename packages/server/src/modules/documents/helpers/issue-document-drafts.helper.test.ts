import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import type { _DOLLAR_defs_Document } from '@accounter/green-invoice-graphql';
import { DocumentType } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { IGetContractsByIdsResult } from '../../contracts/types.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import { FinancialBankAccountsProvider } from '../../financial-accounts/providers/financial-bank-accounts.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { ClientsProvider } from '../../financial-entities/providers/clients.provider.js';
import type { IGetTransactionsByChargeIdsResult } from '../../transactions/types.js';
import type { IGetIssuedDocumentsByIdsResult } from '../types.js';
import {
  convertContractToDraft,
  createRemarks,
  getIncomeRecordsFromDocuments,
  getLinkedDocumentsAttributes,
  getPaymentsFromTransactions,
  getTypeFromDocumentsAndTransactions,
} from './issue-document.helper.js';

/**
 * The parts of a document draft that are worked out from what the charge already holds: the type of
 * document to issue next, its income lines, the documents it links to, its payment lines, and the
 * draft of a contract's monthly or annual invoice.
 */

// The Green Invoice client pulls in generated mesh artifacts that only exist after
// `yarn build:tools`; nothing here calls it.
vi.mock('../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
}));

const CLIENT_ID = 'cb000000-0000-4000-8000-000000000001';
const GREEN_INVOICE_CLIENT_ID = 'ee000000-0000-4000-8000-000000000001';

function injectorOf(providers: Map<unknown, unknown>): Injector {
  return {
    get: (token: unknown) => {
      if (!providers.has(token)) {
        throw new Error(`unexpected provider ${String(token)}`);
      }
      return providers.get(token);
    },
  } as unknown as Injector;
}

function transaction(
  overrides: Partial<IGetTransactionsByChargeIdsResult> = {},
): IGetTransactionsByChargeIdsResult {
  return {
    id: 'tx-1',
    account_id: 'account-1',
    amount: '1000.00',
    currency: 'USD',
    event_date: '2026-03-01' as TimelessDateString,
    debit_date: '2026-03-02' as TimelessDateString,
    debit_date_override: null,
    ...overrides,
  } as IGetTransactionsByChargeIdsResult;
}

describe('getTypeFromDocumentsAndTransactions', () => {
  const docs = (...types: DocumentType[]) => types.map(type => ({ type }));

  it('drafts an invoice-receipt for income with nothing issued yet', () => {
    expect(getTypeFromDocumentsAndTransactions([], [transaction()])).toBe(
      DocumentType.InvoiceReceipt,
    );
  });

  it('drafts a proforma when there is neither a document nor a payment', () => {
    expect(getTypeFromDocumentsAndTransactions([], [])).toBe(DocumentType.Proforma);
  });

  it('drafts a receipt for open invoices, one or several', () => {
    expect(getTypeFromDocumentsAndTransactions(docs(DocumentType.Invoice), [transaction()])).toBe(
      DocumentType.Receipt,
    );
    expect(
      getTypeFromDocumentsAndTransactions(docs(DocumentType.Invoice, DocumentType.Invoice), []),
    ).toBe(DocumentType.Receipt);
  });

  it('drafts an invoice-receipt for an open proforma', () => {
    expect(getTypeFromDocumentsAndTransactions(docs(DocumentType.Proforma), [transaction()])).toBe(
      DocumentType.InvoiceReceipt,
    );
  });

  it('falls back to a proforma for open documents of mixed types, or of another type', () => {
    expect(
      getTypeFromDocumentsAndTransactions(docs(DocumentType.Invoice, DocumentType.Proforma), [
        transaction(),
      ]),
    ).toBe(DocumentType.Proforma);
    expect(
      getTypeFromDocumentsAndTransactions(docs(DocumentType.CreditInvoice), [transaction()]),
    ).toBe(DocumentType.Proforma);
  });
});

describe('getIncomeRecordsFromDocuments', () => {
  const greenInvoiceDocument = (income: unknown[], vatType: string = '_1'): _DOLLAR_defs_Document =>
    ({ id: 'gi-1', vatType, income }) as unknown as _DOLLAR_defs_Document;

  it('copies every income line of every document, with the document’s VAT type', () => {
    const lines = getIncomeRecordsFromDocuments([
      greenInvoiceDocument([
        {
          description: 'License',
          quantity: 1,
          price: 2000,
          currency: 'USD',
          vatRate: 0,
          itemId: 'item-1',
        },
        null,
      ]),
      greenInvoiceDocument(
        [{ description: 'Support', quantity: 2, price: 400, currency: 'USD', vatRate: 0 }],
        '_2',
      ),
    ]);

    expect(lines).toEqual([
      {
        description: 'License',
        quantity: 1,
        price: 2000,
        currency: 'USD',
        currencyRate: undefined,
        vatRate: 0,
        itemId: 'item-1',
        vatType: 'EXEMPT',
      },
      {
        description: 'Support',
        quantity: 2,
        price: 400,
        currency: 'USD',
        currencyRate: undefined,
        vatRate: 0,
        itemId: undefined,
        vatType: 'MIXED',
      },
    ]);
  });

  it('refuses an income line with no currency', () => {
    expect(() =>
      getIncomeRecordsFromDocuments([
        greenInvoiceDocument([{ description: 'License', quantity: 1, price: 2000 }]),
      ]),
    ).toThrow('Income currency is missing');
  });
});

describe('getLinkedDocumentsAttributes', () => {
  const issued = (externalId: string) =>
    ({ id: `local-${externalId}`, external_id: externalId }) as IGetIssuedDocumentsByIdsResult;

  it('links the documents by their Green Invoice ids', () => {
    expect(getLinkedDocumentsAttributes([issued('gi-1'), issued('gi-2')])).toEqual({
      linkedDocumentIds: ['gi-1', 'gi-2'],
      linkType: 'LINK',
    });
  });

  it('cancels them when asked to', () => {
    expect(getLinkedDocumentsAttributes([issued('gi-1')], true)).toEqual({
      linkedDocumentIds: ['gi-1'],
      linkType: 'CANCEL',
    });
  });

  it('names no link type when there is nothing to link', () => {
    expect(getLinkedDocumentsAttributes([], true)).toEqual({
      linkedDocumentIds: [],
      linkType: undefined,
    });
  });
});

describe('getPaymentsFromTransactions', () => {
  type Account = { id: string; type: string; account_number: string | null };

  function injectorWith(
    accounts: Record<string, Account>,
    bankAccounts: Record<string, { bank_number: number; branch_number: number }> = {},
  ) {
    return injectorOf(
      new Map<unknown, unknown>([
        [
          FinancialAccountsProvider,
          { getFinancialAccountByAccountIDLoader: { load: async (id: string) => accounts[id] } },
        ],
        [
          FinancialBankAccountsProvider,
          { getFinancialBankAccountByIdLoader: { load: async (id: string) => bankAccounts[id] } },
        ],
      ]),
    );
  }

  it('records a bank transfer with the bank, branch and account it reached', async () => {
    const injector = injectorWith(
      { 'account-1': { id: 'account-1', type: 'BANK_ACCOUNT', account_number: '123456' } },
      { 'account-1': { bank_number: 12, branch_number: 345 } },
    );

    await expect(getPaymentsFromTransactions(injector, [transaction()])).resolves.toEqual([
      {
        currency: 'USD',
        currencyRate: undefined,
        date: '2026-03-02',
        price: 1000,
        type: 'WIRE_TRANSFER',
        transactionId: 'tx-1',
        accountId: 'account-1',
        bankName: '12',
        bankBranch: '345',
        bankAccount: '123456',
      },
    ]);
  });

  it('records a card payment with the card number, as one payment on its event date', async () => {
    const injector = injectorWith({
      'card-1': { id: 'card-1', type: 'CREDIT_CARD', account_number: '4242' },
    });

    const [payment] = await getPaymentsFromTransactions(injector, [
      transaction({ account_id: 'card-1' }),
    ]);

    expect(payment).toMatchObject({
      type: 'CREDIT_CARD',
      cardType: 'MASTERCARD',
      cardNum: '4242',
      numPayments: 1,
      accountId: 'card-1',
    });
    // Unix seconds at the tenant's midnight of the event date
    expect(new Date(payment!.firstPayment! * 1000).toISOString()).toMatch(/^2026-0(2-28|3-01)T/);
  });

  it('records any other account as an OTHER payment with no further details', async () => {
    const injector = injectorWith({
      'crypto-1': { id: 'crypto-1', type: 'CRYPTO_WALLET', account_number: null },
    });

    const [payment] = await getPaymentsFromTransactions(injector, [
      transaction({ account_id: 'crypto-1' }),
    ]);

    expect(payment).toEqual({
      currency: 'USD',
      currencyRate: undefined,
      date: '2026-03-02',
      price: 1000,
      type: 'OTHER',
      transactionId: 'tx-1',
      accountId: 'crypto-1',
    });
  });

  it('dates a payment with no debit date by its event date', async () => {
    const injector = injectorWith({
      'crypto-1': { id: 'crypto-1', type: 'CRYPTO_WALLET', account_number: null },
    });

    const [payment] = await getPaymentsFromTransactions(injector, [
      transaction({ account_id: 'crypto-1', debit_date: null }),
    ]);

    expect(payment!.date).toBe('2026-03-01');
  });

  // The draft's date takes an overridden debit date over the bank one
  // (getDocumentDateOutOfTransactions); its payment lines still take the bank's. Expected to fail
  // until the payment date takes the override too: flip to `it` then.
  it.fails('dates a payment by its overridden debit date, as the document is dated', async () => {
    const injector = injectorWith({
      'crypto-1': { id: 'crypto-1', type: 'CRYPTO_WALLET', account_number: null },
    });

    const [payment] = await getPaymentsFromTransactions(injector, [
      transaction({
        account_id: 'crypto-1',
        debit_date_override: '2026-03-05' as TimelessDateString,
      }),
    ]);

    expect(payment!.date).toBe('2026-03-05');
  });

  it('refuses a transaction whose account, or bank account details, cannot be found', async () => {
    await expect(getPaymentsFromTransactions(injectorWith({}), [transaction()])).rejects.toThrow(
      'Account with ID account-1 not found',
    );

    const noBankDetails = injectorWith({
      'account-1': { id: 'account-1', type: 'BANK_ACCOUNT', account_number: '123456' },
    });
    await expect(getPaymentsFromTransactions(noBankDetails, [transaction()])).rejects.toThrow(
      'Bank account details not found for financial account ID "account-1"',
    );
  });
});

function contract(overrides: Partial<IGetContractsByIdsResult> = {}): IGetContractsByIdsResult {
  return {
    id: 'contract-1',
    client_id: CLIENT_ID,
    product: 'hive',
    plan: 'enterprise',
    billing_cycle: 'monthly',
    amount: 2000,
    currency: 'USD',
    document_type: 'INVOICE',
    start_date: '2026-01-01',
    end_date: '2026-12-31',
    purchase_orders: [],
    remarks: null,
    ...overrides,
  } as unknown as IGetContractsByIdsResult;
}

describe('createRemarks', () => {
  it('names the latest purchase order and the contract’s own remarks', () => {
    expect(createRemarks(contract({ purchase_orders: ['PO-1', 'PO-2'], remarks: 'Net 30' }))).toBe(
      'PO: PO-2, Net 30',
    );
  });

  it('has either part alone, or nothing', () => {
    expect(createRemarks(contract({ purchase_orders: ['PO-1'] }))).toBe('PO: PO-1');
    expect(createRemarks(contract({ remarks: 'Net 30' }))).toBe('Net 30');
    expect(createRemarks(contract())).toBe('');
  });
});

describe('convertContractToDraft', () => {
  function injectorFor({
    business = { id: CLIENT_ID, country: 'USA', exempt_dealer: false },
    client = { business_id: CLIENT_ID, integrations: { greenInvoiceId: GREEN_INVOICE_CLIENT_ID } },
  }: { business?: object | null; client?: object | null } = {}) {
    return injectorOf(
      new Map<unknown, unknown>([
        [
          BusinessesProvider,
          { getBusinessByIdLoader: { load: async () => business ?? undefined } },
        ],
        [ClientsProvider, { getClientByIdLoader: { load: async () => client ?? undefined } }],
      ]),
    );
  }

  it('drafts a monthly contract’s invoice on the first of the next month, for the billed month', async () => {
    const draft = await convertContractToDraft(
      injectorFor(),
      contract({ purchase_orders: ['PO-7'] }),
      'ISR',
      '2026-11-01' as TimelessDateString,
    );

    expect(draft).toMatchObject({
      type: 'INVOICE',
      date: '2026-12-01',
      dueDate: '2026-12-31',
      currency: 'USD',
      language: 'ENGLISH',
      remarks: 'PO: PO-7',
      // A client abroad pays no local VAT
      vatType: 'EXEMPT',
      rounding: false,
      signed: true,
    });
    expect(draft.description).toMatch(/ - November 2026$/);
    expect(draft.income).toEqual([
      {
        description: draft.description,
        quantity: 1,
        price: 2000,
        currency: 'USD',
        vatType: 'EXEMPT',
      },
    ]);
  });

  it('describes an annual contract by its whole term, whatever the issue month', async () => {
    const draft = await convertContractToDraft(
      injectorFor(),
      contract({ billing_cycle: 'annual' }),
      'ISR',
      '2026-11-01' as TimelessDateString,
    );

    expect(draft.description).toMatch(/January 1st, 2026 → December 31st, 2026$/);
    expect(draft.date).toBe('2026-12-01');
  });

  it('charges local VAT to a local client that is not an exempt dealer', async () => {
    const draft = await convertContractToDraft(
      injectorFor({ business: { id: CLIENT_ID, country: 'ISR', exempt_dealer: false } }),
      contract(),
      'ISR',
      '2026-11-01' as TimelessDateString,
    );

    expect(draft.vatType).toBe('MIXED');
  });

  it('refuses a contract whose client is unknown or not set up in Green Invoice', async () => {
    const issueMonth = '2026-11-01' as TimelessDateString;
    await expect(
      convertContractToDraft(injectorFor({ business: null }), contract(), 'ISR', issueMonth),
    ).rejects.toThrow(`Business ID="${CLIENT_ID}" not found`);
    await expect(
      convertContractToDraft(injectorFor({ client: null }), contract(), 'ISR', issueMonth),
    ).rejects.toThrow(`Client not found for business ID="${CLIENT_ID}"`);
    await expect(
      convertContractToDraft(
        injectorFor({ client: { business_id: CLIENT_ID, integrations: {} } }),
        contract(),
        'ISR',
        issueMonth,
      ),
    ).rejects.toThrow(`Green invoice match not found for business ID="${CLIENT_ID}"`);
  });
});
