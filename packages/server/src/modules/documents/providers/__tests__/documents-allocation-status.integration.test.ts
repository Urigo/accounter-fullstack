import { randomUUID } from 'node:crypto';
import type { Injector } from 'graphql-modules';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { validateDocumentAllocation } from '../../helpers/validate-document.helper.js';
import { DocumentsProvider, type DocumentAllocationStatus } from '../documents.provider.js';

/**
 * Whether an invoice needs an allocation number and has one:
 * `accounter_schema.documents_allocation_status`, the one definition of the rule, as
 * `validateDocumentAllocation` (ledger generation, document validation) reads it. The charges'
 * missing info reads the same function; its own suite covers that side.
 *
 * The suite owns a fresh owner business, local currency ILS, and every query is scoped to it.
 * `exchange_rates` is global and other suites write to it, so the one rate row here sits on the
 * same day as the foreign documents that read it: no other row can come between them.
 */

let pool: Pool;

const OWNER = randomUUID();
const VAT_AUTHORITY = randomUUID();
const TAX_CATEGORY = randomUUID();
const GENERAL_FEES = randomUUID();
const CHARGE = randomUUID();

// A Sunday, when the Bank of Israel publishes no rate; this suite's own row, with a USD rate only
const RATE_DATE = '2026-07-19';
const USD_RATE = 3.5;

type DocumentSpec = {
  type?: 'INVOICE' | 'INVOICE_RECEIPT' | 'RECEIPT' | 'CREDIT_INVOICE';
  date: string | null;
  /** The amount before VAT; the VAT is 18% of it */
  beforeVat: number;
  noVat?: true;
  currency?: 'ILS' | 'USD' | 'SEK' | 'ETH';
  allocationNumber?: string;
  expected: DocumentAllocationStatus;
};

const DOCUMENTS = {
  receipt: { type: 'RECEIPT', date: RATE_DATE, beforeVat: 100_000, expected: 'NOT_REQUIRED' },
  creditInvoice: {
    type: 'CREDIT_INVOICE',
    date: RATE_DATE,
    beforeVat: 100_000,
    expected: 'NOT_REQUIRED',
  },
  noVat: { date: RATE_DATE, beforeVat: 100_000, noVat: true, expected: 'NOT_REQUIRED' },
  before2025: { date: '2024-12-31', beforeVat: 100_000, expected: 'NOT_REQUIRED' },
  noDate: { date: null, beforeVat: 100_000, expected: 'INCOMPLETE' },
  given: { date: RATE_DATE, beforeVat: 100_000, allocationNumber: '123456789', expected: 'PRESENT' },
  invoiceReceipt: {
    type: 'INVOICE_RECEIPT',
    date: RATE_DATE,
    beforeVat: 100_000,
    expected: 'MISSING',
  },
  // 2025: from 20,000
  below2025: { date: '2025-12-31', beforeVat: 19_999.99, expected: 'NOT_REQUIRED' },
  at2025: { date: '2025-01-01', beforeVat: 20_000, expected: 'MISSING' },
  // January to May 2026: from 10,000
  belowEarly2026: { date: '2026-05-31', beforeVat: 9999.99, expected: 'NOT_REQUIRED' },
  atEarly2026: { date: '2026-01-01', beforeVat: 10_000, expected: 'MISSING' },
  // from June 2026: from 5,000
  belowLate2026: { date: '2026-06-01', beforeVat: 4999.99, expected: 'NOT_REQUIRED' },
  atLate2026: { date: '2026-06-01', beforeVat: 5000, expected: 'MISSING' },
  // a foreign amount is converted at the latest rate on or before its date: 1,400 and 1,500 USD
  // at 3.5 are 4,900 and 5,250 ILS
  foreignBelow: { date: RATE_DATE, beforeVat: 1400, currency: 'USD', expected: 'NOT_REQUIRED' },
  foreignAbove: { date: RATE_DATE, beforeVat: 1500, currency: 'USD', expected: 'MISSING' },
  // no rate converts it: the rate row has no SEK column value, and crypto has none
  noRate: { date: RATE_DATE, beforeVat: 1500, currency: 'SEK', expected: 'NO_RATE' },
  crypto: { date: RATE_DATE, beforeVat: 1, currency: 'ETH', expected: 'NO_RATE' },
  // one that has the number needs no rate
  givenNoRate: {
    date: RATE_DATE,
    beforeVat: 1500,
    currency: 'SEK',
    allocationNumber: '987654321',
    expected: 'PRESENT',
  },
} satisfies Record<string, DocumentSpec>;

type DocumentName = keyof typeof DOCUMENTS;
const DOCUMENT_NAMES = Object.keys(DOCUMENTS) as DocumentName[];
const documentIds = Object.fromEntries(DOCUMENT_NAMES.map(name => [name, randomUUID()])) as Record<
  DocumentName,
  string
>;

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

function createProvider(): DocumentsProvider {
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider());
  return new DocumentsProvider(db, {} as AdminContextProvider);
}

/** An injector that hands out one `DocumentsProvider`, as a request does. */
function injectorWith(provider: DocumentsProvider): Injector {
  return {
    get: (token: unknown) => {
      if (token !== DocumentsProvider) {
        throw new Error(`Unexpected provider token: ${String(token)}`);
      }
      return provider;
    },
  } as unknown as Injector;
}

async function insertEntity(id: string, name: string, type: 'business' | 'tax_category') {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, $3, $4)`,
    [id, name, type, id === OWNER ? null : OWNER],
  );
}

async function seed() {
  await insertEntity(OWNER, 'allocation owner', 'business');
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
  await insertEntity(VAT_AUTHORITY, 'allocation VAT authority', 'business');
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)', [
    VAT_AUTHORITY,
    OWNER,
  ]);
  for (const [id, name] of [
    [TAX_CATEGORY, 'allocation category'],
    [GENERAL_FEES, 'allocation general fees'],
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
       salary_excess_expenses_tax_category_id
     )
     VALUES ($1, $1, 'ISR', $2, $2, $2, $3, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4, $4)`,
    [OWNER, VAT_AUTHORITY, GENERAL_FEES, TAX_CATEGORY],
  );
  await pool.query('INSERT INTO accounter_schema.charges (id, owner_id) VALUES ($1, $2)', [
    CHARGE,
    OWNER,
  ]);
  await pool.query(
    'INSERT INTO accounter_schema.exchange_rates (exchange_date, usd) VALUES ($1, $2)',
    [RATE_DATE, USD_RATE],
  );

  for (const name of DOCUMENT_NAMES) {
    const spec: DocumentSpec = DOCUMENTS[name];
    const vat = spec.noVat ? 0 : Math.round(spec.beforeVat * 18) / 100;
    await pool.query(
      `INSERT INTO accounter_schema.documents (
         id, charge_id, type, date, total_amount, vat_amount, currency_code, debtor_id,
         serial_number, allocation_number, owner_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $8)`,
      [
        documentIds[name],
        CHARGE,
        spec.type ?? 'INVOICE',
        spec.date,
        spec.beforeVat + vat,
        vat,
        spec.currency ?? 'ILS',
        OWNER,
        `alloc-${name}`,
        spec.allocationNumber ?? null,
      ],
    );
  }
}

async function cleanUp() {
  await pool.query('DELETE FROM accounter_schema.exchange_rates WHERE exchange_date = $1', [
    RATE_DATE,
  ]);
  for (const table of ['documents', 'charges', 'businesses_admin', 'tax_categories']) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [OWNER]);
  }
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

describe('documents_allocation_status', () => {
  it('tells, for every document, whether it needs an allocation number and has one', async () => {
    const loader = createProvider().getAllocationStatusByDocumentIdLoader;
    const statuses = await Promise.all(DOCUMENT_NAMES.map(name => loader.load(documentIds[name])));
    expect(Object.fromEntries(DOCUMENT_NAMES.map((name, index) => [name, statuses[index]]))).toEqual(
      Object.fromEntries(DOCUMENT_NAMES.map(name => [name, DOCUMENTS[name].expected])),
    );
  });

  it('rejects a document it cannot see', async () => {
    await expect(
      createProvider().getAllocationStatusByDocumentIdLoader.load(randomUUID()),
    ).rejects.toThrow('not found');
  });
});

describe('validateDocumentAllocation', () => {
  const documentOf = (name: DocumentName) => {
    const spec: DocumentSpec = DOCUMENTS[name];
    return {
      id: documentIds[name],
      date: spec.date,
      currency_code: spec.currency ?? 'ILS',
    } as Parameters<typeof validateDocumentAllocation>[0];
  };

  it('passes what needs no number or has one, and fails what lacks it', async () => {
    const injector = injectorWith(createProvider());
    const results = await Promise.all(
      DOCUMENT_NAMES.filter(name => DOCUMENTS[name].expected !== 'NO_RATE').map(async name => [
        name,
        await validateDocumentAllocation(documentOf(name), injector),
      ]),
    );
    expect(Object.fromEntries(results)).toEqual(
      Object.fromEntries(
        DOCUMENT_NAMES.filter(name => DOCUMENTS[name].expected !== 'NO_RATE').map(name => [
          name,
          ['NOT_REQUIRED', 'PRESENT'].includes(DOCUMENTS[name].expected),
        ]),
      ),
    );
  });

  it('throws when no rate converts the amount', async () => {
    await expect(
      validateDocumentAllocation(documentOf('noRate'), injectorWith(createProvider())),
    ).rejects.toThrow(
      `No SEK exchange rate is stored on or before ${RATE_DATE}, so whether document ID=${documentIds.noRate} needs an allocation number cannot be told`,
    );
  });
});
