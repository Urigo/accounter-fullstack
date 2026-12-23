import type { Injector } from 'graphql-modules';
import type { PoolClient } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { PaymentReceipts } from '../../../app-providers/deel/schemas.js';
import { MiscExpensesProvider } from '../../../misc-expenses/providers/misc-expenses.provider.js';
import {
  getCreditPurchaseBookings,
  getReceiptCreditBookings,
  getZeroFeeInvoiceAwaitingReceiptNote,
  getZeroFeeInvoiceIssue,
  insertDeelMiscExpenses,
  isSameMiscExpense,
  type DeelBookkeepingSettings,
  type DeelMiscExpense,
} from '../deel-bookkeeping.helper.js';
import type { DeelInvoiceMatch } from '../deel.helper.js';

const SETTINGS: DeelBookkeepingSettings = {
  deelBusinessId: 'business-deel',
  prepaidCreditsTaxCategoryId: 'category-credits',
  feesTaxCategoryId: 'category-fees',
};

const UNSET: DeelBookkeepingSettings = {
  deelBusinessId: 'business-deel',
  prepaidCreditsTaxCategoryId: null,
  feesTaxCategoryId: null,
};

/** A prepaid credits purchase, paid in its own currency late on the tenant's March 31st */
function purchase(overrides: Partial<DeelInvoiceMatch> = {}): DeelInvoiceMatch {
  return {
    id: 'invoice-1',
    label: 'INV-0001',
    status: 'paid',
    currency: 'USD',
    total: '2500.50',
    issued_at: '2026-03-30T08:00:00.000Z',
    paid_at: '2026-03-31T22:30:00.000Z',
    breakdown_contract_type: 'prepaid_billing',
    breakdown_payment_currency: 'USD',
    breakdown_payment_date: '2026-03-31T00:00:00.000Z',
    ...overrides,
  } as DeelInvoiceMatch;
}

/** What the invoices of `creditsReceipt` total when they carry the fees before credits */
const GROSS = 3000;
/** What they total when they are already net of the credits */
const NET = 1499.25;

/** A receipt paid partly from credits, late on the tenant's April 30th */
function creditsReceipt(overrides: Partial<PaymentReceipts> = {}): PaymentReceipts {
  return {
    id: 'receipt-1',
    status: 'paid',
    label: 'REC-0001',
    deel_reference: 'DEEL-REF-0001',
    payment_currency: 'EUR',
    created_at: '2026-04-28T10:00:00.000Z',
    paid_at: '2026-04-30T21:15:00.000Z',
    total: '3000.00',
    total_due: '1499.25',
    prepaid_billing_credits_used: {
      amount: '1234.50',
      original_amount: '1234.50',
      original_currency: 'EUR',
    },
    deel_granted_credits_used: {
      amount: '266.25',
      original_amount: '266.25',
      original_currency: 'EUR',
    },
    general_funds_used: { amount: '0.00', original_amount: null, original_currency: null },
    ...overrides,
  };
}

describe('getCreditPurchaseBookings', () => {
  it('moves the total from the fees to the credits account, on the tenant day of the payment', () => {
    expect(getCreditPurchaseBookings(purchase(), SETTINGS)).toEqual({
      expenses: [
        {
          debtorId: 'category-credits',
          creditorId: 'category-fees',
          amount: 2500.5,
          currency: Currency.Usd,
          description: 'INV-0001: prepaid Deel credits purchase',
          // 01:30 on April 1st in Israel
          invoiceDate: '2026-04-01',
          valueDate: new Date('2026-03-31T22:30:00.000Z'),
        },
      ],
      issues: [],
    });
  });

  it('dates the entry by the breakdown payment date, then the issue date, when Deel reports no payment instant', () => {
    const [byBreakdown] = getCreditPurchaseBookings(purchase({ paid_at: '' }), SETTINGS).expenses;
    expect(byBreakdown.valueDate).toEqual(new Date('2026-03-31T00:00:00.000Z'));
    expect(byBreakdown.invoiceDate).toBe('2026-03-31');

    const [byIssue] = getCreditPurchaseBookings(
      purchase({ paid_at: '', breakdown_payment_date: '' }),
      SETTINGS,
    ).expenses;
    expect(byIssue.valueDate).toEqual(new Date('2026-03-30T08:00:00.000Z'));
    expect(byIssue.invoiceDate).toBe('2026-03-30');
  });

  it('books nothing for an invoice that is not a credits purchase', () => {
    expect(
      getCreditPurchaseBookings(purchase({ breakdown_contract_type: 'eor' }), SETTINGS),
    ).toEqual({ expenses: [], issues: [] });
  });

  it('tells a credits purchase by its billing type when it has no payment row', () => {
    const [entry] = getCreditPurchaseBookings(
      purchase({ billing_type: 'PREPAID_BILLING', breakdown_contract_type: '' }),
      SETTINGS,
    ).expenses;
    expect(entry.creditorId).toBe('category-fees');
  });

  it('books nothing while the credits or the fees account is not set', () => {
    expect(getCreditPurchaseBookings(purchase(), UNSET)).toEqual({ expenses: [], issues: [] });
    expect(
      getCreditPurchaseBookings(purchase(), { ...SETTINGS, prepaidCreditsTaxCategoryId: null }),
    ).toEqual({ expenses: [], issues: [] });
    expect(
      getCreditPurchaseBookings(purchase(), { ...SETTINGS, feesTaxCategoryId: null }),
    ).toEqual({ expenses: [], issues: [] });
  });

  it('books nothing for a purchase of no credits', () => {
    expect(getCreditPurchaseBookings(purchase({ total: '0.00' }), SETTINGS)).toEqual({
      expenses: [],
      issues: [],
    });
  });

  it.each([
    [
      'an invoice that is not paid',
      { status: 'pending' as const },
      'INV-0001: prepaid Deel credits purchase not booked: the invoice is pending, not paid',
    ],
    [
      'an invoice paid in another currency',
      { breakdown_payment_currency: 'EUR' },
      'INV-0001: prepaid Deel credits purchase not booked: it is invoiced in USD but paid in EUR',
    ],
    [
      'an unsupported currency',
      { currency: 'XYZ', breakdown_payment_currency: 'XYZ' },
      'INV-0001: prepaid Deel credits purchase not booked: its currency, XYZ, is not supported',
    ],
    [
      'a total that is not an amount',
      { total: 'n/a' },
      'INV-0001: prepaid Deel credits purchase not booked: its total, n/a, is not an amount to book',
    ],
    [
      'a negative total',
      { total: '-10.00' },
      'INV-0001: prepaid Deel credits purchase not booked: its total, -10.00, is not an amount to book',
    ],
  ])('reports %s instead of booking it', (_case, overrides, issue) => {
    expect(getCreditPurchaseBookings(purchase(overrides), SETTINGS)).toEqual({
      expenses: [],
      issues: [issue],
    });
  });
});

describe('getReceiptCreditBookings', () => {
  const PREPAID_ENTRY: DeelMiscExpense = {
    debtorId: 'business-deel',
    creditorId: 'category-credits',
    amount: 1234.5,
    currency: Currency.Eur,
    description: 'REC-0001: 1,234.50 EUR paid from prepaid credits',
    // 00:15 on May 1st in Israel
    invoiceDate: '2026-05-01' as TimelessDateString,
    valueDate: new Date('2026-04-30T21:15:00.000Z'),
  };
  const GRANTED_ENTRY: DeelMiscExpense = {
    debtorId: 'business-deel',
    creditorId: 'category-credits',
    amount: 266.25,
    currency: Currency.Eur,
    description: 'REC-0001: 266.25 EUR paid from Deel granted credits',
    invoiceDate: '2026-05-01' as TimelessDateString,
    valueDate: new Date('2026-04-30T21:15:00.000Z'),
  };

  it('debits Deel and credits the credits account for the credits used when the invoices carry the fees before credits', () => {
    expect(getReceiptCreditBookings(creditsReceipt(), SETTINGS, GROSS)).toEqual({
      expenses: [PREPAID_ENTRY, GRANTED_ENTRY],
      issues: [],
    });
    // the fees account is not needed for it
    expect(
      getReceiptCreditBookings(creditsReceipt(), { ...SETTINGS, feesTaxCategoryId: null }, GROSS),
    ).toEqual({ expenses: [PREPAID_ENTRY, GRANTED_ENTRY], issues: [] });
  });

  it('moves the credits used back to the fees account when the invoices are net of them', () => {
    expect(getReceiptCreditBookings(creditsReceipt(), SETTINGS, NET)).toEqual({
      expenses: [
        { ...PREPAID_ENTRY, debtorId: 'category-fees' },
        { ...GRANTED_ENTRY, debtorId: 'category-fees' },
      ],
      issues: [],
    });
  });

  it('moves the credits used to the fees account for a receipt paid from credits alone, whose total due is its total', () => {
    // Deel's dbc_credits receipts: their invoices are fee invoices of 0, paid from credits
    const creditsOnly = creditsReceipt({ total: '1500.75', total_due: '1500.75' });
    expect(getReceiptCreditBookings(creditsOnly, SETTINGS, 0)).toEqual({
      expenses: [
        { ...PREPAID_ENTRY, debtorId: 'category-fees' },
        { ...GRANTED_ENTRY, debtorId: 'category-fees' },
      ],
      issues: [],
    });
  });

  it('reports the credits used when it cannot tell the account to debit', () => {
    expect(
      getReceiptCreditBookings(creditsReceipt(), { ...SETTINGS, feesTaxCategoryId: null }, NET)
        .issues,
    ).toEqual([
      'REC-0001: prepaid credits used not booked: its invoices are net of the credits, and no fees tax category is set',
      'REC-0001: Deel granted credits used not booked: its invoices are net of the credits, and no fees tax category is set',
    ]);
    expect(getReceiptCreditBookings(creditsReceipt(), SETTINGS, 2000).issues).toEqual([
      'REC-0001: prepaid credits used not booked: its invoices total 2,000.00, neither its total before credits (3000.00) nor after (1499.25)',
      'REC-0001: Deel granted credits used not booked: its invoices total 2,000.00, neither its total before credits (3000.00) nor after (1499.25)',
    ]);
    expect(
      getReceiptCreditBookings(creditsReceipt({ total: undefined }), SETTINGS, GROSS).issues,
    ).toEqual([
      'REC-0001: prepaid credits used not booked: Deel reports no total before and after credits for the receipt',
      'REC-0001: Deel granted credits used not booked: Deel reports no total before and after credits for the receipt',
    ]);
  });

  it('books nothing while the credits account is not set', () => {
    expect(getReceiptCreditBookings(creditsReceipt(), UNSET, GROSS)).toEqual({
      expenses: [],
      issues: [],
    });
    expect(
      getReceiptCreditBookings(
        creditsReceipt(),
        { ...SETTINGS, prepaidCreditsTaxCategoryId: null },
        GROSS,
      ),
    ).toEqual({ expenses: [], issues: [] });
  });

  it('books nothing for credits not used', () => {
    expect(
      getReceiptCreditBookings(
        creditsReceipt({
          prepaid_billing_credits_used: {
            amount: '0.00',
            original_amount: null,
            original_currency: null,
          },
          deel_granted_credits_used: undefined,
        }),
        SETTINGS,
        GROSS,
      ),
    ).toEqual({ expenses: [], issues: [] });
  });

  it('names the receipt by its Deel reference, then its id, when it has no label', () => {
    const [byReference] = getReceiptCreditBookings(
      creditsReceipt({ label: undefined }),
      SETTINGS,
      GROSS,
    ).expenses;
    expect(byReference.description).toBe('DEEL-REF-0001: 1,234.50 EUR paid from prepaid credits');

    const [byId] = getReceiptCreditBookings(
      creditsReceipt({ label: '', deel_reference: null }),
      SETTINGS,
      GROSS,
    ).expenses;
    expect(byId.description).toBe('receipt-1: 1,234.50 EUR paid from prepaid credits');
  });

  it('dates the entries by the creation of the receipt when Deel reports no payment', () => {
    const { expenses } = getReceiptCreditBookings(
      creditsReceipt({ paid_at: null }),
      SETTINGS,
      GROSS,
    );
    expect(expenses.map(({ invoiceDate, valueDate }) => [invoiceDate, valueDate])).toEqual([
      ['2026-04-28', new Date('2026-04-28T10:00:00.000Z')],
      ['2026-04-28', new Date('2026-04-28T10:00:00.000Z')],
    ]);
  });

  it('reports prepaid credits held in another currency than the payment, and books the rest', () => {
    expect(
      getReceiptCreditBookings(
        creditsReceipt({
          prepaid_billing_credits_used: {
            amount: '1234.50',
            original_amount: '1300.00',
            original_currency: 'USD',
          },
        }),
        SETTINGS,
        GROSS,
      ),
    ).toEqual({
      expenses: [GRANTED_ENTRY],
      issues: [
        'REC-0001: prepaid credits used not booked: they were held in USD, but the receipt is paid in EUR',
      ],
    });
  });

  it('reports prepaid credits whose amount taken differs from the amount used', () => {
    expect(
      getReceiptCreditBookings(
        creditsReceipt({
          prepaid_billing_credits_used: {
            amount: '1234.50',
            original_amount: '1200.00',
            original_currency: 'EUR',
          },
        }),
        SETTINGS,
        GROSS,
      ).issues,
    ).toEqual([
      'REC-0001: prepaid credits used not booked: Deel reports 1200.00 EUR taken from them, but 1234.50 EUR used',
    ]);
  });

  it('books Deel-granted credits whatever currency Deel held them in', () => {
    expect(
      getReceiptCreditBookings(
        creditsReceipt({
          prepaid_billing_credits_used: undefined,
          deel_granted_credits_used: {
            amount: '266.25',
            original_amount: '290.00',
            original_currency: 'USD',
          },
        }),
        SETTINGS,
        GROSS,
      ),
    ).toEqual({ expenses: [GRANTED_ENTRY], issues: [] });
  });

  it('reports what it cannot book', () => {
    expect(
      getReceiptCreditBookings(creditsReceipt({ payment_currency: 'XYZ' }), SETTINGS, GROSS).issues,
    ).toEqual([
      'REC-0001: prepaid credits used not booked: the payment currency, XYZ, is not supported',
      'REC-0001: Deel granted credits used not booked: the payment currency, XYZ, is not supported',
    ]);
    expect(
      getReceiptCreditBookings(creditsReceipt({ paid_at: null, created_at: undefined }), SETTINGS, GROSS)
        .issues,
    ).toEqual([
      'REC-0001: prepaid credits used not booked: Deel reports no payment date for the receipt',
      'REC-0001: Deel granted credits used not booked: Deel reports no payment date for the receipt',
    ]);
    expect(
      getReceiptCreditBookings(
        creditsReceipt({
          deel_granted_credits_used: {
            amount: '-5.00',
            original_amount: '-5.00',
            original_currency: 'EUR',
          },
        }),
        SETTINGS,
        GROSS,
      ),
    ).toEqual({
      expenses: [PREPAID_ENTRY],
      issues: [
        'REC-0001: Deel granted credits used not booked: the amount used, -5.00, is not an amount to book',
      ],
    });
  });
});

describe('getZeroFeeInvoiceIssue', () => {
  it('reports a fee invoice of 0', () => {
    expect(
      getZeroFeeInvoiceIssue({ id: 'invoice-2', label: 'INV-0002', billing_type: 'FEE', total: '0.00' }),
    ).toBe(
      'INV-0002: a fee invoice of 0. If Deel paid its fees from prepaid credits, book the fees its PDF shows from the credits account to the fees account by hand',
    );
  });

  it.each([
    ['a fee invoice with a total', { billing_type: 'FEE' as const, total: '450.00' }],
    ['a work invoice of 0', { billing_type: 'WORK' as const, total: '0.00' }],
  ])('reports nothing for %s', (_case, overrides) => {
    expect(getZeroFeeInvoiceIssue({ id: 'invoice-2', label: 'INV-0002', ...overrides })).toBeNull();
  });
});

describe('getZeroFeeInvoiceAwaitingReceiptNote', () => {
  it('notes a fee invoice of 0 waiting for its receipt, and asks for no booking by hand', () => {
    expect(
      getZeroFeeInvoiceAwaitingReceiptNote({
        id: 'invoice-2',
        label: 'INV-0002',
        billing_type: 'FEE',
        total: '0.00',
      }),
    ).toBe(
      'INV-0002: a fee invoice of 0 that Deel has not issued a receipt for yet. If Deel paid it from prepaid credits, a later sync books those credits once the receipt is issued. Do not book them by hand',
    );
  });

  it.each([
    ['a fee invoice with a total', { billing_type: 'FEE' as const, total: '450.00' }],
    ['a work invoice of 0', { billing_type: 'WORK' as const, total: '0.00' }],
  ])('notes nothing for %s', (_case, overrides) => {
    expect(
      getZeroFeeInvoiceAwaitingReceiptNote({ id: 'invoice-2', label: 'INV-0002', ...overrides }),
    ).toBeNull();
  });
});

describe('isSameMiscExpense', () => {
  const entry = getCreditPurchaseBookings(purchase(), SETTINGS).expenses[0];
  const row = {
    debtor_id: 'category-credits',
    creditor_id: 'category-fees',
    amount: '2500.50',
    description: 'INV-0001: prepaid Deel credits purchase',
  };

  it('matches a misc expense of the same sides, amount and description', () => {
    expect(isSameMiscExpense(row, entry)).toBe(true);
  });

  it.each([
    ['debtor', { debtor_id: 'category-other' }],
    ['creditor', { creditor_id: 'business-other' }],
    ['amount', { amount: '2500.00' }],
    ['description', { description: 'Credits bought by hand' }],
  ])('does not match another %s', (_field, override) => {
    expect(isSameMiscExpense({ ...row, ...override }, entry)).toBe(false);
  });
});

describe('insertDeelMiscExpenses', () => {
  const client = { name: 'transaction-client' } as unknown as PoolClient;
  const [prepaidEntry, grantedEntry] = getReceiptCreditBookings(
    creditsReceipt(),
    SETTINGS,
    GROSS,
  ).expenses;

  function buildInjector(existing: Array<Record<string, unknown>> = []) {
    const getExpensesByChargeIdWithChargeLock = vi.fn(async () => existing);
    const insertExpenses = vi.fn(async () => []);
    const injector = {
      get: (token: unknown) => {
        if (token === MiscExpensesProvider) {
          return { getExpensesByChargeIdWithChargeLock, insertExpenses };
        }
        throw new Error(`Unexpected provider ${String(token)}`);
      },
    } as unknown as Injector;
    return { injector, getExpensesByChargeIdWithChargeLock, insertExpenses };
  }

  it("books the entries on the charge, owned by the tenant, in the caller's transaction", async () => {
    const { injector, getExpensesByChargeIdWithChargeLock, insertExpenses } = buildInjector();

    await expect(
      insertDeelMiscExpenses(injector, client, {
        chargeId: 'charge-1',
        ownerId: 'owner-1',
        expenses: [prepaidEntry, grantedEntry],
      }),
    ).resolves.toEqual([prepaidEntry, grantedEntry]);

    expect(getExpensesByChargeIdWithChargeLock).toHaveBeenCalledWith('charge-1', client);
    expect(insertExpenses).toHaveBeenCalledWith(
      {
        miscExpenses: [
          {
            chargeId: 'charge-1',
            ownerId: 'owner-1',
            debtorId: 'business-deel',
            creditorId: 'category-credits',
            amount: 1234.5,
            currency: Currency.Eur,
            description: 'REC-0001: 1,234.50 EUR paid from prepaid credits',
            invoiceDate: '2026-05-01',
            valueDate: new Date('2026-04-30T21:15:00.000Z'),
          },
          {
            chargeId: 'charge-1',
            ownerId: 'owner-1',
            debtorId: 'business-deel',
            creditorId: 'category-credits',
            amount: 266.25,
            currency: Currency.Eur,
            description: 'REC-0001: 266.25 EUR paid from Deel granted credits',
            invoiceDate: '2026-05-01',
            valueDate: new Date('2026-04-30T21:15:00.000Z'),
          },
        ],
      },
      client,
    );
  });

  it('skips an entry the charge already holds, so a repeated run books nothing twice', async () => {
    const { injector, insertExpenses } = buildInjector([
      {
        id: 'expense-1',
        charge_id: 'charge-1',
        debtor_id: 'business-deel',
        creditor_id: 'category-credits',
        amount: '1234.50',
        description: 'REC-0001: 1,234.50 EUR paid from prepaid credits',
      },
    ]);

    await expect(
      insertDeelMiscExpenses(injector, client, {
        chargeId: 'charge-1',
        ownerId: 'owner-1',
        expenses: [prepaidEntry, grantedEntry],
      }),
    ).resolves.toEqual([grantedEntry]);
    expect(insertExpenses).toHaveBeenCalledWith(
      { miscExpenses: [expect.objectContaining({ amount: 266.25 })] },
      client,
    );
  });

  it('books nothing when the charge holds every entry', async () => {
    const { injector, insertExpenses } = buildInjector([
      {
        debtor_id: 'business-deel',
        creditor_id: 'category-credits',
        amount: '1234.5',
        description: 'REC-0001: 1,234.50 EUR paid from prepaid credits',
      },
    ]);

    await expect(
      insertDeelMiscExpenses(injector, client, {
        chargeId: 'charge-1',
        ownerId: 'owner-1',
        // the same entry twice books it once at most
        expenses: [prepaidEntry, prepaidEntry],
      }),
    ).resolves.toEqual([]);
    expect(insertExpenses).not.toHaveBeenCalled();
  });

  it('books a repeated entry once', async () => {
    const { injector, insertExpenses } = buildInjector();

    await expect(
      insertDeelMiscExpenses(injector, client, {
        chargeId: 'charge-1',
        ownerId: 'owner-1',
        expenses: [grantedEntry, grantedEntry],
      }),
    ).resolves.toEqual([grantedEntry]);
    expect(insertExpenses).toHaveBeenCalledWith(
      { miscExpenses: [expect.objectContaining({ amount: 266.25 })] },
      client,
    );
  });

  it('reads and locks nothing when there is nothing to book', async () => {
    const { injector, getExpensesByChargeIdWithChargeLock, insertExpenses } = buildInjector();

    await expect(
      insertDeelMiscExpenses(injector, client, {
        chargeId: 'charge-1',
        ownerId: 'owner-1',
        expenses: [],
      }),
    ).resolves.toEqual([]);
    expect(getExpensesByChargeIdWithChargeLock).not.toHaveBeenCalled();
    expect(insertExpenses).not.toHaveBeenCalled();
  });
});
