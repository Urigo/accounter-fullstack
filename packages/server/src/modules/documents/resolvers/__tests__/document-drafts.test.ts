import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { GreenInvoiceClientProvider } from '../../../app-providers/green-invoice-client.js';
import { getChargeDocumentsMeta } from '../../../charges/helpers/common.helper.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { ClientsProvider } from '../../../financial-entities/providers/clients.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { DocumentsProvider } from '../../providers/documents.provider.js';
import { IssuedDocumentsProvider } from '../../providers/issued-documents.provider.js';
import { documentsIssuingResolvers } from '../documents-issuing.resolver.js';

/**
 * What the two drafts hold: `newDocumentDraftByCharge` (the charge's "Issue document" button) and
 * `newDocumentDraftByDocument` (issuing out of a document, from its row's menu). Each draft takes
 * its type, income lines, remarks, links and currency from the charge's open documents in Green
 * Invoice, or from its payments when nothing is open. The payment lines themselves are tested with
 * `getPaymentsFromTransactions`; here they stand for the transactions they come from.
 */

vi.mock('../../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
}));

vi.mock('../../../charges/helpers/common.helper.js', () => ({
  getChargeBusinesses: vi.fn(async () => ({ mainBusinessId: CLIENT })),
  getChargeDocumentsMeta: vi.fn(async () => ({ documentsCurrency: 'USD' })),
}));

vi.mock('../../helpers/issue-document.helper.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  deduceVatTypeFromBusiness: vi.fn(async () => 'EXEMPT'),
  getPaymentsFromTransactions: vi.fn(
    async (_injector: unknown, transactions: { id: string; amount: string }[]) =>
      transactions.map(tx => ({ transactionId: tx.id, price: Number(tx.amount) })),
  ),
}));

const OWNER = 'bb000000-0000-4000-8000-0000000000aa';
const CLIENT = 'bb000000-0000-4000-8000-0000000000cc';
const SWIFT = 'bb000000-0000-4000-8000-0000000000ff';
const CHARGE = 'cc000000-0000-4000-8000-000000000001';
const INVOICE = 'dd000000-0000-4000-8000-000000000001';
const PROFORMA = 'dd000000-0000-4000-8000-000000000002';
const INVOICE_RECEIPT = 'dd000000-0000-4000-8000-000000000003';

type Row = Record<string, unknown>;

function transaction(id: string, amount: string, date: string, currency = 'USD'): Row {
  return {
    id,
    amount,
    currency,
    business_id: CLIENT,
    is_fee: false,
    event_date: date,
    debit_date: date,
    debit_date_override: null,
    source_description: `Transfer ${id}`,
  };
}

function localDocument(id: string, type: string, total: number): Row {
  return {
    id,
    charge_id: CHARGE,
    type,
    total_amount: total,
    currency_code: 'USD',
    creditor_id: OWNER,
    debtor_id: CLIENT,
  };
}

/** A document as Green Invoice returns it: types are codes, '_305' a tax invoice. */
function greenInvoiceDocument(localId: string, type: string, number: string, price: number): Row {
  return {
    id: `gi-${localId}`,
    type,
    number,
    vatType: '_1',
    remarks: `Remarks of ${number}`,
    income: [{ description: `Line of ${number}`, quantity: 1, price, currency: 'USD', vatRate: 0 }],
  };
}

let transactions: Row[];
let documents: Row[];
let issuedStatuses: Record<string, 'OPEN' | 'CLOSED'>;
let greenInvoiceDocuments: Record<string, Row | null>;
let client: Row | undefined;
let charge: Row | undefined;

beforeEach(() => {
  transactions = [transaction('first', '1000.00', '2026-03-09')];
  documents = [];
  issuedStatuses = {};
  greenInvoiceDocuments = {};
  client = { business_id: CLIENT, integrations: { greenInvoiceId: 'ee000000-0000-4000-8000-0000000000e1' } };
  charge = { id: CHARGE, owner_id: OWNER, user_description: 'March license' };
  vi.mocked(getChargeDocumentsMeta).mockResolvedValue({ documentsCurrency: 'USD' } as never);
});

function context(): GraphQLModules.Context {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          defaultCryptoConversionFiatCurrency: 'USD',
          financialAccounts: { swiftBusinessId: SWIFT },
          locality: 'ISR',
        }),
      },
    ],
    [ChargesProvider, { getChargeByIdLoader: { load: async () => charge } }],
    [
      DocumentsProvider,
      {
        getDocumentsByChargeIdLoader: { load: async () => documents },
        getDocumentsByIdLoader: { load: async (id: string) => documents.find(d => d.id === id) },
      },
    ],
    [TransactionsProvider, { transactionsByChargeIDLoader: { load: async () => transactions } }],
    [
      IssuedDocumentsProvider,
      {
        getIssuedDocumentsByIdLoader: {
          load: async (id: string) =>
            issuedStatuses[id] ? { id, external_id: `gi-${id}`, status: issuedStatuses[id] } : null,
          loadMany: async (ids: string[]) =>
            ids.map(id =>
              issuedStatuses[id]
                ? { id, external_id: `gi-${id}`, status: issuedStatuses[id] }
                : null,
            ),
        },
      },
    ],
    [ClientsProvider, { getClientByIdLoader: { load: async () => client } }],
    [
      GreenInvoiceClientProvider,
      {
        documentLoader: {
          load: async (externalId: string) => greenInvoiceDocuments[externalId] ?? null,
        },
      },
    ],
  ]);
  const injector = {
    get: (token: unknown) => {
      if (!providers.has(token)) {
        throw new Error(`unexpected provider ${String(token)}`);
      }
      return providers.get(token);
    },
  } as unknown as Injector;
  return { injector } as unknown as GraphQLModules.Context;
}

type Draft = {
  type: string;
  date?: string;
  currency: string;
  remarks?: string | null;
  income?: { description: string; price: number; currency?: string; vatType?: string }[];
  payment?: { transactionId: string; price: number }[];
  linkedDocumentIds?: string[];
  linkType?: string;
};

type DraftResolver<Args> = (
  parent: unknown,
  args: Args,
  context: GraphQLModules.Context,
) => Promise<Draft>;

const query = documentsIssuingResolvers.Query as unknown as {
  newDocumentDraftByCharge: DraftResolver<{ chargeId: string }>;
  newDocumentDraftByDocument: DraftResolver<{ documentId: string; type?: string | null }>;
};

const draftByCharge = () => query.newDocumentDraftByCharge({}, { chargeId: CHARGE }, context());
const draftByDocument = (documentId: string, type?: string) =>
  query.newDocumentDraftByDocument({}, { documentId, type }, context());

function openInvoice(price = 1000) {
  documents.push(localDocument(INVOICE, 'INVOICE', price));
  issuedStatuses[INVOICE] = 'OPEN';
  greenInvoiceDocuments[`gi-${INVOICE}`] = greenInvoiceDocument(INVOICE, '_305', '50001', price);
}

describe('newDocumentDraftByCharge', () => {
  it('drafts a receipt for an open invoice, with its lines, remarks and a link to it', async () => {
    openInvoice();

    const draft = await draftByCharge();

    expect(draft).toMatchObject({
      type: 'RECEIPT',
      date: '2026-03-09',
      currency: 'USD',
      remarks: 'Receipt for Tax Invoice 50001',
      income: [{ description: 'Line of 50001', price: 1000, currency: 'USD', vatType: 'EXEMPT' }],
      payment: [{ transactionId: 'first', price: 1000 }],
      linkedDocumentIds: [`gi-${INVOICE}`],
      linkType: 'LINK',
    });
  });

  it('drafts an invoice-receipt for an open proforma', async () => {
    documents.push(localDocument(PROFORMA, 'PROFORMA', 1000));
    issuedStatuses[PROFORMA] = 'OPEN';
    greenInvoiceDocuments[`gi-${PROFORMA}`] = greenInvoiceDocument(PROFORMA, '_300', '30001', 1000);

    const draft = await draftByCharge();

    expect(draft).toMatchObject({
      type: 'INVOICE_RECEIPT',
      remarks: 'Invoice / Receipt for Proforma Invoice 30001',
      linkedDocumentIds: [`gi-${PROFORMA}`],
      linkType: 'LINK',
    });
  });

  it('ignores the charge’s documents that are no longer open', async () => {
    openInvoice();
    issuedStatuses[INVOICE] = 'CLOSED';

    const draft = await draftByCharge();

    // The owner's invoice is closed and nothing receipts the payment yet: a receipt for it
    expect(draft).toMatchObject({ type: 'RECEIPT', linkedDocumentIds: [], linkType: undefined });
    expect(draft.income).toEqual([
      expect.objectContaining({ description: 'Transfer first', price: 1000 }),
    ]);
  });

  it('drafts an invoice-receipt from the payments when nothing was issued yet', async () => {
    const draft = await draftByCharge();

    expect(draft).toMatchObject({
      type: 'INVOICE_RECEIPT',
      date: '2026-03-09',
      currency: 'USD',
      linkedDocumentIds: [],
    });
    expect(draft.income).toEqual([
      {
        description: 'Transfer first',
        quantity: 1,
        price: 1000,
        currency: 'USD',
        currencyRate: undefined,
        vatType: 'EXEMPT',
      },
    ]);
  });

  it('takes its remarks from the client, else from the charge’s description', async () => {
    expect((await draftByCharge()).remarks).toBe('March license');

    client = { ...client, remark: 'PO 1234 on every document' };
    expect((await draftByCharge()).remarks).toBe('PO 1234 on every document');
  });

  it('is in the payments’ currency, else the documents’, else the default one', async () => {
    transactions = [transaction('eur', '500.00', '2026-03-09', 'EUR')];
    expect((await draftByCharge()).currency).toBe('EUR');

    transactions.push(transaction('usd', '500.00', '2026-03-10'));
    vi.mocked(getChargeDocumentsMeta).mockResolvedValue({ documentsCurrency: 'GBP' } as never);
    expect((await draftByCharge()).currency).toBe('GBP');

    vi.mocked(getChargeDocumentsMeta).mockResolvedValue({ documentsCurrency: null } as never);
    expect((await draftByCharge()).currency).toBe('USD');
  });

  it('drafts a proforma with no lines for a charge with no payments and nothing open', async () => {
    transactions = [];

    const draft = await draftByCharge();

    expect(draft).toMatchObject({ type: 'PROFORMA', income: [], payment: [] });
  });

  it('refuses a charge whose client is not set up in Green Invoice', async () => {
    client = { business_id: CLIENT, integrations: {} };

    await expect(draftByCharge()).rejects.toThrow(
      `Green invoice integration missing for business ID="${CLIENT}"`,
    );
  });

  it('refuses a charge that does not exist', async () => {
    charge = undefined;

    await expect(draftByCharge()).rejects.toThrow(`Charge with ID "${CHARGE}" not found`);
  });

  // The open documents Green Invoice fails to return are logged and filtered out, but the income
  // lines still read every open document, so the missing one crashes the draft. Expected to fail
  // until such a document is skipped: flip to `it` then.
  it.fails('drafts from the payments when Green Invoice does not return the open invoice', async () => {
    openInvoice();
    greenInvoiceDocuments[`gi-${INVOICE}`] = null;

    const draft = await draftByCharge();

    expect(draft.income).toEqual([
      expect.objectContaining({ description: 'Transfer first', price: 1000 }),
    ]);
  });
});

describe('newDocumentDraftByDocument', () => {
  it('drafts a receipt out of an open invoice, for the payments still waiting', async () => {
    openInvoice(2000);
    transactions = [
      transaction('first', '1200.00', '2026-03-09'),
      transaction('second', '800.00', '2026-03-17'),
    ];
    documents.push(localDocument('receipt-1', 'RECEIPT', 1200));

    const draft = await draftByDocument(INVOICE);

    expect(draft).toMatchObject({
      type: 'RECEIPT',
      date: '2026-03-17',
      currency: 'USD',
      remarks: 'Receipt for Tax Invoice 50001',
      income: [{ description: 'Line of 50001', price: 2000 }],
      payment: [{ transactionId: 'second', price: 800 }],
      linkedDocumentIds: [`gi-${INVOICE}`],
      linkType: 'LINK',
    });
  });

  it('credits a closed invoice-receipt: cancels it, with no payment and no date', async () => {
    documents.push(localDocument(INVOICE_RECEIPT, 'INVOICE_RECEIPT', 1000));
    issuedStatuses[INVOICE_RECEIPT] = 'CLOSED';
    greenInvoiceDocuments[`gi-${INVOICE_RECEIPT}`] = greenInvoiceDocument(
      INVOICE_RECEIPT,
      '_320',
      '40001',
      1000,
    );

    const draft = await draftByDocument(INVOICE_RECEIPT);

    expect(draft).toMatchObject({
      type: 'CREDIT_INVOICE',
      remarks: 'Credit Note for Invoice / Receipt 40001',
      income: [{ description: 'Line of 40001', price: 1000 }],
      linkedDocumentIds: [`gi-${INVOICE_RECEIPT}`],
      linkType: 'CANCEL',
    });
    expect(draft.payment).toBeUndefined();
    expect(draft.date).toBeUndefined();
  });

  it('keeps the document’s own remarks for a type that does not settle or credit it', async () => {
    openInvoice();

    const draft = await draftByDocument(INVOICE, 'PROFORMA');

    expect(draft).toMatchObject({ type: 'PROFORMA', remarks: 'Remarks of 50001', linkType: 'LINK' });
  });

  it('refuses a document that was not issued here, or that Green Invoice does not return', async () => {
    documents.push(localDocument(INVOICE, 'INVOICE', 1000));
    await expect(draftByDocument(INVOICE)).rejects.toThrow(
      `Document with ID "${INVOICE}" doesn't seem like a document we issued`,
    );

    issuedStatuses[INVOICE] = 'OPEN';
    await expect(draftByDocument(INVOICE)).rejects.toThrow(
      `Document with ID "${INVOICE}" doesn't have a Green Invoice matching document`,
    );
  });

  it('refuses a document that does not exist', async () => {
    await expect(draftByDocument('missing')).rejects.toThrow('Document with ID "missing" not found');
  });
});
