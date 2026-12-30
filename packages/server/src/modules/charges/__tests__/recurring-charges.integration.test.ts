import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { TestDatabase } from '../../../__tests__/helpers/db-setup.js';
import { qualifyTable } from '../../../__tests__/helpers/test-db-config.js';
import { makeUUID } from '../../../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../../../environment.js';
import { createGraphQLApp } from '../../../modules-app.js';
import { agentPlugins } from '../../../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../../../plugins/db-cleanup-plugin.js';
import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import {
  addDaysToTimelessDate,
  addMonthsToTimelessDate,
} from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';

/**
 * `missingRecurringCharges`, end to end through the real application: the history query of
 * `RecurringChargesProvider` over stored transactions and documents, the charge validation it asks
 * about documents, and the GraphQL type on top.
 *
 * The rule itself is covered by the unit tests of `detectRecurringSchedule`. Here each vendor is
 * one case of what the SQL has to tell the rule: a payment, a document, an invoice with no
 * payment, a vendor that needs no invoices, and how far the account was imported.
 *
 * Vendors and amounts are made up. Dates are relative to the day the test runs, since the query
 * has no clock of its own.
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
                throw new Error(`${String(key)} is stubbed in the recurring charges test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const id = (kind: string, name = kind) => makeUUID(kind, `recurring-charges-${name}`);

/** The seeded admin business (`db.seedAdmin()`), shared with the suites that run beside this one */
const OWNER_ID = makeUUID('business', 'Admin Business');
const USER = id('user');
const BANK_ACCOUNT = id('financial-account', 'bank');
const STALE_CARD = id('financial-account', 'stale-card');

const VENDORS = {
  /** paid every month until last month, nothing since */
  hosting: 'Recurring test: Nimbus Hosting',
  /** paid every month, the latest payment has no invoice */
  software: 'Recurring test: Quill Software',
  /** the same, for a vendor that requires no invoices */
  parking: 'Recurring test: Harbor Parking',
  /** the same, with the invoice in a charge of its own, not matched to the payment yet */
  electricity: 'Recurring test: Lumen Electric',
  /** paid four times every month, on no day in particular */
  bakery: 'Recurring test: Corner Bakery',
  /** paid every month until four months ago */
  faxLine: 'Recurring test: Old Fax Line',
  /** like the hosting, from a card whose last import is before the expected date */
  gym: 'Recurring test: Stale Card Gym',
} as const;
type Vendor = keyof typeof VENDORS;
const vendorId = (vendor: Vendor) => id('business', vendor);
const VENDOR_IDS = (Object.keys(VENDORS) as Vendor[]).map(vendorId);

/**
 * The day the latest period of every vendor is expected on: twenty days ago, well past the five
 * days a monthly charge is waited for. Never after the 28th, so every month has that day.
 */
const today = todayTimelessDate();
const twentyDaysAgo = addDaysToTimelessDate(today, -20);
const EXPECTED = (
  Number(twentyDaysAgo.slice(8)) > 28 ? `${twentyDaysAgo.slice(0, 8)}28` : twentyDaysAgo
) as TimelessDateString;
/** The expected date `monthsBack` periods before the latest */
const period = (monthsBack: number) => addMonthsToTimelessDate(EXPECTED, -monthsBack);

type Row = {
  id: string;
  counterparty: { id: string; name: string };
  cadence: string;
  kind: string;
  expectedDate: string;
  usualAmount: { raw: number; currency: string };
  lastCharge: { id: string };
};
type GraphQLResponse = {
  data?: { missingRecurringCharges: Row[] } | null;
  errors?: Array<{ message: string }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function sql<T extends object>(text: string, params: unknown[] = []): Promise<T[]> {
  const client: PoolClient = await db.getPool().connect();
  try {
    return (await client.query<T>(text, params)).rows;
  } finally {
    client.release();
  }
}

const insert = (table: string, row: Record<string, unknown>) =>
  sql(
    `INSERT INTO ${qualifyTable(table)} (${Object.keys(row).join(', ')})
     VALUES (${Object.keys(row)
       .map((_, index) => `$${index + 1}`)
       .join(', ')})`,
    Object.values(row),
  );

const chargeIds: string[] = [];
const sourceIds: string[] = [];

/** A charge of the owner with one payment to the vendor, and its invoice unless told otherwise */
async function insertPayment(
  vendor: Vendor,
  date: TimelessDateString,
  options: { amount?: number; invoice?: boolean; account?: string; importedOn?: string } = {},
): Promise<string> {
  const { amount = 117, invoice = true, account = BANK_ACCOUNT, importedOn } = options;
  const name = `${vendor}-${date}`;
  const chargeId = id('charge', name);
  const sourceId = id('source', name);
  chargeIds.push(chargeId);
  sourceIds.push(sourceId);
  await insert('charges', { id: chargeId, owner_id: OWNER_ID, user_description: VENDORS[vendor] });
  await insert('transactions_raw_list', { id: sourceId, etherscan_id: id('etherscan', name) });
  await insert('transactions', {
    id: id('transaction', name),
    owner_id: OWNER_ID,
    charge_id: chargeId,
    account_id: account,
    source_id: sourceId,
    currency: 'ILS',
    event_date: date,
    debit_date: date,
    amount: -amount,
    current_balance: 0,
    source_reference: name,
    source_origin: 'test',
    origin_key: sourceId,
    business_id: vendorId(vendor),
    ...(importedOn ? { created_at: `${importedOn} 12:00:00` } : {}),
  });
  if (invoice) {
    await insertInvoice(vendor, date, chargeId, amount);
  }
  return chargeId;
}

async function insertInvoice(
  vendor: Vendor,
  date: TimelessDateString,
  chargeId: string,
  amount = 117,
) {
  await insert('documents', {
    id: id('document', `${vendor}-${date}`),
    type: 'INVOICE',
    owner_id: OWNER_ID,
    charge_id: chargeId,
    debtor_id: OWNER_ID,
    creditor_id: vendorId(vendor),
    date,
    serial_number: `${vendor}-${date}`,
    total_amount: amount,
    vat_amount: 17,
    currency_code: 'ILS',
  });
}

async function removeAll() {
  const charges = [...chargeIds];
  const [existing] = await sql<{ ids: string[] | null }>(
    `SELECT array_agg(DISTINCT charge_id) AS ids FROM ${qualifyTable('transactions')}
     WHERE business_id = ANY($1)`,
    [VENDOR_IDS],
  );
  charges.push(...(existing?.ids ?? []));
  const [billed] = await sql<{ ids: string[] | null }>(
    `SELECT array_agg(DISTINCT charge_id) AS ids FROM ${qualifyTable('documents')}
     WHERE creditor_id = ANY($1)`,
    [VENDOR_IDS],
  );
  charges.push(...(billed?.ids ?? []));

  await sql(`DELETE FROM ${qualifyTable('documents')} WHERE creditor_id = ANY($1)`, [VENDOR_IDS]);
  const sources = await sql<{ source_id: string }>(
    `DELETE FROM ${qualifyTable('transactions')} WHERE business_id = ANY($1) RETURNING source_id`,
    [VENDOR_IDS],
  );
  await sql(`DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE id = ANY($1)`, [
    [...sourceIds, ...sources.map(({ source_id }) => source_id)],
  ]);
  await sql(`DELETE FROM ${qualifyTable('charges')} WHERE id = ANY($1)`, [charges]);
  await sql(`DELETE FROM ${qualifyTable('financial_accounts')} WHERE id = ANY($1)`, [
    [BANK_ACCOUNT, STALE_CARD],
  ]);
  await sql(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [USER]);
  for (const table of ['businesses', 'financial_entities']) {
    await sql(`DELETE FROM ${qualifyTable(table)} WHERE id = ANY($1)`, [VENDOR_IDS]);
  }
}

const QUERY = /* GraphQL */ `
  query ($fromDate: TimelessDate) {
    missingRecurringCharges(fromDate: $fromDate) {
      id
      counterparty {
        id
        name
      }
      cadence
      kind
      expectedDate
      usualAmount {
        raw
        currency
      }
      lastCharge {
        id
      }
    }
  }
`;

/** The rows of this suite's vendors: the owner is shared, so other suites can add rows of theirs */
async function missingRecurringCharges(fromDate?: TimelessDateString): Promise<Row[]> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { fromDate } }),
  });
  const result = (await response.json()) as GraphQLResponse;
  expect(result.errors).toBeUndefined();
  return (result.data?.missingRecurringCharges ?? []).filter(row =>
    VENDOR_IDS.includes(row.counterparty.id),
  );
}

const charges: Partial<Record<Vendor, string[]>> = {};

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeAll();

  await insert('business_users', {
    user_id: USER,
    business_id: OWNER_ID,
    role_id: 'business_owner',
    updated_at: '2030-01-01',
  });
  for (const [account, number] of [
    [BANK_ACCOUNT, 'recurring-charges-bank'],
    [STALE_CARD, 'recurring-charges-card'],
  ]) {
    await insert('financial_accounts', {
      id: account,
      account_number: number,
      type: 'BANK_ACCOUNT',
      owner_id: OWNER_ID,
    });
  }
  for (const vendor of Object.keys(VENDORS) as Vendor[]) {
    await insert('financial_entities', {
      id: vendorId(vendor),
      name: VENDORS[vendor],
      type: 'business',
      owner_id: OWNER_ID,
    });
    await insert('businesses', {
      id: vendorId(vendor),
      country: 'ISR',
      owner_id: OWNER_ID,
      no_invoices_required: vendor === 'parking',
    });
  }

  const monthly = async (
    vendor: Vendor,
    monthsBack: number[],
    options: (monthBack: number) => Parameters<typeof insertPayment>[2] = () => ({}),
  ) => {
    charges[vendor] = [];
    for (const monthBack of monthsBack) {
      charges[vendor].push(await insertPayment(vendor, period(monthBack), options(monthBack)));
    }
  };
  const withoutLatestInvoice = (monthBack: number) => ({ invoice: monthBack > 0 });

  await monthly('hosting', [6, 5, 4, 3, 2, 1], monthBack => ({
    amount: monthBack === 3 ? 500 : 117,
  }));
  await monthly('software', [5, 4, 3, 2, 1, 0], withoutLatestInvoice);
  await monthly('parking', [5, 4, 3, 2, 1, 0], withoutLatestInvoice);
  await monthly('electricity', [5, 4, 3, 2, 1, 0], withoutLatestInvoice);
  await monthly('faxLine', [9, 8, 7, 6, 5, 4]);
  // imported until three days before the expected date
  await monthly('gym', [6, 5, 4, 3, 2, 1], () => ({
    account: STALE_CARD,
    importedOn: addDaysToTimelessDate(EXPECTED, -3),
  }));
  for (const monthBack of [6, 5, 4, 3, 2, 1]) {
    for (const days of [2, 9, 16, 23]) {
      await insertPayment('bakery', addDaysToTimelessDate(period(monthBack), days));
    }
  }
  // The electricity invoice of the latest month, in a charge with no payment
  const invoiceOnly = id('charge', 'electricity-invoice-only');
  chargeIds.push(invoiceOnly);
  await insert('charges', { id: invoiceOnly, owner_id: OWNER_ID, user_description: 'Invoice only' });
  await insertInvoice('electricity', addDaysToTimelessDate(EXPECTED, -2), invoiceOnly);

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [
      dbCleanupPlugin(),
      ...agentPlugins(transformedSchema, { confirmationSecret: 'recurring-charges-test-secret' }),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER } }),
  });
});

afterAll(async () => {
  if (!db) return;
  await removeAll();
});

describe('missingRecurringCharges', () => {
  it('reports the period with no charge and the period whose charge has no document', async () => {
    const rows = await missingRecurringCharges();

    expect(
      rows
        .map(({ counterparty, cadence, kind, expectedDate, usualAmount, lastCharge }) => ({
          vendor: counterparty.name,
          cadence,
          kind,
          expectedDate,
          usualAmount,
          lastCharge: lastCharge.id,
        }))
        .sort((a, b) => a.vendor.localeCompare(b.vendor)),
    ).toEqual([
      {
        vendor: VENDORS.hosting,
        cadence: 'MONTHLY',
        kind: 'NO_CHARGE',
        expectedDate: EXPECTED,
        // the median: the month that cost 500 does not move it
        usualAmount: { raw: 117, currency: 'ILS' },
        // last month's payment
        lastCharge: charges.hosting?.at(-1),
      },
      {
        vendor: VENDORS.software,
        cadence: 'MONTHLY',
        kind: 'NO_DOCUMENT',
        expectedDate: EXPECTED,
        usualAmount: { raw: 117, currency: 'ILS' },
        // the payment with no invoice
        lastCharge: charges.software?.at(-1),
      },
    ]);
  });

  it('gives each row an id of its own', async () => {
    const rows = await missingRecurringCharges();

    expect(new Set(rows.map(row => row.id)).size).toBe(rows.length);
    expect(rows.length).toBe(2);
  });

  it('leaves out periods expected before fromDate', async () => {
    expect(await missingRecurringCharges(EXPECTED)).toHaveLength(2);
    expect(await missingRecurringCharges(addDaysToTimelessDate(EXPECTED, 1))).toEqual([]);
  });
});
