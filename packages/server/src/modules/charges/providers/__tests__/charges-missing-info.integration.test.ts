import { randomUUID } from 'node:crypto';
import type { Injector } from 'graphql-modules';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { MissingChargeInfo } from '../../../../shared/enums.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { validateCharge } from '../../helpers/validate.helper.js';
import type { ChargesAuthorizationProvider } from '../charges-authorization.provider.js';
import { ChargesProvider } from '../charges.provider.js';

/**
 * What a charge is missing: `accounter_schema.charges_missing_info`, the one definition of the
 * rule, as the charge page (`validateCharge`) and the missing-info filter of
 * `ChargesProvider.getChargesByFilters` read it. Each charge below isolates one rule and states the
 * reasons it is missing, in the order they are reported.
 *
 * The suite owns a fresh owner business with its own admin context (on `businesses_admin`), and
 * every query is scoped to it.
 */

let pool: Pool;

const OWNER = randomUUID();
const SUPPLIER = randomUUID(); // local, nothing special
const FOREIGN = randomUUID(); // outside the owner's locality: VAT-less
const EXEMPT_DEALER = randomUUID(); // VAT-less
const SETTLES_WITH_RECEIPT = randomUUID();
const NO_INVOICES = randomUUID(); // no invoices required
const VAT_AUTHORITY = randomUUID(); // the admin context's VAT business
const CARD_ISSUER = randomUUID(); // the admin context's card issuer business (Isracard)
const TAX_CATEGORY = randomUUID(); // every tax category of the admin context but one
const GENERAL_FEES = randomUUID(); // the admin context's general fee tax category
const ACCOUNT_A = randomUUID();
const ACCOUNT_B = randomUUID();
const CARD_ACCOUNT = randomUUID(); // a credit card a bank debit can be linked to
const TAG = randomUUID();
const FUND_ALPHA = randomUUID(); // a traded security
const FUND_BETA = randomUUID(); // another one

const { Counterparty, Description, Documents, Tags, TaxCategory, Transactions, Vat } =
  MissingChargeInfo;

type DocumentSpec = {
  type: 'INVOICE' | 'CREDIT_INVOICE' | 'RECEIPT' | 'UNPROCESSED';
  date?: string;
  total?: number;
  vat?: number;
  serial?: string;
  creditorId?: string;
  allocationNumber?: string;
};

type ChargeSpec = {
  /** What `validateCharge` reports, in its order. */
  expected: MissingChargeInfo[];
  description?: string | null;
  type?: 'COMMON' | 'PAYROLL' | 'FINANCIAL' | 'FOREIGN_SECURITIES';
  taxCategoryId?: string | null;
  tagged?: boolean;
  optionalVat?: boolean;
  documentsOptional?: boolean;
  transactions?: { businessId: string | null; accountId?: string; amount?: number }[];
  documents?: DocumentSpec[];
  /** A securities execution booked by the charge directly, with no security business. */
  bookedExecution?: boolean;
  /** A misc expense paying the counterparty from a prepaid balance (the tax category). */
  miscExpense?: boolean;
  /** Stored ledger records, in local currency: [debit entity, credit entity, amount]. */
  ledger?: [string, string, number][];
  /** The first transaction is a bank debit with a stored link to a card statement. */
  cardLink?: boolean;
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
  // documents that all total zero, say fees paid in full from prepaid credits: nothing to pay
  zeroAmountDocumentsOnly: complete({
    transactions: [],
    documents: [invoice({ total: 0, vat: 0, creditorId: FOREIGN })],
  }),
  // one document with an amount is enough to expect a payment
  zeroAndPayableDocuments: complete({
    expected: [Transactions],
    transactions: [],
    documents: [
      invoice({ total: 0, vat: 0, creditorId: FOREIGN }),
      invoice({ vat: 0, creditorId: FOREIGN }),
    ],
  }),
  // an invoice paid from a prepaid balance by a misc expense, a day later at another rate, with an
  // exchange-rate record closing the counterparty: the misc expense is the payment
  settledByMiscExpense: complete({
    transactions: [],
    documents: [invoice({ vat: 0, creditorId: FOREIGN })],
    miscExpense: true,
    ledger: [
      [TAX_CATEGORY, FOREIGN, 1170],
      [FOREIGN, TAX_CATEGORY, 1180],
      [TAX_CATEGORY, FOREIGN, 10],
    ],
  }),
  // ...but one that pays only part of the invoice leaves the counterparty open
  partlySettledByMiscExpense: complete({
    expected: [Transactions],
    transactions: [],
    documents: [invoice({ vat: 0, creditorId: FOREIGN })],
    miscExpense: true,
    ledger: [
      [TAX_CATEGORY, FOREIGN, 1170],
      [FOREIGN, TAX_CATEGORY, 1000],
    ],
  }),
  // an invoice cancelled by its credit note at another rate, with the exchange-rate record that
  // closes the counterparty: nothing to pay, and no misc expense
  cancelledByCreditNote: complete({
    transactions: [],
    documents: [
      invoice({ vat: 0, creditorId: FOREIGN }),
      invoice({ type: 'CREDIT_INVOICE', date: '2024-06-01', vat: 0, creditorId: FOREIGN }),
    ],
    ledger: [
      [TAX_CATEGORY, FOREIGN, 1170],
      [FOREIGN, TAX_CATEGORY, 1100],
      [FOREIGN, TAX_CATEGORY, 70],
    ],
  }),
  // ...but without the exchange-rate record the counterparty is still open
  cancelledByCreditNoteUnbalanced: complete({
    expected: [Transactions],
    transactions: [],
    documents: [
      invoice({ vat: 0, creditorId: FOREIGN }),
      invoice({ type: 'CREDIT_INVOICE', date: '2024-06-01', vat: 0, creditorId: FOREIGN }),
    ],
    ledger: [
      [TAX_CATEGORY, FOREIGN, 1170],
      [FOREIGN, TAX_CATEGORY, 1100],
    ],
  }),
  // ...nor one whose ledger does not touch the counterparty
  ledgerMissesCounterparty: complete({
    expected: [Transactions],
    transactions: [],
    documents: [invoice({ vat: 0, creditorId: FOREIGN })],
    ledger: [[TAX_CATEGORY, SUPPLIER, 1170]],
  }),
  // documents that all total zero still leave the transactions a charge holds to be checked
  zeroAmountDocumentsWithIncompleteTransaction: complete({
    expected: [Transactions],
    transactions: [{ businessId: null }],
    documents: [invoice({ total: 0, vat: 0, creditorId: FOREIGN })],
  }),
  // a switch from one fund to another: no single counterparty, and none needed
  severalSecurities: complete({
    taxCategoryId: null,
    transactions: [
      { businessId: FUND_ALPHA, amount: 1000 },
      { businessId: FUND_BETA, amount: -1000 },
    ],
    documents: [],
  }),
  // ...but a security and a business that is not one leave the counterparty open
  securityAndBusiness: complete({
    expected: [Counterparty],
    taxCategoryId: null,
    transactions: [
      { businessId: FUND_ALPHA, amount: 1000 },
      { businessId: SUPPLIER, amount: -1000 },
    ],
    documents: [],
  }),
  // ...and so do several securities on a charge typed as anything but securities
  severalSecuritiesOnCommonCharge: complete({
    expected: [Counterparty],
    type: 'COMMON',
    documentsOptional: true,
    transactions: [
      { businessId: FUND_ALPHA, amount: 1000 },
      { businessId: FUND_BETA, amount: -1000 },
    ],
    documents: [],
  }),
  // a buy and its reversal on one fund give way to the fund that moved money
  offsettingSecurity: complete({
    taxCategoryId: null,
    transactions: [
      { businessId: FUND_ALPHA, amount: 1000 },
      { businessId: FUND_ALPHA, amount: -1000 },
      { businessId: FUND_BETA, amount: -500 },
    ],
    documents: [],
  }),
  // a bank debit linked to its card statement is a card debit, whatever its counterparty: it needs
  // no documents, and with none, no tax category either (the ledger books it against the card)
  linkedCardDebit: complete({
    taxCategoryId: null,
    documents: [],
    cardLink: true,
  }),
  // ...but it still needs its counterparty
  linkedCardDebitWithoutCounterparty: complete({
    expected: [Counterparty, Transactions],
    taxCategoryId: null,
    transactions: [{ businessId: null }],
    documents: [],
    cardLink: true,
  }),
  // ...and with an invoice, a tax category
  linkedCardDebitWithInvoice: complete({
    expected: [TaxCategory],
    taxCategoryId: null,
    cardLink: true,
  }),
  // a debit to the card issuer is a card debit without a link too, but needs a tax category
  unlinkedIssuerCardDebit: complete({
    expected: [TaxCategory],
    taxCategoryId: null,
    transactions: [{ businessId: CARD_ISSUER }],
    documents: [],
  }),
  // a stored type other than card wins over the link: no waiver
  linkedDebitOnCommonCharge: complete({
    expected: [Documents, Vat, TaxCategory],
    type: 'COMMON',
    taxCategoryId: null,
    documents: [],
    cardLink: true,
  }),
  // the same debit without the link is a common charge
  unlinkedCardDebit: complete({
    expected: [Documents, Vat, TaxCategory],
    taxCategoryId: null,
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
let cardStatementDay = 0;

function authContextProvider(): AuthContextProvider {
  return {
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
}

function createProvider(): ChargesProvider {
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider());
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

async function seed() {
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
    [CARD_ISSUER, 'Card Issuer', {}],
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
  for (const [id, isin] of [
    [FUND_ALPHA, `MI${OWNER.slice(0, 8)}A`],
    [FUND_BETA, `MI${OWNER.slice(0, 8)}B`],
  ] as const) {
    await insertEntity(id, `Missing-info fund ${isin}`, 'business');
    await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)', [
      id,
      OWNER,
    ]);
    await pool.query(
      'INSERT INTO accounter_schema.businesses_securities (id, owner_id, isin) VALUES ($1, $2, $3)',
      [id, OWNER, isin],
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
    `INSERT INTO accounter_schema.businesses_admin (
       id, owner_id, locality, vat_business_id, tax_business_id, social_security_business_id,
       general_fee_tax_category_id, default_tax_category_id, input_vat_tax_category_id,
       output_vat_tax_category_id, tax_expenses_tax_category_id, exchange_rate_tax_category_id,
       income_exchange_rate_tax_category_id, exchange_rate_revaluation_tax_category_id,
       fee_tax_category_id, fine_tax_category_id, untaxable_gifts_tax_category_id,
       balance_cancellation_tax_category_id, development_foreign_tax_category_id,
       development_local_tax_category_id, expenses_to_pay_tax_category_id,
       expenses_in_advance_tax_category_id, income_to_collect_tax_category_id,
       salary_excess_expenses_tax_category_id, isracard_business_id
     )
     VALUES ($1, $1, 'ISR', $2, $2, $2, $3, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4,
             $5)`,
    [OWNER, VAT_AUTHORITY, GENERAL_FEES, TAX_CATEGORY, CARD_ISSUER],
  );
  for (const [id, type] of [
    [ACCOUNT_A, 'BANK_ACCOUNT'],
    [ACCOUNT_B, 'BANK_ACCOUNT'],
    [CARD_ACCOUNT, 'CREDIT_CARD'],
  ] as const) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_accounts (id, account_number, type, owner_id)
       VALUES ($1, $2, $3, $4)`,
      [id, `mi-${id.slice(0, 8)}`, type, OWNER],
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

  for (const [index, tx] of (spec.transactions ?? []).entries()) {
    const transactionId = randomUUID();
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
       VALUES ($1, $2, $3, $4, $5, 'TEST', $6, 'ILS', '2024-05-01', '2024-05-02', $9, 0, $7,
               false, 1, $8)`,
      [
        transactionId,
        tx.accountId ?? ACCOUNT_A,
        chargeId,
        raw!.id,
        `mi-${originKey.slice(0, 8)}`,
        originKey,
        tx.businessId,
        OWNER,
        tx.amount ?? -1170,
      ],
    );
    if (spec.cardLink && index === 0) {
      await pool.query(
        `INSERT INTO accounter_schema.creditcard_statement_links (
           owner_id, bank_transaction_id, card_account_id, currency, debit_date, link_method
         )
         VALUES ($1, $2, $3, 'ILS', $4, 'MANUAL')`,
        // a statement is settled once: each link gets its own statement date
        [OWNER, transactionId, CARD_ACCOUNT, `2024-05-${String(++cardStatementDay).padStart(2, '0')}`],
      );
    }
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
            'ILS',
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

  if (spec.miscExpense) {
    await pool.query(
      `INSERT INTO accounter_schema.misc_expenses (
         charge_id, amount, currency, creditor_id, debtor_id, invoice_date, value_date, owner_id
       )
       VALUES ($1, 1180, 'ILS', $2, $3, '2024-05-02', '2024-05-02', $4)`,
      [chargeId, TAX_CATEGORY, FOREIGN, OWNER],
    );
  }

  for (const [debit, credit, amount] of spec.ledger ?? []) {
    await pool.query(
      `INSERT INTO accounter_schema.ledger_records (
         owner_id, charge_id, currency, invoice_date, value_date, debit_entity1,
         debit_local_amount1, credit_entity1, credit_local_amount1
       )
       VALUES ($1, $2, 'ILS', '2024-05-01', '2024-05-02', $3, $4, $5, $4)`,
      [OWNER, chargeId, debit, amount, credit],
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
  for (const table of [
    'creditcard_statement_links',
    'charge_tags',
    'charges_securities_executions',
    'poalim_securities_transactions',
    'documents',
    'transactions',
    'misc_expenses',
    'ledger_records',
    'charges',
    'tags',
    'financial_accounts',
    'businesses_admin',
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

/** Every charge with what it is missing, as `expected` states it. */
function expectedByName(): Record<string, MissingChargeInfo[]> {
  return Object.fromEntries(CHARGE_NAMES.map(name => [name, CHARGES[name].expected]));
}

/** An injector that hands out one `ChargesProvider`, as a request does. */
function injectorWith(provider: ChargesProvider): Injector {
  return {
    get: (token: unknown) => {
      if (token !== ChargesProvider) {
        throw new Error(`Unexpected provider token: ${String(token)}`);
      }
      return provider;
    },
  } as unknown as Injector;
}

describe('validateCharge — what the charge page reports', () => {
  it('reports the reasons of every rule, in order', async () => {
    const injector = injectorWith(createProvider());
    const results = await Promise.all(
      CHARGE_NAMES.map(name => validateCharge({ id: chargeIds[name] }, injector)),
    );
    const reported = Object.fromEntries(
      CHARGE_NAMES.map((name, index) => [name, results[index]!.missingInfo]),
    );
    expect(reported).toEqual(expectedByName());
    for (const [index, name] of CHARGE_NAMES.entries()) {
      expect(results[index]!.isValid).toBe(CHARGES[name].expected.length === 0);
    }
  });

  it('rejects a charge it cannot see', async () => {
    await expect(
      validateCharge({ id: randomUUID() }, injectorWith(createProvider())),
    ).rejects.toThrow('not found');
  });

  it('reuses what a list filtered by missing info worked out', async () => {
    const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider());
    const provider = new ChargesProvider(db, {} as ChargesAuthorizationProvider);
    await provider.getChargesByFilters({
      ownerIds: [OWNER],
      missingInfo: Object.values(MissingChargeInfo),
    } as Filters);
    const queries = vi.spyOn(db, 'query');
    const result = await validateCharge({ id: chargeIds.bare }, injectorWith(provider));
    expect(result.missingInfo).toEqual(CHARGES.bare.expected);
    expect(queries).not.toHaveBeenCalled();
  });

  it('asks the database once for every charge of a request', async () => {
    const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider());
    const injector = injectorWith(new ChargesProvider(db, {} as ChargesAuthorizationProvider));
    const queries = vi.spyOn(db, 'query');
    await Promise.all(CHARGE_NAMES.map(name => validateCharge({ id: chargeIds[name] }, injector)));
    await validateCharge({ id: chargeIds.complete }, injector);
    expect(queries).toHaveBeenCalledTimes(1);
  });
});

describe('ChargesProvider.getChargesByFilters — missing info', () => {
  it('reports what the charge page reports, for every charge missing something', async () => {
    const rows = await query({ missingInfo: Object.values(MissingChargeInfo) });
    const reported = Object.fromEntries(
      rows.map(row => [chargeNamesById.get(row.id)!, row.missing_info]),
    );
    const expected = Object.fromEntries(
      Object.entries(expectedByName()).filter(([, reasons]) => reasons.length > 0),
    );
    expect(reported).toEqual(expected);
  });

  it('keeps the charges missing any of the reasons asked for', async () => {
    expect(await matching([Vat])).toEqual(['bare', 'linkedDebitOnCommonCharge', 'unlinkedCardDebit', 'zeroVat']);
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
});
