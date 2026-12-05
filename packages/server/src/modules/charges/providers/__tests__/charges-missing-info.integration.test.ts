import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { MissingChargeInfo } from '../../../../shared/enums.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { ChargesAuthorizationProvider } from '../charges-authorization.provider.js';
import { ChargesProvider } from '../charges.provider.js';

/**
 * The missing-info filter of `ChargesProvider.getChargesByFilters`: the SQL copy of
 * `validateCharge` (helpers/validate.helper.ts). Each charge below isolates one of its rules and
 * states the reasons `validateCharge` gives it, in the order it gives them.
 *
 * The suite owns a fresh owner business with its own admin context (`user_context`), and every
 * query is scoped to it.
 */

let pool: Pool;

const OWNER = randomUUID();
const SUPPLIER = randomUUID(); // local, nothing special
const FOREIGN = randomUUID(); // outside the owner's locality: VAT-less
const EXEMPT_DEALER = randomUUID(); // VAT-less
const SETTLES_WITH_RECEIPT = randomUUID();
const NO_INVOICES = randomUUID(); // no invoices required
const VAT_AUTHORITY = randomUUID(); // the admin context's VAT business
const TAX_CATEGORY = randomUUID(); // every tax category of the admin context but one
const GENERAL_FEES = randomUUID(); // the admin context's general fee tax category
const ACCOUNT_A = randomUUID();
const ACCOUNT_B = randomUUID();
const TAG = randomUUID();
// A year no other suite uses, so this is the latest rate on or before its documents' date
const RATE_DATE = '2030-07-01';
const USD_RATE = 4;

const { Counterparty, Description, Documents, Tags, TaxCategory, Transactions, Vat } =
  MissingChargeInfo;

type DocumentSpec = {
  type: 'INVOICE' | 'RECEIPT' | 'UNPROCESSED';
  date?: string;
  total?: number;
  vat?: number;
  serial?: string;
  creditorId?: string;
  allocationNumber?: string;
  currency?: 'ILS' | 'USD';
};

type ChargeSpec = {
  /** What `validateCharge` reports, in its order. */
  expected: MissingChargeInfo[];
  description?: string | null;
  type?: 'PAYROLL' | 'FINANCIAL' | 'FOREIGN_SECURITIES';
  taxCategoryId?: string | null;
  tagged?: boolean;
  optionalVat?: boolean;
  documentsOptional?: boolean;
  transactions?: { businessId: string | null; accountId?: string }[];
  documents?: DocumentSpec[];
  /** A securities execution booked by the charge directly, with no security business. */
  bookedExecution?: boolean;
};

const invoice = (overrides: Partial<DocumentSpec> = {}): DocumentSpec => ({
  type: 'INVOICE',
  date: '2024-05-01',
  total: 1170,
  vat: 170,
  serial: `INV-${randomUUID().slice(0, 8)}`,
  creditorId: SUPPLIER,
  ...overrides,
});

/** Everything a common expense needs; each case below takes one thing away or changes it. */
const complete = (overrides: Partial<ChargeSpec> = {}): ChargeSpec => ({
  expected: [],
  description: 'Office chairs',
  taxCategoryId: TAX_CATEGORY,
  tagged: true,
  transactions: [{ businessId: SUPPLIER }],
  documents: [invoice()],
  ...overrides,
});

const CHARGES = {
  complete: complete(),
  bare: {
    expected: [Counterparty, Documents, Transactions, Description, Tags, Vat, TaxCategory],
    description: null,
    taxCategoryId: null,
  },
  // String.prototype.trim also drops no-break and other Unicode spaces
  blankDescription: complete({ expected: [Description], description: '   \n' }),
  untagged: complete({ expected: [Tags], tagged: false }),
  noTaxCategory: complete({ expected: [TaxCategory], taxCategoryId: null }),
  // the invoice still names the counterparty, but the transaction is incomplete
  transactionWithoutCounterparty: complete({
    expected: [Transactions],
    transactions: [{ businessId: null }],
  }),
  // two candidates and nothing to choose between them
  ambiguousCounterparty: complete({
    expected: [Counterparty],
    documents: [invoice({ creditorId: FOREIGN })],
  }),
  zeroVat: complete({ expected: [Vat], documents: [invoice({ vat: 0 })] }),
  zeroVatForeign: complete({
    transactions: [{ businessId: FOREIGN }],
    documents: [invoice({ vat: 0, creditorId: FOREIGN })],
  }),
  zeroVatExemptDealer: complete({
    transactions: [{ businessId: EXEMPT_DEALER }],
    documents: [invoice({ vat: 0, creditorId: EXEMPT_DEALER })],
  }),
  zeroVatOptional: complete({ optionalVat: true, documents: [invoice({ vat: 0 })] }),
  receiptOnly: complete({
    expected: [Documents],
    documents: [{ ...invoice(), type: 'RECEIPT' }],
  }),
  receiptSettles: complete({
    transactions: [{ businessId: SETTLES_WITH_RECEIPT }],
    documents: [{ ...invoice({ creditorId: SETTLES_WITH_RECEIPT }), type: 'RECEIPT' }],
  }),
  unprocessedDocument: complete({
    expected: [Documents],
    documents: [invoice(), { type: 'UNPROCESSED' }],
  }),
  invoiceWithoutSerial: complete({ expected: [Documents], documents: [invoice({ serial: '' })] }),
  // 10,000 before VAT in the first half of 2026 needs an allocation number
  allocationMissing: complete({
    expected: [Documents],
    documents: [invoice({ date: '2026-02-01', total: 11_700, vat: 1700 })],
  }),
  allocationGiven: complete({
    documents: [
      invoice({ date: '2026-02-01', total: 11_700, vat: 1700, allocationNumber: '123456789' }),
    ],
  }),
  // ...and 5,000 from June
  allocationBelowBar: complete({
    documents: [invoice({ date: '2026-07-01', total: 4680, vat: 680 })],
  }),
  allocationAboveBar: complete({
    expected: [Documents],
    documents: [invoice({ date: '2026-07-01', total: 5850, vat: 850 })],
  }),
  // in a foreign currency the amount before VAT is converted as a whole: (1,700 - 200) * 4 is
  // 6,000, over the bar, where 1,700 - 200 * 4 would be under it
  allocationAboveBarForeign: complete({
    expected: [Documents],
    documents: [invoice({ date: RATE_DATE, total: 1700, vat: 200, currency: 'USD' })],
  }),
  // (1,170 - 170) * 4 is 4,000
  allocationBelowBarForeign: complete({
    documents: [invoice({ date: RATE_DATE, total: 1170, vat: 170, currency: 'USD' })],
  }),
  noInvoicesRequired: complete({
    transactions: [{ businessId: NO_INVOICES }],
    documents: [],
  }),
  documentsOptional: complete({ documentsOptional: true, documents: [] }),
  // general fees need no counterparty and no documents, but still a valid transaction
  generalFees: complete({
    expected: [Transactions],
    taxCategoryId: GENERAL_FEES,
    transactions: [{ businessId: null }],
    documents: [],
  }),
  // two accounts make it an internal transfer: no documents or tax category needed
  internalTransfer: complete({
    taxCategoryId: null,
    transactions: [
      { businessId: SUPPLIER, accountId: ACCOUNT_A },
      { businessId: SUPPLIER, accountId: ACCOUNT_B },
    ],
    documents: [],
  }),
  // paid to the VAT authority: a monthly VAT charge, which needs a tax category but no documents
  monthlyVat: complete({
    expected: [TaxCategory],
    taxCategoryId: null,
    transactions: [{ businessId: VAT_AUTHORITY }],
    documents: [],
  }),
  payroll: complete({ type: 'PAYROLL', taxCategoryId: null, documents: [] }),
  financial: complete({
    expected: [TaxCategory],
    type: 'FINANCIAL',
    taxCategoryId: null,
    transactions: [],
    documents: [],
  }),
  // a stock distribution: an execution and nothing else
  bookedExecution: complete({
    type: 'FOREIGN_SECURITIES',
    taxCategoryId: null,
    transactions: [],
    documents: [],
    bookedExecution: true,
  }),
} satisfies Record<string, ChargeSpec>;

type ChargeName = keyof typeof CHARGES;

const CHARGE_NAMES = Object.keys(CHARGES) as ChargeName[];
const chargeIds = Object.fromEntries(CHARGE_NAMES.map(name => [name, randomUUID()])) as Record<
  ChargeName,
  string
>;
const chargeNamesById = new Map(CHARGE_NAMES.map(name => [chargeIds[name], name]));
const rawTransactionIds: string[] = [];

function createProvider(): ChargesProvider {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: OWNER },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new ChargesProvider(db, {} as ChargesAuthorizationProvider);
}

type Filters = Parameters<ChargesProvider['getChargesByFilters']>[0];

function query(filters: Partial<Filters> = {}) {
  return createProvider().getChargesByFilters({ ownerIds: [OWNER], ...filters } as Filters);
}

async function matching(missingInfo: MissingChargeInfo[]): Promise<ChargeName[]> {
  const rows = await query({ missingInfo });
  return rows.map(row => chargeNamesById.get(row.id)!).sort();
}

async function insertEntity(id: string, name: string, type: 'business' | 'tax_category') {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, $3, $4)`,
    [id, name, type, id === OWNER ? null : OWNER],
  );
}

/**
 * The suite's USD rate. Exchange rates are global and another suite clears the table, so the test
 * that depends on the rate writes it again right before it queries.
 */
async function upsertRate() {
  await pool.query(
    `INSERT INTO accounter_schema.exchange_rates (exchange_date, usd) VALUES ($1, $2)
     ON CONFLICT (exchange_date) DO UPDATE SET usd = EXCLUDED.usd`,
    [RATE_DATE, USD_RATE],
  );
}

async function seed() {
  await upsertRate();
  await insertEntity(OWNER, 'missing-info owner', 'business');
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
  for (const [id, name, columns] of [
    [SUPPLIER, 'Local Supplier', {}],
    [FOREIGN, 'Foreign Supplier', { country: 'USA' }],
    [EXEMPT_DEALER, 'Exempt Dealer', { exempt_dealer: true }],
    [SETTLES_WITH_RECEIPT, 'Receipt Settler', { can_settle_with_receipt: true }],
    [NO_INVOICES, 'No Invoices', { no_invoices_required: true }],
    [VAT_AUTHORITY, 'VAT Authority', {}],
  ] as const) {
    await insertEntity(id, name, 'business');
    const flags = columns as Record<string, string | boolean>;
    await pool.query(
      `INSERT INTO accounter_schema.businesses
         (id, owner_id, country, exempt_dealer, can_settle_with_receipt, no_invoices_required)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        OWNER,
        flags.country ?? 'ISR',
        flags.exempt_dealer ?? false,
        flags.can_settle_with_receipt ?? false,
        flags.no_invoices_required ?? false,
      ],
    );
  }
  for (const [id, name] of [
    [TAX_CATEGORY, 'Missing-info category'],
    [GENERAL_FEES, 'Missing-info general fees'],
  ] as const) {
    await insertEntity(id, name, 'tax_category');
    await pool.query('INSERT INTO accounter_schema.tax_categories (id, owner_id) VALUES ($1, $2)', [
      id,
      OWNER,
    ]);
  }
  await pool.query(
    `INSERT INTO accounter_schema.user_context (
       owner_id, vat_business_id, tax_business_id, social_security_business_id,
       general_fee_tax_category_id, default_tax_category_id, input_vat_tax_category_id,
       output_vat_tax_category_id, tax_expenses_tax_category_id, exchange_rate_tax_category_id,
       income_exchange_rate_tax_category_id, exchange_rate_revaluation_tax_category_id,
       fee_tax_category_id, fine_tax_category_id, untaxable_gifts_tax_category_id,
       balance_cancellation_tax_category_id, development_foreign_tax_category_id,
       development_local_tax_category_id, expenses_to_pay_tax_category_id,
       expenses_in_advance_tax_category_id, income_to_collect_tax_category_id,
       salary_excess_expenses_tax_category_id
     )
     VALUES ($1, $2, $2, $2, $3, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4)`,
    [OWNER, VAT_AUTHORITY, GENERAL_FEES, TAX_CATEGORY],
  );
  for (const id of [ACCOUNT_A, ACCOUNT_B]) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_accounts (id, account_number, type, owner_id)
       VALUES ($1, $2, 'BANK_ACCOUNT', $3)`,
      [id, `mi-${id.slice(0, 8)}`, OWNER],
    );
  }
  await pool.query('INSERT INTO accounter_schema.tags (id, name, owner_id) VALUES ($1, $2, $3)', [
    TAG,
    'missing-info tag',
    OWNER,
  ]);

  for (const name of CHARGE_NAMES) {
    await seedCharge(chargeIds[name], CHARGES[name]);
  }
}

async function seedCharge(chargeId: string, spec: ChargeSpec) {
  await pool.query(
    `INSERT INTO accounter_schema.charges (
       id, owner_id, user_description, type, tax_category_id, optional_vat, documents_optional_flag
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      chargeId,
      OWNER,
      spec.description ?? null,
      spec.type ?? null,
      spec.taxCategoryId ?? null,
      spec.optionalVat ?? false,
      spec.documentsOptional ?? false,
    ],
  );

  for (const tx of spec.transactions ?? []) {
    const originKey = randomUUID();
    const {
      rows: [raw],
    } = await pool.query<{ id: string }>(
      'INSERT INTO accounter_schema.transactions_raw_list (etherscan_id) VALUES ($1) RETURNING id',
      [originKey],
    );
    rawTransactionIds.push(raw!.id);
    await pool.query(
      `INSERT INTO accounter_schema.transactions (
         id, account_id, charge_id, source_id, source_reference, source_origin, origin_key,
         currency, event_date, debit_date, amount, current_balance, business_id, is_fee,
         currency_rate, owner_id
       )
       VALUES ($1, $2, $3, $4, $5, 'TEST', $6, 'ILS', '2024-05-01', '2024-05-02', -1170, 0, $7,
               false, 1, $8)`,
      [
        randomUUID(),
        tx.accountId ?? ACCOUNT_A,
        chargeId,
        raw!.id,
        `mi-${originKey.slice(0, 8)}`,
        originKey,
        tx.businessId,
        OWNER,
      ],
    );
  }

  for (const doc of spec.documents ?? []) {
    await pool.query(
      `INSERT INTO accounter_schema.documents (
         id, charge_id, type, date, total_amount, vat_amount, currency_code, creditor_id,
         debtor_id, serial_number, allocation_number, owner_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $9)`,
      doc.type === 'UNPROCESSED'
        ? [randomUUID(), chargeId, doc.type, null, null, null, null, null, OWNER, null, null]
        : [
            randomUUID(),
            chargeId,
            doc.type,
            doc.date,
            doc.total,
            doc.vat,
            doc.currency ?? 'ILS',
            doc.creditorId,
            OWNER,
            doc.serial,
            doc.allocationNumber ?? null,
          ],
    );
  }

  if (spec.tagged) {
    await pool.query(
      'INSERT INTO accounter_schema.charge_tags (charge_id, tag_id, owner_id) VALUES ($1, $2, $3)',
      [chargeId, TAG, OWNER],
    );
  }

  if (spec.bookedExecution) {
    const executionId = randomUUID();
    await pool.query(
      `INSERT INTO accounter_schema.poalim_securities_transactions (
         id, owner_id, bank_number, branch_number, account_number, security, trade_date,
         value_date, trade_type, transaction_type, occurrence
       )
       VALUES ($1, $2, 12, 600, 123456, 'MISSING-INFO', '2024-05-01', '2024-05-03', 'BUY', 'TEST', 1)`,
      [executionId, OWNER],
    );
    await pool.query(
      `INSERT INTO accounter_schema.charges_securities_executions (execution_id, charge_id, owner_id)
       VALUES ($1, $2, $3)`,
      [executionId, chargeId, OWNER],
    );
  }
}

async function cleanUp() {
  await pool.query('DELETE FROM accounter_schema.exchange_rates WHERE exchange_date = $1', [
    RATE_DATE,
  ]);
  for (const table of [
    'charge_tags',
    'charges_securities_executions',
    'poalim_securities_transactions',
    'documents',
    'transactions',
    'charges',
    'tags',
    'financial_accounts',
    'user_context',
    'tax_categories',
  ]) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [OWNER]);
  }
  await pool.query('DELETE FROM accounter_schema.transactions_raw_list WHERE id = ANY($1)', [
    rawTransactionIds,
  ]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE owner_id = $1 AND id <> $1', [
    OWNER,
  ]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await seed();
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('ChargesProvider.getChargesByFilters — missing info', () => {
  it('reports what validateCharge reports, in its order, for every rule', async () => {
    await upsertRate();
    const rows = await query({ missingInfo: Object.values(MissingChargeInfo) });
    const reported = Object.fromEntries(
      rows.map(row => [chargeNamesById.get(row.id)!, row.missing_info]),
    );
    const expected = Object.fromEntries(
      CHARGE_NAMES.filter(name => CHARGES[name].expected.length > 0).map(name => [
        name,
        CHARGES[name].expected,
      ]),
    );
    expect(reported).toEqual(expected);
  });

  it('keeps the charges missing any of the reasons asked for', async () => {
    expect(await matching([Vat])).toEqual(['bare', 'zeroVat']);
    expect(await matching([Description, Tags])).toEqual(['bare', 'blankDescription', 'untagged']);
  });

  it('works nothing out without the filter', async () => {
    const rows = await query();
    expect(rows).toHaveLength(CHARGE_NAMES.length);
    expect(rows.every(row => row.missing_info === null)).toBe(true);
  });

  it('treats an empty list as no filter', async () => {
    expect(await query({ missingInfo: [] })).toHaveLength(CHARGE_NAMES.length);
  });

  // The filter adds a condition and nothing else: with any other filter, sort order and page, the
  // result is the charges that filter keeps, in its order, less those missing none of the reasons.
  // Most of these charges share their dates and amounts, so the order also rests on the id
  // tie-break. The foreign-currency charges are left out: they rest on the global exchange rate,
  // which another suite can clear while this loop runs.
  it('combines with every other filter, sort order and page', async () => {
    const IDs = CHARGE_NAMES.filter(name => !name.endsWith('Foreign')).map(name => chargeIds[name]);
    const filters: Partial<Filters>[] = [
      {},
      { businessIds: [SUPPLIER] },
      { excludedBusinessIds: [SUPPLIER] },
      { tags: [TAG] },
      { excludedTags: [TAG] },
      { accountIds: [ACCOUNT_B] },
      { excludedAccountIds: [ACCOUNT_B] },
      { freeText: 'office' },
      { excludedFreeText: 'office' },
      { fromAnyDate: '2026-01-01' },
      { toAnyDate: '2025-01-01' },
      { chargeType: 'EXPENSE' },
      { type: 'PAYROLL' },
      { withoutInvoice: true },
      { withoutReceipt: true },
      { withoutDocuments: true },
      { withoutTransactions: true },
      { withoutLedger: true },
      { withoutTags: true },
      { withMissingCounterparty: true },
      { accountantStatuses: ['UNAPPROVED'] },
    ];
    const sorts: Partial<Filters>[] = [
      {},
      { asc: true },
      { sortColumn: 'event_amount' },
      { sortColumn: 'abs_event_amount', asc: true },
    ];
    for (const missingInfo of [[Documents], [Description, Tags, TaxCategory]]) {
      const missing = new Set((await query({ IDs, missingInfo })).map(row => row.id));
      for (const filter of filters) {
        for (const sort of sorts) {
          const label = JSON.stringify({ missingInfo, filter, sort });
          const expected = (await query({ IDs, ...filter, ...sort }))
            .map(row => row.id)
            .filter(id => missing.has(id));
          const rows = await query({ IDs, ...filter, ...sort, missingInfo });
          expect(rows.map(row => row.id), label).toEqual(expected);
          expect(new Set(rows.map(row => row.total_count)), label).toEqual(
            new Set(expected.length ? [String(expected.length)] : []),
          );
          const page = await query({ IDs, ...filter, ...sort, missingInfo, limit: 2, offset: 1 });
          expect(page.map(row => row.id), label).toEqual(expected.slice(1, 3));
        }
      }
    }
  }, 60_000);
});
