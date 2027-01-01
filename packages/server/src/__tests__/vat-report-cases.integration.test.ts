import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { CountryCode, Currency, DocumentType } from '../shared/enums.js';
import {
  createBusiness,
  createCharge,
  createDocument,
  createFinancialAccount,
  createTaxCategory,
  createTransaction,
} from './factories/index.js';
import type {
  ChargeInsertParams,
  DocumentInsertParams,
  TransactionInsertParams,
} from './factories/index.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { clientQuery, fewestStatements } from './helpers/statement-count.js';
import { insertFixture } from './helpers/fixture-loader.js';
import type { Fixture, FixtureDepreciationRecords } from './helpers/fixture-types.js';
import { withReadOnlyAccess } from './helpers/read-only-access.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The monthly VAT report (`vatReport`) and its PCN874 file (`pcnFile`), one synthetic case per kind
 * of record the books hold: local and foreign-currency invoices, VAT date overrides, exchange rate
 * overrides, partial VAT, credit invoices on both sides, property purchases, a petty-cash supplier,
 * zero-rated sales, charges the report leaves out, and the three charge lists of the screen.
 *
 * Every name, id, VAT number and amount here is invented. The report owner is a company of its own,
 * with a copy of the seeded admin's settings, so the suite never touches the shared admin business,
 * and its two months (March 2019 at 17%, March 2025 at 18%) hold only the cases below.
 *
 * The operations run through the real application (`createGraphQLApp`) with a dev-bypass identity.
 */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy(
      {},
      {
        has: () => true,
        get: (_, key) =>
          key === 'then'
            ? undefined
            : () => {
                throw new Error(`${String(key)} is stubbed in the VAT report cases test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);
vi.mock('@accounter/shaam6111-generator', unbuiltPackageStub);

const id = (kind: string, name: string) => makeUUID(kind, `vat-report-cases-${name}`);

/** The seeded admin business, whose settings the owner gets a copy of */
const ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_ID = id('business', 'owner');
const OWNER_USER_ID = id('user', 'owner-user');
/** A 9-digit VAT number: `pcnFile` refuses an owner without one */
const OWNER_VAT_NUMBER = '516000008';

const LOCAL_SUPPLIER_ID = id('business', 'local-supplier');
const PETTY_CASH_SUPPLIER_ID = id('business', 'petty-cash-supplier');
const LOCAL_CUSTOMER_ID = id('business', 'local-customer');
const PRIVATE_CUSTOMER_ID = id('business', 'private-customer');
const FOREIGN_CUSTOMER_ID = id('business', 'foreign-customer');
/** The owner's VAT authority: listed in the admin context, so excluded from the VAT report */
const VAT_AUTHORITY_ID = id('business', 'vat-authority');
/** The owner's payment of March 2019's VAT, made in April */
const VAT_PAYMENT_CHARGE_ID = id('charge', 'vat-payment-2019-03');

const EXPENSES_TAX_CATEGORY_ID = id('tax-category', 'expenses');
const INCOME_TAX_CATEGORY_ID = id('tax-category', 'income');
const ACCOUNT_NUMBER = 'VAT-REPORT-CASES-001';
const TAG_ID = id('tag', 'tag');
const BUSINESS_TRIP_ID = id('business-trip', 'trip');
const DEPRECIATION_CATEGORY_ID = id('depreciation-category', 'equipment');

const MARCH_2019 = '2019-03-01';
const MARCH_2025 = '2025-03-01';

/** VAT rates the report needs for the documents' dates (17% before 2025, 18% from 2025) */
const VAT_RATES = [
  { date: '2015-01-01', percentage: 0.17 },
  { date: '2025-01-01', percentage: 0.18 },
];
/**
 * ILS per USD on the date of every foreign-currency document without an override: the report
 * converts at the latest rate on or before the document date, so the row sits on that very day.
 */
const RATE_DATE = '2025-03-10';
const USD_RATE = 3.7;

// ── Cases ────────────────────────────────────────────────────────────────────

type CaseSpec = {
  key: string;
  /** The report month the case belongs to */
  month: string;
  /** The owner's side: the debtor of an expense, the creditor of an income document */
  side: 'expense' | 'income';
  counterpartyId: string;
  /** The case's document; none for a charge without documents */
  doc?: {
    type: DocumentType;
    date: string;
    currency: Currency;
    total: number;
    vat: number;
  } & Partial<DocumentInsertParams>;
  charge?: Partial<ChargeInsertParams>;
  /** Tagged unless false */
  tagged?: boolean;
  depreciation?: boolean;
  businessTrip?: boolean;
  /** Transaction date of a charge without documents */
  transactionDate?: string;
};

const CASES: CaseSpec[] = [
  // March 2019, 17% — expenses
  {
    key: 'E01 ILS invoice-receipt 17%, local supplier',
    month: MARCH_2019,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    doc: {
      type: DocumentType.InvoiceReceipt,
      date: '2019-03-05',
      currency: Currency.Ils,
      total: 1170,
      vat: 170,
    },
  },
  {
    key: 'E05a dated in February, VAT date in March',
    month: MARCH_2019,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: '2019-02-25',
      currency: Currency.Ils,
      total: 585,
      vat: 85,
      vat_report_date_override: '2019-03-02',
    },
  },
  {
    key: 'E05b dated in March, VAT date in April',
    month: MARCH_2019,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: '2019-03-20',
      currency: Currency.Ils,
      total: 234,
      vat: 34,
      vat_report_date_override: '2019-04-03',
    },
  },
  {
    key: 'E06 partial VAT (100 on 1,000 net)',
    month: MARCH_2019,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: '2019-03-07',
      currency: Currency.Ils,
      total: 1100,
      vat: 100,
    },
  },
  {
    key: 'E07 credit invoice from a supplier',
    month: MARCH_2019,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    doc: {
      type: DocumentType.CreditInvoice,
      date: '2019-03-08',
      currency: Currency.Ils,
      total: 351,
      vat: 51,
    },
  },
  {
    key: 'E08a property (depreciation record), full VAT',
    month: MARCH_2019,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    depreciation: true,
    doc: {
      type: DocumentType.Invoice,
      date: '2019-03-11',
      currency: Currency.Ils,
      total: 5850,
      vat: 850,
    },
  },
  {
    key: 'E08b property marked is_property, two thirds of the VAT',
    month: MARCH_2019,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    depreciation: true,
    charge: { is_property: true },
    doc: {
      type: DocumentType.Invoice,
      date: '2019-03-12',
      currency: Currency.Ils,
      total: 3510,
      vat: 510,
    },
  },
  {
    key: 'E09 petty-cash supplier (K override)',
    month: MARCH_2019,
    side: 'expense',
    counterpartyId: PETTY_CASH_SUPPLIER_ID,
    doc: {
      type: DocumentType.InvoiceReceipt,
      date: '2019-03-13',
      currency: Currency.Ils,
      total: 117,
      vat: 17,
    },
  },
  // March 2019, 17% — income
  {
    key: 'I11 ILS invoice-receipt 0%, private customer',
    month: MARCH_2019,
    side: 'income',
    counterpartyId: PRIVATE_CUSTOMER_ID,
    // a local sale without VAT is valid only as optional VAT
    charge: { optional_vat: true },
    doc: {
      type: DocumentType.InvoiceReceipt,
      date: '2019-03-14',
      currency: Currency.Ils,
      total: 2000,
      vat: 0,
    },
  },
  {
    key: 'I12a ILS invoice 17%, local company',
    month: MARCH_2019,
    side: 'income',
    counterpartyId: LOCAL_CUSTOMER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: '2019-03-15',
      currency: Currency.Ils,
      total: 4680,
      vat: 680,
    },
  },
  {
    key: 'I14 ILS invoice 17%, private customer',
    month: MARCH_2019,
    side: 'income',
    counterpartyId: PRIVATE_CUSTOMER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: '2019-03-18',
      currency: Currency.Ils,
      total: 702,
      vat: 102,
    },
  },
  // March 2019 — left out of income and expenses
  {
    key: 'X17 refund charge (income side)',
    month: MARCH_2019,
    side: 'income',
    counterpartyId: LOCAL_CUSTOMER_ID,
    charge: { user_description: 'Refund of a customer overpayment' },
    doc: {
      type: DocumentType.Invoice,
      date: '2019-03-19',
      currency: Currency.Ils,
      total: 1170,
      vat: 170,
    },
  },
  {
    key: 'X18 invoice of the VAT authority (excluded business)',
    month: MARCH_2019,
    side: 'expense',
    counterpartyId: VAT_AUTHORITY_ID,
    doc: {
      type: DocumentType.Invoice,
      date: '2019-03-21',
      currency: Currency.Ils,
      total: 1170,
      vat: 170,
    },
  },
  // March 2025, 18% — expenses
  {
    key: 'E02 ILS invoice 18% with allocation number',
    month: MARCH_2025,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: '2025-03-03',
      currency: Currency.Ils,
      total: 2360,
      vat: 360,
      allocation_number: '200000001',
    },
  },
  {
    key: 'E03 USD invoice 18%, rate of the document date',
    month: MARCH_2025,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: RATE_DATE,
      currency: Currency.Usd,
      total: 590,
      vat: 90,
    },
  },
  {
    key: 'E04 USD invoice 18%, exchange rate override 3.5',
    month: MARCH_2025,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: '2025-03-12',
      currency: Currency.Usd,
      total: 236,
      vat: 36,
      exchange_rate_override: 3.5,
    },
  },
  // March 2025 — income
  {
    key: 'I10 USD invoice 0%, foreign customer',
    month: MARCH_2025,
    side: 'income',
    counterpartyId: FOREIGN_CUSTOMER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: RATE_DATE,
      currency: Currency.Usd,
      total: 1000,
      vat: 0,
    },
  },
  {
    key: 'I12b ILS invoice 18%, local company',
    month: MARCH_2025,
    side: 'income',
    counterpartyId: LOCAL_CUSTOMER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: '2025-03-17',
      currency: Currency.Ils,
      total: 5900,
      vat: 900,
    },
  },
  {
    key: 'I13 USD invoice 18%, local company',
    month: MARCH_2025,
    side: 'income',
    counterpartyId: LOCAL_CUSTOMER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: RATE_DATE,
      currency: Currency.Usd,
      total: 1180,
      vat: 180,
    },
  },
  {
    key: 'I15 USD credit invoice 0%, foreign customer',
    month: MARCH_2025,
    side: 'income',
    counterpartyId: FOREIGN_CUSTOMER_ID,
    doc: {
      type: DocumentType.CreditInvoice,
      date: RATE_DATE,
      currency: Currency.Usd,
      total: 300,
      vat: 0,
    },
  },
  {
    key: 'I16 USD invoice 0%, exchange rate override 3.8',
    month: MARCH_2025,
    side: 'income',
    counterpartyId: FOREIGN_CUSTOMER_ID,
    doc: {
      type: DocumentType.Invoice,
      date: '2025-03-20',
      currency: Currency.Usd,
      total: 500,
      vat: 0,
      exchange_rate_override: 3.8,
    },
  },
  // March 2025 — the charge lists
  {
    key: 'B19 valid charge without documents',
    month: MARCH_2025,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    charge: { documents_optional_flag: true },
    transactionDate: '2025-03-05',
  },
  {
    key: 'B20 no description and no tags, with an invoice',
    month: MARCH_2025,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    charge: { user_description: null },
    tagged: false,
    doc: {
      type: DocumentType.Invoice,
      date: '2025-03-24',
      currency: Currency.Ils,
      total: 1180,
      vat: 180,
    },
  },
  {
    key: 'B21 business trip charge',
    month: MARCH_2025,
    side: 'expense',
    counterpartyId: LOCAL_SUPPLIER_ID,
    businessTrip: true,
    transactionDate: '2025-03-25',
  },
];

const chargeIdOf = (c: CaseSpec) => id('charge', c.key);
const documentIdOf = (c: CaseSpec) => id('document', c.key);
const transactionIdOf = (c: CaseSpec) => id('transaction', c.key);
/** The `transactions_raw_list` row the fixture loader creates for a transaction */
const rawTransactionIdOf = (c: CaseSpec) =>
  makeUUID('raw-transaction', `etherscan-${transactionIdOf(c)}`);

/** Which side of the document the owner is on: on a credit invoice the sides are swapped */
function documentSides(c: CaseSpec): { creditor_id: string; debtor_id: string } {
  const ownerIsCreditor = (c.side === 'income') !== (c.doc?.type === DocumentType.CreditInvoice);
  return ownerIsCreditor
    ? { creditor_id: OWNER_ID, debtor_id: c.counterpartyId }
    : { creditor_id: c.counterpartyId, debtor_id: OWNER_ID };
}

function buildFixture(): Fixture {
  const charges: ChargeInsertParams[] = [];
  const documents: DocumentInsertParams[] = [];
  const transactions: TransactionInsertParams[] = [];
  const depreciationRecords: FixtureDepreciationRecords['records'] = [];

  for (const [index, c] of CASES.entries()) {
    const chargeId = chargeIdOf(c);
    charges.push(
      createCharge(
        {
          owner_id: OWNER_ID,
          tax_category_id:
            c.side === 'income' ? INCOME_TAX_CATEGORY_ID : EXPENSES_TAX_CATEGORY_ID,
          user_description: `VAT report case ${c.key}`,
        },
        { id: chargeId, ...c.charge },
      ),
    );

    const currency = c.doc?.currency ?? Currency.Ils;
    const date = c.doc?.date ?? c.transactionDate!;
    const total = c.doc?.total ?? 100;
    // money goes out on an expense, in on income, and back on a credit invoice
    const outgoing = (c.side === 'expense') !== (c.doc?.type === DocumentType.CreditInvoice);
    transactions.push(
      createTransaction(
        {
          charge_id: chargeId,
          business_id: c.counterpartyId,
          amount: (outgoing ? -total : total).toFixed(2),
          currency,
          event_date: date,
          owner_id: OWNER_ID,
        },
        {
          id: transactionIdOf(c),
          account_id: ACCOUNT_NUMBER,
          debit_date: date,
          owner_id: OWNER_ID,
        },
      ),
    );

    if (c.doc) {
      const { type, date: docDate, currency: docCurrency, total: docTotal, vat, ...rest } = c.doc;
      documents.push(
        createDocument(
          {
            charge_id: chargeId,
            ...documentSides(c),
            type,
            total_amount: docTotal,
            currency_code: docCurrency,
            date: docDate,
            owner_id: OWNER_ID,
          },
          {
            id: documentIdOf(c),
            serial_number: `VRC-${String(index + 1).padStart(3, '0')}`,
            vat_amount: vat,
            owner_id: OWNER_ID,
            ...rest,
          },
        ),
      );
    }

    if (c.depreciation && c.doc) {
      depreciationRecords.push({
        id: id('depreciation', c.key),
        chargeId,
        ownerId: OWNER_ID,
        categoryId: DEPRECIATION_CATEGORY_ID,
        amount: String(c.doc.total - c.doc.vat),
        currency: Currency.Ils,
        activationDate: c.doc.date,
      });
    }
  }

  // The owner's payment of March 2019's VAT, in April: a transaction to the VAT authority and a
  // description that names the month, as the monthly VAT ledger reads it.
  charges.push(
    createCharge(
      {
        owner_id: OWNER_ID,
        tax_category_id: EXPENSES_TAX_CATEGORY_ID,
        user_description: 'VAT for 03/2019',
      },
      { id: VAT_PAYMENT_CHARGE_ID },
    ),
  );
  transactions.push(
    createTransaction(
      {
        charge_id: VAT_PAYMENT_CHARGE_ID,
        business_id: VAT_AUTHORITY_ID,
        amount: '-1000.00',
        currency: Currency.Ils,
        event_date: '2019-04-15',
        owner_id: OWNER_ID,
      },
      {
        id: id('transaction', 'vat-payment-2019-03'),
        account_id: ACCOUNT_NUMBER,
        debit_date: '2019-04-15',
        owner_id: OWNER_ID,
      },
    ),
  );

  return {
    businesses: {
      businesses: [
        // The owner, created before with its VAT number: listed so the fixture validates
        createBusiness({ id: OWNER_ID, name: 'VAT Report Cases Ltd', ownerId: OWNER_ID }),
        createBusiness({
          id: LOCAL_SUPPLIER_ID,
          name: 'VAT Cases Local Supplier',
          country: CountryCode.Israel,
          governmentId: '510000011',
          ownerId: OWNER_ID,
        }),
        createBusiness({
          id: PETTY_CASH_SUPPLIER_ID,
          name: 'VAT Cases Kiosk',
          country: CountryCode.Israel,
          pcn874RecordTypeOverride: 'K',
          ownerId: OWNER_ID,
        }),
        createBusiness({
          id: LOCAL_CUSTOMER_ID,
          name: 'VAT Cases Local Customer',
          country: CountryCode.Israel,
          governmentId: '510000029',
          ownerId: OWNER_ID,
        }),
        createBusiness({
          id: PRIVATE_CUSTOMER_ID,
          name: 'VAT Cases Private Customer',
          country: CountryCode.Israel,
          ownerId: OWNER_ID,
        }),
        createBusiness({
          id: FOREIGN_CUSTOMER_ID,
          name: 'VAT Cases Foreign Customer',
          country: 'USA',
          ownerId: OWNER_ID,
        }),
        createBusiness({
          id: VAT_AUTHORITY_ID,
          name: 'VAT Cases VAT Authority',
          country: CountryCode.Israel,
          ownerId: OWNER_ID,
        }),
      ],
    },
    taxCategories: {
      taxCategories: [
        createTaxCategory({
          id: EXPENSES_TAX_CATEGORY_ID,
          name: 'VAT Cases Expenses',
          ownerId: OWNER_ID,
        }),
        createTaxCategory({ id: INCOME_TAX_CATEGORY_ID, name: 'VAT Cases Income', ownerId: OWNER_ID }),
      ],
    },
    accounts: {
      accounts: [
        createFinancialAccount({
          accountNumber: ACCOUNT_NUMBER,
          type: 'BANK_ACCOUNT',
          ownerId: OWNER_ID,
        }),
      ],
    },
    charges: { charges },
    transactions: { transactions },
    documents: { documents },
    depreciationCategories: {
      categories: [
        { id: DEPRECIATION_CATEGORY_ID, name: 'VAT report cases equipment', percentage: 15 },
      ],
    },
    depreciationRecords: { records: depreciationRecords },
  };
}

// ── Operations ───────────────────────────────────────────────────────────────

const AMOUNT = '{ raw currency }';
const VAT_REPORT_QUERY = /* GraphQL */ `
  query VatReportCases($filters: VatReportFilter!) {
    vatReport(filters: $filters) {
      income {
        ...VatReportCasesRecord
      }
      expenses {
        ...VatReportCasesRecord
      }
      missingInfo {
        id
      }
      differentMonthDoc {
        id
      }
      businessTrips {
        id
      }
      summary {
        taxableSalesAmount ${AMOUNT}
        taxableSalesVat ${AMOUNT}
        salesRecordCount
        zeroValOrExemptSalesAmount ${AMOUNT}
        otherInputsVat ${AMOUNT}
        equipmentInputsVat ${AMOUNT}
        inputsCount
        totalVat ${AMOUNT}
      }
    }
  }

  fragment VatReportCasesRecord on VatReportRecord {
    id
    documentId
    recordType
    isProperty
    amount ${AMOUNT}
    localAmount { raw }
    localVat { raw }
    foreignVat { raw }
    foreignVatAfterDeduction { raw }
    localVatAfterDeduction { raw }
    roundedLocalVatAfterDeduction { raw }
    taxReducedLocalAmount { raw }
    taxReducedForeignAmount { raw }
    allocationNumber
    documentDate
  }
`;

const PCN_FILE_QUERY = /* GraphQL */ `
  query VatReportCasesPcnFile($monthDate: TimelessDate!, $financialEntityId: UUID!) {
    pcnFile(monthDate: $monthDate, financialEntityId: $financialEntityId) {
      reportContent
      fileName
    }
  }
`;

const PCN_BY_DATE_QUERY = /* GraphQL */ `
  query VatReportCasesPcnByDate(
    $businessId: UUID
    $fromMonthDate: TimelessDate!
    $toMonthDate: TimelessDate!
  ) {
    pcnByDate(
      businessId: $businessId
      fromMonthDate: $fromMonthDate
      toMonthDate: $toMonthDate
    ) {
      content
    }
  }
`;

type Raw = { raw: number } | null;
type VatRecord = {
  id: string;
  documentId: string;
  recordType: string;
  isProperty: boolean;
  amount: { raw: number; currency: string };
  localAmount: Raw;
  localVat: Raw;
  foreignVat: Raw;
  foreignVatAfterDeduction: Raw;
  localVatAfterDeduction: Raw;
  roundedLocalVatAfterDeduction: Raw;
  taxReducedLocalAmount: Raw;
  taxReducedForeignAmount: Raw;
  allocationNumber: string | null;
  documentDate: string;
};
type Summary = {
  taxableSalesAmount: { raw: number; currency: string };
  taxableSalesVat: { raw: number; currency: string };
  salesRecordCount: number;
  zeroValOrExemptSalesAmount: { raw: number; currency: string };
  otherInputsVat: { raw: number; currency: string };
  equipmentInputsVat: { raw: number; currency: string };
  inputsCount: number;
  totalVat: { raw: number; currency: string };
};
type VatReport = {
  income: VatRecord[];
  expenses: VatRecord[];
  missingInfo: Array<{ id: string }>;
  differentMonthDoc: Array<{ id: string }>;
  businessTrips: Array<{ id: string }>;
  summary: Summary;
};

// ── Harness ──────────────────────────────────────────────────────────────────

type GraphQLResponse<T> = { data?: T; errors?: Array<{ message: string }> };

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
const createdVatRateDates: string[] = [];
/** The USD rate stored on `RATE_DATE` before the suite set its own (undefined: no row) */
let previousUsdRate: { rate: string; source: string } | undefined;
let usdRateTouched = false;

async function execute<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await response.json()) as GraphQLResponse<T>;
  expect(json.errors).toBeUndefined();
  return json.data!;
}

const vatReport = (monthDate: string) =>
  execute<{ vatReport: VatReport }>(VAT_REPORT_QUERY, {
    filters: { monthDate, financialEntityId: OWNER_ID },
  }).then(data => data.vatReport);

const pcnFile = (monthDate: string) =>
  execute<{ pcnFile: { reportContent: string; fileName: string } }>(PCN_FILE_QUERY, {
    monthDate,
    financialEntityId: OWNER_ID,
  }).then(data => data.pcnFile);

async function withOwnerClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [OWNER_ID]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** The stored PCN874 files of a month: one at most */
async function savedReports(monthDate: string): Promise<string[]> {
  const { rows } = await withOwnerClient(client =>
    client.query<{ content: string }>(
      `SELECT content FROM ${qualifyTable('pcn874')} WHERE business_id = $1 AND month_date = $2`,
      [OWNER_ID, monthDate],
    ),
  );
  return rows.map(row => row.content);
}

/** Removes the owner and everything it owns (the cases' rows included) */
async function removeOwner() {
  await withOwnerClient(async client => {
    const byOwner = async (table: string, column = 'owner_id') =>
      client.query(`DELETE FROM ${qualifyTable(table)} WHERE ${column} = $1`, [OWNER_ID]);
    await byOwner('pcn874', 'business_id');
    await byOwner('business_trip_charges');
    await byOwner('business_trips');
    await byOwner('charge_tags');
    await byOwner('tags');
    await byOwner('depreciation');
    await byOwner('ledger_records');
    await byOwner('documents');
    await byOwner('transactions');
    await client.query(
      `DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE etherscan_id = ANY($1)`,
      [CASES.map(rawTransactionIdOf)],
    );
    await byOwner('charges');
    await byOwner('financial_accounts_tax_categories');
    await byOwner('financial_accounts');
    await client.query(`DELETE FROM ${qualifyTable('depreciation_categories')} WHERE id = $1`, [
      DEPRECIATION_CATEGORY_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      OWNER_USER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [
      OWNER_ID,
    ]);
    await byOwner('tax_categories');
    await client.query(
      `DELETE FROM ${qualifyTable('businesses')} WHERE owner_id = $1 AND id <> $1`,
      [OWNER_ID],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('financial_entities')} WHERE owner_id = $1 AND id <> $1`,
      [OWNER_ID],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      OWNER_ID,
    ]);
  });
}

/** Removes the global rows the suite added (VAT rates) and restores the USD rate it set */
async function restoreGlobalRows() {
  await withOwnerClient(async client => {
    if (createdVatRateDates.length > 0) {
      await client.query(`DELETE FROM ${qualifyTable('vat_value')} WHERE date = ANY($1)`, [
        createdVatRateDates,
      ]);
    }
    if (usdRateTouched) {
      if (previousUsdRate) {
        await client.query(
          `UPDATE ${qualifyTable('fiat_exchange_rates')} SET rate = $2, source = $3
           WHERE exchange_date = $1 AND currency = 'USD'`,
          [RATE_DATE, previousUsdRate.rate, previousUsdRate.source],
        );
      } else {
        await client.query(
          `DELETE FROM ${qualifyTable('fiat_exchange_rates')}
           WHERE exchange_date = $1 AND currency = 'USD'`,
          [RATE_DATE],
        );
      }
    }
  });
}

async function seed() {
  await withOwnerClient(async client => {
    // the owner: a company of its own, with a VAT number
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'VAT Report Cases Ltd', 'business', NULL)`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id, vat_number)
       VALUES ($1, 'ISR', $1, $2)`,
      [OWNER_ID, OWNER_VAT_NUMBER],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER_ID],
    );

    await insertFixture(client, buildFixture(), OWNER_ID);
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [OWNER_ID]);

    // The seeded admin's settings, with the owner's own VAT authority (one of the businesses the
    // VAT report leaves out)
    await copyAdminContext(client, ADMIN_ID, OWNER_ID, { vat_business_id: VAT_AUTHORITY_ID });
    // its user, who owns it (the membership needs the `businesses_admin` row the copy created)
    await ensureUserAccount(client, OWNER_USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [OWNER_USER_ID, OWNER_ID],
    );

    // every charge is tagged unless the case says otherwise
    await client.query(
      `INSERT INTO ${qualifyTable('tags')} (id, name, owner_id) VALUES ($1, 'VAT cases', $2)`,
      [TAG_ID, OWNER_ID],
    );
    for (const c of CASES.filter(c => c.tagged !== false)) {
      await client.query(
        `INSERT INTO ${qualifyTable('charge_tags')} (charge_id, tag_id, owner_id)
         VALUES ($1, $2, $3)`,
        [chargeIdOf(c), TAG_ID, OWNER_ID],
      );
    }

    await client.query(
      `INSERT INTO ${qualifyTable('business_trips')} (id, name, owner_id)
       VALUES ($1, 'VAT report cases trip', $2)`,
      [BUSINESS_TRIP_ID, OWNER_ID],
    );
    for (const c of CASES.filter(c => c.businessTrip)) {
      await client.query(
        `INSERT INTO ${qualifyTable('business_trip_charges')} (business_trip_id, charge_id, owner_id)
         VALUES ($1, $2, $3)`,
        [BUSINESS_TRIP_ID, chargeIdOf(c), OWNER_ID],
      );
    }

    for (const { date, percentage } of VAT_RATES) {
      const inserted = await client.query(
        `INSERT INTO ${qualifyTable('vat_value')} (date, percentage) VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [date, percentage],
      );
      if (inserted.rowCount === 1) {
        createdVatRateDates.push(date);
      }
    }

    const existingRate = await client.query<{ rate: string; source: string }>(
      `SELECT rate, source FROM ${qualifyTable('fiat_exchange_rates')}
       WHERE exchange_date = $1 AND currency = 'USD'`,
      [RATE_DATE],
    );
    previousUsdRate = existingRate.rows[0];
    await client.query(
      `INSERT INTO ${qualifyTable('fiat_exchange_rates')} (exchange_date, currency, rate, source)
       VALUES ($1, 'USD', $2, 'UPLOAD')
       ON CONFLICT (exchange_date, currency) DO UPDATE SET rate = EXCLUDED.rate`,
      [RATE_DATE, USD_RATE],
    );
    usdRateTouched = true;
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();

  await removeOwner();
  await seed();

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: OWNER_USER_ID } }),
  });
});

afterAll(async () => {
  // The shared pool itself is closed by the vitest global teardown.
  if (!db) {
    return;
  }
  await removeOwner();
  await restoreGlobalRows();
});

// ── Helpers ──────────────────────────────────────────────────────────────────

const caseByDocumentId = new Map(CASES.filter(c => c.doc).map(c => [documentIdOf(c), c.key]));
const caseByChargeId = new Map(CASES.map(c => [chargeIdOf(c), c.key]));

/** Where each case of the month landed: `income:<type>`, `expenses:<type>` and the charge lists */
function placements(report: VatReport, month: string): Record<string, string[]> {
  const result: Record<string, string[]> = Object.fromEntries(
    CASES.filter(c => c.month === month).map(c => [c.key, [] as string[]]),
  );
  const place = (key: string | undefined, where: string) => {
    expect(key, `a ${where} entry that is none of the cases`).toBeDefined();
    (result[key!] ??= []).push(where);
  };
  for (const [list, records] of [
    ['income', report.income],
    ['expenses', report.expenses],
  ] as const) {
    for (const record of records) {
      place(caseByDocumentId.get(record.documentId), `${list}:${record.recordType}`);
    }
  }
  for (const list of ['missingInfo', 'differentMonthDoc', 'businessTrips'] as const) {
    for (const charge of report[list]) {
      place(caseByChargeId.get(charge.id), list);
    }
  }
  return result;
}

const n = (amount: Raw) => (amount == null ? '-' : String(amount.raw));

/** One line per record, keyed by case name: every figure the report shows */
function recordsTable(report: VatReport): string {
  return [
    ...report.income.map(record => ({ list: 'income', record })),
    ...report.expenses.map(record => ({ list: 'expense', record })),
  ]
    .map(({ list, record }) => {
      const key = caseByDocumentId.get(record.documentId) ?? record.documentId;
      return [
        key,
        `${list} ${record.recordType}${record.isProperty ? ' property' : ''}`,
        `amount ${record.amount.raw} ${record.amount.currency}`,
        `local ${n(record.localAmount)}`,
        `localVat ${n(record.localVat)}`,
        `foreignVat ${n(record.foreignVat)}`,
        `vatAfterDeduction ${n(record.foreignVatAfterDeduction)} / local ${n(record.localVatAfterDeduction)} / rounded ${n(record.roundedLocalVatAfterDeduction)}`,
        `net local ${n(record.taxReducedLocalAmount)} / foreign ${n(record.taxReducedForeignAmount)}`,
        `allocation ${record.allocationNumber ?? '-'}`,
        record.documentDate,
      ].join(' | ');
    })
    .sort()
    .join('\n');
}

function summaryTotals(summary: Summary) {
  for (const amount of [
    summary.taxableSalesAmount,
    summary.taxableSalesVat,
    summary.zeroValOrExemptSalesAmount,
    summary.otherInputsVat,
    summary.equipmentInputsVat,
    summary.totalVat,
  ]) {
    expect(amount.currency).toBe(Currency.Ils);
  }
  return {
    taxableSalesAmount: summary.taxableSalesAmount.raw,
    taxableSalesVat: summary.taxableSalesVat.raw,
    salesRecordCount: summary.salesRecordCount,
    zeroValOrExemptSalesAmount: summary.zeroValOrExemptSalesAmount.raw,
    otherInputsVat: summary.otherInputsVat.raw,
    equipmentInputsVat: summary.equipmentInputsVat.raw,
    inputsCount: summary.inputsCount,
    totalVat: summary.totalVat.raw,
  };
}

/**
 * Reads the totals back out of the header line of a PCN874 file, by the fixed-width layout of the
 * tax authority (as in vat-report-summary.resolver.test.ts).
 */
function parsePcn874HeaderTotals(content: string) {
  const header = content.split('\n')[0];
  expect(header).toHaveLength(131);
  expect(header[0]).toBe('O');

  // O + licensed dealer id (9) + report month (6) + report type (1) + generation date (8)
  let cursor = 25;
  const field = (length: number) => {
    const value = header.slice(cursor, cursor + length);
    cursor += length;
    // `+ 0` folds a "-000…" field into 0 rather than -0
    return Number(value) + 0;
  };

  const taxableSalesAmount = field(12);
  const taxableSalesVat = field(10);
  // sales at a different VAT rate: always zero, not part of the summary
  field(12);
  field(10);
  const salesRecordCount = field(9);
  const zeroValOrExemptSalesAmount = field(12);
  const otherInputsVat = field(10);
  const equipmentInputsVat = field(10);
  const inputsCount = field(9);
  const totalVat = field(12);
  expect(cursor).toBe(131);

  return {
    taxableSalesAmount,
    taxableSalesVat,
    salesRecordCount,
    zeroValOrExemptSalesAmount,
    otherInputsVat,
    equipmentInputsVat,
    inputsCount,
    totalVat,
  };
}

/** The file with its generation date (the day it is generated) masked */
const withoutGenerationDate = (content: string) =>
  content.replace(/^(O\d{9}\d{6}1)\d{8}/, '$1YYYYMMDD');

// ── Tests ────────────────────────────────────────────────────────────────────

describe('VAT report cases, March 2019 (17%)', () => {
  it('puts each case in the list it belongs to, with its record type', async () => {
    const report = await vatReport(MARCH_2019);
    for (const record of report.expenses) {
      expect(record.id).toBe(`${record.documentId}:expense`);
    }
    for (const record of report.income) {
      expect(record.id).toBe(`${record.documentId}:income`);
    }

    expect(placements(report, MARCH_2019)).toEqual({
      'E01 ILS invoice-receipt 17%, local supplier': ['expenses:T'],
      // the VAT date decides the month, not the document date
      'E05a dated in February, VAT date in March': ['expenses:T'],
      // dated in March but VAT-dated in April: no record; its valid charge is listed instead
      'E05b dated in March, VAT date in April': ['differentMonthDoc'],
      'E06 partial VAT (100 on 1,000 net)': ['expenses:T'],
      'E07 credit invoice from a supplier': ['expenses:T'],
      'E08a property (depreciation record), full VAT': ['expenses:T'],
      'E08b property marked is_property, two thirds of the VAT': ['expenses:T'],
      'E09 petty-cash supplier (K override)': ['expenses:K'],
      'I11 ILS invoice-receipt 0%, private customer': ['income:L2'],
      'I12a ILS invoice 17%, local company': ['income:S1'],
      'I14 ILS invoice 17%, private customer': ['income:L1'],
      // no income record for a refund; the valid charge it leaves is listed with the others
      'X17 refund charge (income side)': ['differentMonthDoc'],
      // no record and no error for a charge involving an excluded business
      'X18 invoice of the VAT authority (excluded business)': ['differentMonthDoc'],
    });
  });

  it('moves a document by its VAT date override, out of and into a month', async () => {
    const e05a = documentIdOf(CASES.find(c => c.key.startsWith('E05a'))!);
    const e05b = documentIdOf(CASES.find(c => c.key.startsWith('E05b'))!);
    const ids = (report: VatReport) => report.expenses.map(record => record.documentId);

    expect(ids(await vatReport('2019-02-01'))).not.toContain(e05a);
    expect(ids(await vatReport('2019-04-01'))).toContain(e05b);
  });

  it('computes the figures of each record', async () => {
    const report = await vatReport(MARCH_2019);
    expect(recordsTable(report)).toMatchInlineSnapshot(`
      "E01 ILS invoice-receipt 17%, local supplier | expense T | amount 1170 ILS | local 1170 | localVat 170 | foreignVat - | vatAfterDeduction 170 / local 170 / rounded 170 | net local 1000 / foreign 1000 | allocation - | 2019-03-05
      E05a dated in February, VAT date in March | expense T | amount 585 ILS | local 585 | localVat 85 | foreignVat - | vatAfterDeduction 85 / local 85 / rounded 85 | net local 500 / foreign 500 | allocation - | 2019-02-25
      E06 partial VAT (100 on 1,000 net) | expense T | amount 1100 ILS | local 1100 | localVat 100 | foreignVat - | vatAfterDeduction 100 / local 100 / rounded 100 | net local 1000 / foreign 1000 | allocation - | 2019-03-07
      E07 credit invoice from a supplier | expense T | amount 351 ILS | local -351 | localVat -51 | foreignVat - | vatAfterDeduction -51 / local -51 / rounded -51 | net local -300 / foreign -300 | allocation - | 2019-03-08
      E08a property (depreciation record), full VAT | expense T property | amount 5850 ILS | local 5850 | localVat 850 | foreignVat - | vatAfterDeduction 850 / local 850 / rounded 850 | net local 5000 / foreign 5000 | allocation - | 2019-03-11
      E08b property marked is_property, two thirds of the VAT | expense T property | amount 3510 ILS | local 3510 | localVat 510 | foreignVat - | vatAfterDeduction 340 / local 340 / rounded 340 | net local 3170 / foreign 3170 | allocation - | 2019-03-12
      E09 petty-cash supplier (K override) | expense K | amount 117 ILS | local 117 | localVat 17 | foreignVat - | vatAfterDeduction 17 / local 17 / rounded 17 | net local 100 / foreign 100 | allocation - | 2019-03-13
      I11 ILS invoice-receipt 0%, private customer | income L2 | amount 2000 ILS | local - | localVat - | foreignVat - | vatAfterDeduction - / local - / rounded - | net local 2000 / foreign - | allocation - | 2019-03-14
      I12a ILS invoice 17%, local company | income S1 | amount 4680 ILS | local 4680 | localVat 680 | foreignVat - | vatAfterDeduction 680 / local 680 / rounded 680 | net local 4000 / foreign 4000 | allocation - | 2019-03-15
      I14 ILS invoice 17%, private customer | income L1 | amount 702 ILS | local 702 | localVat 102 | foreignVat - | vatAfterDeduction 102 / local 102 / rounded 102 | net local 600 / foreign 600 | allocation - | 2019-03-18"
    `);
  });

  it('totals the month as the PCN874 file does', async () => {
    const report = await vatReport(MARCH_2019);
    const totals = summaryTotals(report.summary);
    expect(totals).toMatchInlineSnapshot(`
      {
        "equipmentInputsVat": 1190,
        "inputsCount": 7,
        "otherInputsVat": 321,
        "salesRecordCount": 3,
        "taxableSalesAmount": 4600,
        "taxableSalesVat": 782,
        "totalVat": -729,
        "zeroValOrExemptSalesAmount": 2000,
      }
    `);

    const file = await pcnFile(MARCH_2019);
    expect(file.fileName).toBe(`pcn874_${OWNER_VAT_NUMBER}_201903.txt`);
    expect(parsePcn874HeaderTotals(file.reportContent)).toEqual(totals);
    expect(withoutGenerationDate(file.reportContent)).toMatchInlineSnapshot(`
      "O5160000082019031YYYYMMDD+00000004600+000000782+00000000000+000000000000000003+00000002000+000000321+000001190000000007-00000000729
      T510000011201902250000000000002000000085+0000000500000000000
      T510000011201903050000000000001000000170+0000001000000000000
      T510000011201903070000000000004000000100+0000001000000000000
      T510000011201903080000000000005000000051-0000000300000000000
      T510000011201903110000000000006000000850+0000005000000000000
      T510000011201903120000000000007000000340+0000003170000000000
      K000000000201903130000000000001000000017+0000000100000000000
      L000000000201903140000000000009000000000+0000002000000000000
      S510000029201903150000000000010000000680+0000004000000000000
      L000000000201903180000000000011000000102+0000000600000000000
      X516000008"
    `);
    // the same documents always give the same file
    expect((await pcnFile(MARCH_2019)).reportContent).toBe(file.reportContent);
    // and the first file of the month is saved, as the baseline pcnByDate compares against
    expect(await savedReports(MARCH_2019)).toEqual([file.reportContent]);
  });
});

describe('VAT report cases, March 2025 (18%)', () => {
  it('gives access that only reads the same file, and stores nothing', async () => {
    const byDate = async () => {
      const { pcnByDate } = await execute<{ pcnByDate: Array<{ content: string }> }>(
        PCN_BY_DATE_QUERY,
        { businessId: OWNER_ID, fromMonthDate: MARCH_2025, toMonthDate: MARCH_2025 },
      );
      return pcnByDate.map(({ content }) => content);
    };
    const { reportContent, months } = await withReadOnlyAccess(async () => ({
      reportContent: (await pcnFile(MARCH_2025)).reportContent,
      months: await byDate(),
    }));
    expect(parsePcn874HeaderTotals(reportContent)).toMatchObject({ salesRecordCount: 5 });
    expect(months).toEqual([reportContent]);
    expect(await savedReports(MARCH_2025)).toEqual([]);

    expect(await byDate()).toEqual([reportContent]);
    expect(await savedReports(MARCH_2025)).toEqual([reportContent]);
  });

  it('puts each case in the list it belongs to, with its record type', async () => {
    const report = await vatReport(MARCH_2025);
    for (const record of report.expenses) {
      expect(record.id).toBe(`${record.documentId}:expense`);
    }
    for (const record of report.income) {
      expect(record.id).toBe(`${record.documentId}:income`);
    }

    expect(placements(report, MARCH_2025)).toEqual({
      'E02 ILS invoice 18% with allocation number': ['expenses:T'],
      'E03 USD invoice 18%, rate of the document date': ['expenses:T'],
      'E04 USD invoice 18%, exchange rate override 3.5': ['expenses:T'],
      'I10 USD invoice 0%, foreign customer': ['income:L2'],
      'I12b ILS invoice 18%, local company': ['income:S1'],
      'I13 USD invoice 18%, local company': ['income:S1'],
      'I15 USD credit invoice 0%, foreign customer': ['income:L2'],
      'I16 USD invoice 0%, exchange rate override 3.8': ['income:L2'],
      'B19 valid charge without documents': ['differentMonthDoc'],
      // its invoice still counts; the charge is listed as missing info too
      'B20 no description and no tags, with an invoice': ['expenses:T', 'missingInfo'],
      'B21 business trip charge': ['businessTrips'],
    });
  });

  it('computes the figures of each record', async () => {
    const report = await vatReport(MARCH_2025);
    expect(recordsTable(report)).toMatchInlineSnapshot(`
      "B20 no description and no tags, with an invoice | expense T | amount 1180 ILS | local 1180 | localVat 180 | foreignVat - | vatAfterDeduction 180 / local 180 / rounded 180 | net local 1000 / foreign 1000 | allocation - | 2025-03-24
      E02 ILS invoice 18% with allocation number | expense T | amount 2360 ILS | local 2360 | localVat 360 | foreignVat - | vatAfterDeduction 360 / local 360 / rounded 360 | net local 2000 / foreign 2000 | allocation 200000001 | 2025-03-03
      E03 USD invoice 18%, rate of the document date | expense T | amount 590 USD | local 2183 | localVat - | foreignVat 90 | vatAfterDeduction 90 / local 333 / rounded 333 | net local 1850 / foreign 500 | allocation - | 2025-03-10
      E04 USD invoice 18%, exchange rate override 3.5 | expense T | amount 236 USD | local 826 | localVat - | foreignVat 36 | vatAfterDeduction 36 / local 126 / rounded 126 | net local 700 / foreign 200 | allocation - | 2025-03-12
      I10 USD invoice 0%, foreign customer | income L2 | amount 1000 USD | local - | localVat - | foreignVat - | vatAfterDeduction - / local - / rounded - | net local 3700 / foreign - | allocation - | 2025-03-10
      I12b ILS invoice 18%, local company | income S1 | amount 5900 ILS | local 5900 | localVat 900 | foreignVat - | vatAfterDeduction 900 / local 900 / rounded 900 | net local 5000 / foreign 5000 | allocation - | 2025-03-17
      I13 USD invoice 18%, local company | income S1 | amount 1180 USD | local 4366 | localVat - | foreignVat 180 | vatAfterDeduction 180 / local 666 / rounded 666 | net local 3700 / foreign 1000 | allocation - | 2025-03-10
      I15 USD credit invoice 0%, foreign customer | income L2 | amount 300 USD | local - | localVat - | foreignVat - | vatAfterDeduction - / local - / rounded - | net local -1110 / foreign - | allocation - | 2025-03-10
      I16 USD invoice 0%, exchange rate override 3.8 | income L2 | amount 500 USD | local - | localVat - | foreignVat - | vatAfterDeduction - / local - / rounded - | net local 1900 / foreign - | allocation - | 2025-03-20"
    `);
  });

  it('totals the month as the PCN874 file does', async () => {
    const report = await vatReport(MARCH_2025);
    const totals = summaryTotals(report.summary);
    expect(totals).toMatchInlineSnapshot(`
      {
        "equipmentInputsVat": 0,
        "inputsCount": 4,
        "otherInputsVat": 999,
        "salesRecordCount": 5,
        "taxableSalesAmount": 8700,
        "taxableSalesVat": 1566,
        "totalVat": 567,
        "zeroValOrExemptSalesAmount": 4490,
      }
    `);

    const file = await pcnFile(MARCH_2025);
    expect(file.fileName).toBe(`pcn874_${OWNER_VAT_NUMBER}_202503.txt`);
    expect(parsePcn874HeaderTotals(file.reportContent)).toEqual(totals);
    expect(withoutGenerationDate(file.reportContent)).toMatchInlineSnapshot(`
      "O5160000082025031YYYYMMDD+00000008700+000001566+00000000000+000000000000000005+00000004490+000000999+000000000000000004+00000000567
      T510000011202503030000000000014000000360+0000002000200000001
      L000000000202503100000000000017000000000+0000003700000000000
      L000000000202503100000000000020000000000-0000001110000000000
      S510000029202503100000000000019000000666+0000003700000000000
      T510000011202503100000000000015000000333+0000001850000000000
      T510000011202503120000000000016000000126+0000000700000000000
      S510000029202503170000000000018000000900+0000005000000000000
      L000000000202503200000000000021000000000+0000001900000000000
      T510000011202503240000000000023000000180+0000001000000000000
      X516000008"
    `);
    // the same documents always give the same file
    expect((await pcnFile(MARCH_2025)).reportContent).toBe(file.reportContent);
  });
});

describe('VAT report, income or expenses only', () => {
  const recordIds = (records: Array<{ id: string }>) => records.map(record => record.id).sort();
  const byType = (chargesType: 'INCOME' | 'EXPENSE') =>
    execute<{ vatReport: VatReport }>(VAT_REPORT_QUERY, {
      filters: { monthDate: MARCH_2019, financialEntityId: OWNER_ID, chargesType },
    }).then(data => data.vatReport);

  it('keeps only the list asked for, and the summary of the whole month', async () => {
    const whole = await vatReport(MARCH_2019);
    expect(whole.income.length).toBeGreaterThan(0);
    expect(whole.expenses.length).toBeGreaterThan(0);

    const income = await byType('INCOME');
    expect(recordIds(income.income)).toEqual(recordIds(whole.income));
    expect(income.expenses).toEqual([]);
    expect(income.summary).toEqual(whole.summary);

    const expenses = await byType('EXPENSE');
    expect(recordIds(expenses.expenses)).toEqual(recordIds(whole.expenses));
    expect(expenses.income).toEqual([]);
    expect(expenses.summary).toEqual(whole.summary);
  });
});

describe('VAT report, schema fields', () => {
  const read = (monthDate: string) =>
    execute<{
      vatReport: {
        vatPayments: Array<{ id: string }>;
        otherCharges: Array<{ id: string }>;
        differentMonthDoc: Array<{ id: string }>;
        expenses: Array<{ id: string; charge: { id: string }; document: { id: string } | null }>;
      };
    }>(
      /* GraphQL */ `
        query VatReportCasesSchemaFields($filters: VatReportFilter!) {
          vatReport(filters: $filters) {
            vatPayments {
              id
            }
            otherCharges {
              id
            }
            differentMonthDoc {
              id
            }
            expenses {
              id
              charge {
                id
              }
              document {
                id
              }
            }
          }
        }
      `,
      { filters: { monthDate, financialEntityId: OWNER_ID } },
    ).then(data => data.vatReport);

  it('finds the payment of the month by its description, not in other months', async () => {
    expect((await read(MARCH_2019)).vatPayments.map(charge => charge.id)).toEqual([
      VAT_PAYMENT_CHARGE_ID,
    ]);
    expect((await read('2019-04-01')).vatPayments).toEqual([]);
  });

  it('gives each record its document, and otherCharges as differentMonthDoc did', async () => {
    const report = await read(MARCH_2019);
    expect(report.expenses.length).toBeGreaterThan(0);
    for (const record of report.expenses) {
      expect(record.document?.id).toBeTruthy();
      expect(record.id).toContain(record.document!.id);
    }
    expect(report.otherCharges).toEqual(report.differentMonthDoc);
  });
});

describe('VAT report statements per request', () => {
  // The queries the report page sends on load, with the statements each sent when this test was
  // written (the fewest of several runs, see statement-count.ts). A query that needs more has gained
  // a round trip: lower the budget with a fix, and give a reason in the pull request to raise it.
  const PAGE_QUERIES = [
    // 16 since the records read their document's allocation check: one batched statement.
    { name: 'VatMonthlyReportQuery', budget: 16 },
    // 30 since a request for the charge lists alone also checks that every document of the month
    // can be computed: one batched read of the depreciation records of its property charges.
    { name: 'MiscTableCountsQuery', budget: 30 },
  ];

  it.each(PAGE_QUERIES)('$name stays within its budget', async ({ name, budget }) => {
    const statements = await fewestStatements(
      () =>
        execute(clientQuery(name), {
          filters: { monthDate: MARCH_2019, financialEntityId: OWNER_ID },
        }),
      budget,
    );
    expect(statements.length, statements.join('\n')).toBeLessThanOrEqual(budget);
  });
});

describe('VAT report, parts asked for on their own', () => {
  const filters = { monthDate: MARCH_2019, financialEntityId: OWNER_ID };
  const misc = (group?: string) =>
    execute<{ vatReport: { differentMonthDoc: Array<{ id: string }> } }>(
      /* GraphQL */ `
        query VatReportCasesMisc($filters: VatReportFilter!, $group: VatReportMiscGroup) {
          vatReport(filters: $filters) {
            differentMonthDoc(group: $group) {
              id
            }
          }
        }
      `,
      { filters, group },
    ).then(data => data.vatReport.differentMonthDoc.map(charge => charge.id).sort());
  const groupCounts = () =>
    execute<{
      vatReport: { differentMonthDocGroups: { toDo: number; inProgress: number; done: number } };
    }>(
      /* GraphQL */ `
        query VatReportCasesMiscCounts($filters: VatReportFilter!) {
          vatReport(filters: $filters) {
            differentMonthDocGroups {
              toDo
              inProgress
              done
            }
          }
        }
      `,
      { filters },
    ).then(data => data.vatReport.differentMonthDocGroups);

  it('lists the same charges asked for alone as in the whole report', async () => {
    const whole = await vatReport(MARCH_2019);
    expect(await misc()).toEqual(whole.differentMonthDoc.map(charge => charge.id).sort());
    const missingInfo = await execute<{ vatReport: { missingInfo: Array<{ id: string }> } }>(
      /* GraphQL */ `
        query VatReportCasesMissingInfo($filters: VatReportFilter!) {
          vatReport(filters: $filters) {
            missingInfo {
              id
            }
          }
        }
      `,
      { filters },
    );
    expect(missingInfo.vatReport.missingInfo.map(charge => charge.id).sort()).toEqual(
      whole.missingInfo.map(charge => charge.id).sort(),
    );
  });

  it('splits the other charges by approval and ledger, and the groups add up', async () => {
    const all = await misc();
    expect(all.length).toBeGreaterThan(0);
    // No case charge has a stored ledger, so none is done, and none is approved.
    expect(await groupCounts()).toEqual({ toDo: all.length, inProgress: 0, done: 0 });
    expect(await misc('TO_DO')).toEqual(all);

    // Approving one moves it to "in progress": approved, but its ledger is not current.
    const approved = all[0];
    await withOwnerClient(client =>
      client.query(
        `UPDATE ${qualifyTable('charges')} SET accountant_status = 'APPROVED' WHERE id = $1`,
        [approved],
      ),
    );
    try {
      expect(await groupCounts()).toEqual({ toDo: all.length - 1, inProgress: 1, done: 0 });
      expect(await misc('IN_PROGRESS')).toEqual([approved]);
      expect(await misc('TO_DO')).toEqual(all.filter(chargeId => chargeId !== approved));
      expect(await misc('DONE')).toEqual([]);
    } finally {
      await withOwnerClient(client =>
        client.query(
          `UPDATE ${qualifyTable('charges')} SET accountant_status = 'UNAPPROVED' WHERE id = $1`,
          [approved],
        ),
      );
    }
  });
});

// Last in the file on purpose: the document without a date is listed in every month, so it must
// not exist while the suites above read March 2019 and March 2025.
describe('VAT report, documents it cannot compute or place', () => {
  const JUNE_2019 = '2019-06-01';
  const planted = (name: string) => ({
    chargeId: id('charge', `planted-${name}`),
    documentId: id('document', `planted-${name}`),
  });
  const GOOD = planted('good expense');
  const UNDATED = planted('sale without a date');
  const NO_VAT_AMOUNT = planted('sale without a VAT amount');
  const NEGATIVE = planted('sale with a negative total');
  const PROPERTY = planted('property without depreciation');
  const ALL = [GOOD, UNDATED, NO_VAT_AMOUNT, NEGATIVE, PROPERTY];

  type Incomplete = {
    id: string;
    reasons: string[];
    blocksFiling: boolean;
    charge: { id: string } | null;
  };
  const QUERY = /* GraphQL */ `
    query VatReportCasesIncomplete($filters: VatReportFilter!) {
      vatReport(filters: $filters) {
        income {
          documentId
        }
        expenses {
          documentId
        }
        missingInfo {
          id
        }
        incompleteDocuments {
          id
          reasons
          blocksFiling
          charge {
            id
          }
        }
      }
    }
  `;
  const report = (monthDate: string, chargesType?: 'INCOME' | 'EXPENSE') =>
    execute<{
      vatReport: {
        income: Array<{ documentId: string }>;
        expenses: Array<{ documentId: string }>;
        missingInfo: Array<{ id: string }>;
        incompleteDocuments: Incomplete[];
      };
    }>(QUERY, { filters: { monthDate, financialEntityId: OWNER_ID, chargesType } }).then(
      data => data.vatReport,
    );
  const reasonsByDocument = (incomplete: Incomplete[]) =>
    Object.fromEntries(incomplete.map(document => [document.id, document.reasons]));

  beforeAll(async () => {
    const sale = { creditor_id: OWNER_ID, debtor_id: LOCAL_CUSTOMER_ID };
    const purchase = { creditor_id: LOCAL_SUPPLIER_ID, debtor_id: OWNER_ID };
    const rows: Array<
      { ids: { chargeId: string; documentId: string }; isProperty?: boolean } & {
        date: string | null;
        total: number;
        vat: number | null;
        creditor_id: string;
        debtor_id: string;
      }
    > = [
      { ids: GOOD, date: '2019-06-05', total: 117, vat: 17, ...purchase },
      { ids: UNDATED, date: null, total: 117, vat: 17, ...sale },
      { ids: NO_VAT_AMOUNT, date: '2019-06-10', total: 117, vat: null, ...sale },
      { ids: NEGATIVE, date: '2019-06-11', total: -117, vat: -17, ...sale },
      { ids: PROPERTY, date: '2019-06-12', total: 1170, vat: 170, isProperty: true, ...purchase },
    ];
    await withOwnerClient(async client => {
      for (const [index, row] of rows.entries()) {
        await client.query(
          `INSERT INTO ${qualifyTable('charges')}
             (id, owner_id, accountant_status, user_description, tax_category_id, is_property)
           VALUES ($1, $2, 'PENDING', $3, $4, $5)`,
          [
            row.ids.chargeId,
            OWNER_ID,
            `planted ${index}`,
            EXPENSES_TAX_CATEGORY_ID,
            row.isProperty ?? false,
          ],
        );
        await client.query(
          `INSERT INTO ${qualifyTable('documents')}
             (id, type, serial_number, date, total_amount, currency_code, vat_amount, charge_id,
              debtor_id, creditor_id, owner_id)
           VALUES ($1, 'INVOICE', $2, $3, $4, 'ILS', $5, $6, $7, $8, $9)`,
          [
            row.ids.documentId,
            `PLANTED-${index}`,
            row.date,
            row.total,
            row.vat,
            row.ids.chargeId,
            row.debtor_id,
            row.creditor_id,
            OWNER_ID,
          ],
        );
      }
    });
  });

  afterAll(async () => {
    await withOwnerClient(async client => {
      await client.query(`DELETE FROM ${qualifyTable('documents')} WHERE id = ANY($1::uuid[])`, [
        ALL.map(row => row.documentId),
      ]);
      await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = ANY($1::uuid[])`, [
        ALL.map(row => row.chargeId),
      ]);
    });
  });

  it('reports the rest of the month and names each document with its reason', async () => {
    const june = await report(JUNE_2019);

    expect(june.expenses.map(record => record.documentId)).toEqual([GOOD.documentId]);
    expect(june.income).toEqual([]);
    expect(reasonsByDocument(june.incompleteDocuments)).toEqual({
      [UNDATED.documentId]: ['NO_DATE'],
      [NO_VAT_AMOUNT.documentId]: ['NO_VAT_AMOUNT'],
      [NEGATIVE.documentId]: ['NON_POSITIVE_AMOUNT'],
      [PROPERTY.documentId]: ['PROPERTY_WITHOUT_DEPRECIATION'],
    });
    expect(june.incompleteDocuments.map(document => document.charge?.id).sort()).toEqual(
      [UNDATED, NO_VAT_AMOUNT, NEGATIVE, PROPERTY].map(row => row.chargeId).sort(),
    );
    // Only the document without a date holds nothing back: it belongs to no month.
    expect(
      june.incompleteDocuments.filter(document => !document.blocksFiling).map(doc => doc.id),
    ).toEqual([UNDATED.documentId]);
    const missingInfo = june.missingInfo.map(charge => charge.id);
    for (const row of [UNDATED, NO_VAT_AMOUNT, NEGATIVE, PROPERTY]) {
      expect(missingInfo).toContain(row.chargeId);
    }
  });

  it('names the same documents under an income-only or expenses-only filter', async () => {
    const whole = reasonsByDocument((await report(JUNE_2019)).incompleteDocuments);

    expect(reasonsByDocument((await report(JUNE_2019, 'INCOME')).incompleteDocuments)).toEqual(
      whole,
    );
    expect(reasonsByDocument((await report(JUNE_2019, 'EXPENSE')).incompleteDocuments)).toEqual(
      whole,
    );
  });

  it('lists a document without a date in every month, and nothing else of June in March', async () => {
    const march = await report(MARCH_2019);

    expect(reasonsByDocument(march.incompleteDocuments)).toEqual({
      [UNDATED.documentId]: ['NO_DATE'],
    });
    expect(march.incompleteDocuments[0]?.blocksFiling).toBe(false);
    expect(march.expenses.length).toBeGreaterThan(0);
  });

  it('still builds the PCN874 file of a month whose only such document has no date', async () => {
    const file = await pcnFile(MARCH_2019);

    expect(file.reportContent.length).toBeGreaterThan(0);
  });

  it('refuses the PCN874 file of such a month, naming a document', async () => {
    const response = await yoga.fetch('http://localhost/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        query: PCN_FILE_QUERY,
        variables: { monthDate: JUNE_2019, financialEntityId: OWNER_ID },
      }),
    });
    const json = (await response.json()) as GraphQLResponse<unknown>;

    expect(json.errors?.[0]?.message).toContain(`document ID=${PROPERTY.documentId}`);
    expect(json.errors?.[0]?.message).toContain('has no depreciation records');
    expect(json.errors?.[0]?.message).not.toContain(UNDATED.documentId);
  });
});
