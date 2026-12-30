import { describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { SecurityBusinessesProvider } from '../../../foreign-securities/providers/security-businesses.provider.js';
import { OwnTransfersProvider } from '../../providers/own-transfers.provider.js';
import { TransactionsProvider } from '../../providers/transactions.provider.js';
import { TransferOrdersProvider } from '../../providers/transfer-orders.provider.js';
import { transactionSuggestionsResolvers } from '../transaction-suggestions.resolver.js';

const POALIM_BUSINESS_ID = 'poalim-business';
const SECURITY_BUSINESS_ID = 'security-business';

const SUPPLIER_BUSINESS_ID = 'supplier-business';

type TransferOrderStub = {
  beneficiary_name: string;
  beneficiary_account?: string | null;
  beneficiary_id?: string | null;
};

type TransactionStub = {
  id?: string;
  charge_id?: string | null;
  business_id?: string | null;
  is_fee?: boolean;
  source_description?: string | null;
  source_origin?: string | null;
  amount?: string;
  currency?: string;
};

type InvoiceStub = {
  serial_number: string;
  debtor_id: string | null;
  total_amount: number | null;
  currency_code: string | null;
};

type SuggestionSources = {
  /** The counterparty from the other side of a transfer between own accounts */
  transferCounterparty?: string | null;
  invoices?: InvoiceStub[];
  /** The stored type of the transaction's charge */
  chargeType?: string | null;
  /** Businesses with suggestion phrases */
  suggestionData?: Array<{ id: string; suggestion_data: unknown }>;
};

function createContext(
  transaction: TransactionStub,
  securityKeyOwner: string | null,
  transferOrder: TransferOrderStub | null = null,
  {
    transferCounterparty = null,
    invoices = [],
    chargeType = null,
    suggestionData = [],
  }: SuggestionSources = {},
) {
  const securityLookup = vi.fn().mockResolvedValue(
    securityKeyOwner ? { id: securityKeyOwner } : null,
  );

  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: () =>
          Promise.resolve({
            financialAccounts: { poalimBusinessId: POALIM_BUSINESS_ID },
          }),
      },
    ],
    [
      TransactionsProvider,
      {
        transactionByIdLoader: {
          load: () =>
            Promise.resolve({
              id: 't1',
              charge_id: 'c1',
              business_id: null,
              is_fee: false,
              source_origin: 'POALIM',
              amount: '-1000.00',
              currency: 'USD',
              ...transaction,
            }),
        },
      },
    ],
    [
      ChargesProvider,
      { getChargeByIdLoader: { load: () => Promise.resolve({ id: 'c1', type: chargeType }) } },
    ],
    [SecurityBusinessesProvider, { getSecurityBusinessByIdentifierLoader: { load: securityLookup } }],
    [
      TransferOrdersProvider,
      {
        getTransferOrderByTransactionIdLoader: {
          load: () =>
            Promise.resolve(
              transferOrder && {
                beneficiary_account: null,
                beneficiary_id: null,
                ...transferOrder,
              },
            ),
        },
        getBeneficiaryHistory: () => Promise.resolve([]),
        getSavedBeneficiaryBusinesses: () => Promise.resolve([]),
      },
    ],
    [OwnTransfersProvider, { suggestCounterparty: () => Promise.resolve(transferCounterparty) }],
    [
      DocumentsProvider,
      {
        getIssuedInvoicesByNumberLoader: {
          load: ({ serialNumber }: { serialNumber: string }) =>
            Promise.resolve(invoices.filter(invoice => invoice.serial_number === serialNumber)),
        },
      },
    ],
    // No business carries suggestion phrases, unless the case passes some.
    [
      BusinessesProvider,
      {
        getBusinessSuggestionData: () => Promise.resolve(suggestionData),
        getAllBusinesses: () =>
          Promise.resolve([
            {
              id: SUPPLIER_BUSINESS_ID,
              name: 'Example Supplier GmbH',
              hebrew_name: null,
              suggestion_data: null,
            },
          ]),
      },
    ],
    [
      FinancialEntitiesProvider,
      { getFinancialEntityByIdLoader: { load: (id: string) => Promise.resolve({ id }) } },
    ],
  ]);

  return {
    context: {
      injector: { get: (token: unknown) => providers.get(token) },
    },
    securityLookup,
  };
}

const suggest = async (
  transaction: TransactionStub,
  securityKeyOwner: string | null = null,
  transferOrder: TransferOrderStub | null = null,
  sources: SuggestionSources = {},
) => {
  const { context, securityLookup } = createContext(
    transaction,
    securityKeyOwner,
    transferOrder,
    sources,
  );
  const resolver = transactionSuggestionsResolvers.CommonTransaction!
    .missingInfoSuggestions as unknown as (
    parent: string,
    args: object,
    context: unknown,
    info: unknown,
  ) => Promise<{ business?: { id: string } } | null>;

  const result = await resolver('t1', {}, context, {});
  // The wrapper hands GraphQL a promise for the business; resolve it for the assertions.
  const business = result?.business ? await result.business : null;
  return { result, business, securityLookup };
};

describe('transaction business suggestion — securities', () => {
  it('suggests the security a trade names in its description', async () => {
    const { business, securityLookup } = await suggest(
      { source_description: 'ניע"ז מכירה 0004900001' },
      SECURITY_BUSINESS_ID,
    );

    expect(securityLookup).toHaveBeenCalledWith({
      type: 'POALIM_SECURITY_KEY',
      value: '4900001',
    });
    expect(business).toEqual({ id: SECURITY_BUSINESS_ID });
  });

  it('falls back to Poalim when the key resolves to no security business', async () => {
    // The security exists in the bank's world but has no business yet — the description
    // heuristics still claim it, exactly as before.
    const { business } = await suggest({ source_description: 'ניע"ז קניה 0004900001 FEE' }, null);

    expect(business).toEqual({ id: POALIM_BUSINESS_ID });
  });

  it('does not guess when a description names two securities', async () => {
    const { business, securityLookup } = await suggest(
      { source_description: 'ניע"ז 0004900001 0007654321' },
      SECURITY_BUSINESS_ID,
    );

    expect(securityLookup).not.toHaveBeenCalled();
    expect(business).not.toEqual({ id: SECURITY_BUSINESS_ID });
  });

  it('leaves the fee row to Poalim', async () => {
    const { business, securityLookup } = await suggest(
      { is_fee: true, source_description: 'ניעז עמ׳ תשלום FSEC PYMNT FEE 0004900001' },
      SECURITY_BUSINESS_ID,
    );

    expect(securityLookup).not.toHaveBeenCalled();
    expect(business).toEqual({ id: POALIM_BUSINESS_ID });
  });

  it('suggests nothing once a counterparty is set', async () => {
    const { result } = await suggest(
      { business_id: SECURITY_BUSINESS_ID, source_description: 'ניע"ז מכירה 0004900001' },
      SECURITY_BUSINESS_ID,
    );

    expect(result).toBeNull();
  });
});

describe('transaction business suggestion — foreign transfer orders', () => {
  it('suggests the business the transfer order paid', async () => {
    const { business } = await suggest(
      { source_description: 'העברת מט"ח', amount: '-2500.00' },
      null,
      { beneficiary_name: 'EXAMPLE SUPPLIER GMBH' },
    );

    expect(business).toEqual({ id: SUPPLIER_BUSINESS_ID });
  });

  it('does not take a small transfer with an order for a bank fee', async () => {
    const { business } = await suggest(
      { source_description: 'העברת מט"ח', amount: '-120.00' },
      null,
      { beneficiary_name: 'Someone Unknown Ltd' },
    );

    expect(business).not.toEqual({ id: POALIM_BUSINESS_ID });
  });

  it('keeps the bank fee heuristic for a small transfer without an order', async () => {
    const { business } = await suggest({ source_description: 'העברת מט"ח', amount: '-120.00' });

    expect(business).toEqual({ id: POALIM_BUSINESS_ID });
  });
});

describe('transaction business suggestion — transfers between own accounts', () => {
  it('suggests the business of the account on the other side', async () => {
    const { business } = await suggest(
      { source_origin: 'PAYONEER', source_description: 'Withdrawal to Example Bank (1234)' },
      null,
      null,
      { transferCounterparty: POALIM_BUSINESS_ID },
    );

    expect(business).toEqual({ id: POALIM_BUSINESS_ID });
  });

  it('suggests nothing for a withdrawal whose other side is not known', async () => {
    const { result } = await suggest({
      source_origin: 'PAYONEER',
      source_description: 'Withdrawal to Example Bank (1234)',
    });

    expect(result).toBeNull();
  });
});

describe('transaction business suggestion — payments that name an invoice', () => {
  const CUSTOMER_ID = 'customer-business';
  const invoice = {
    serial_number: '10234',
    debtor_id: CUSTOMER_ID,
    total_amount: 1500,
    currency_code: 'USD',
  };
  const payment = {
    source_origin: 'PAYONEER',
    source_description: 'Payment from EXAMPLE CO - XX-998877 | RMR*IV*10234**1500',
    amount: '1500.00',
  };

  it("suggests the invoice's customer", async () => {
    const { business } = await suggest(payment, null, null, { invoices: [invoice] });

    expect(business).toEqual({ id: CUSTOMER_ID });
  });

  it('suggests nothing when the invoice is of another amount or currency', async () => {
    const otherAmount = await suggest(payment, null, null, {
      invoices: [{ ...invoice, total_amount: 1400 }],
    });
    const otherCurrency = await suggest(payment, null, null, {
      invoices: [{ ...invoice, currency_code: 'EUR' }],
    });

    expect(otherAmount.result).toBeNull();
    expect(otherCurrency.result).toBeNull();
  });

  it('ignores an invoice number on money that went out', async () => {
    const { result } = await suggest({ ...payment, amount: '-1500.00' }, null, null, {
      invoices: [invoice],
    });

    expect(result).toBeNull();
  });
});

describe('transaction business suggestion — conversions', () => {
  // The memo of a conversion names what it was made for, and that business has the word as a phrase.
  const suggestionData = [{ id: SUPPLIER_BUSINESS_ID, suggestion_data: { phrases: ['supplier'] } }];
  const conversion = { source_description: 'קונברסיה supplier dec 2' };

  it('suggests the bank for a transaction of a conversion charge, before any phrase', async () => {
    const { business } = await suggest(conversion, null, null, {
      chargeType: 'CONVERSION',
      suggestionData,
    });

    expect(business).toEqual({ id: POALIM_BUSINESS_ID });
  });

  it('leaves the phrases to decide when the charge is not a conversion', async () => {
    const { business } = await suggest(conversion, null, null, { suggestionData });

    expect(business).toEqual({ id: SUPPLIER_BUSINESS_ID });
  });

  it('does not take the bank of another origin for a conversion', async () => {
    const { business } = await suggest({ ...conversion, source_origin: 'PAYONEER' }, null, null, {
      chargeType: 'CONVERSION',
      suggestionData,
    });

    expect(business).toEqual({ id: SUPPLIER_BUSINESS_ID });
  });
});
