import { createRequire } from 'node:module';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The cut-off and accruals step of the annual audit (`annualAuditCutoff`) through the real
 * application: the accrual accounts from the ledger, the bills after year end from the documents
 * and the charges' spreads, the review notes, the stored settings, and the refusal to change a
 * spread into a locked year. Every name, amount and year is made up.
 */

// See timeless-dates.integration.test.ts: keep graphql in one (CommonJS) realm with graphql-modules
vi.mock('graphql', () => createRequire(import.meta.url)('graphql'));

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
                throw new Error(`${String(key)} is stubbed in the annual audit cut-off test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_ID = makeUUID('business', 'annual-audit-cutoff-owner');
const SUPPLIER_ID = makeUUID('business', 'annual-audit-cutoff-supplier');
const INCOME_IN_ADVANCE_ID = makeUUID('tax-category', 'annual-audit-cutoff-income-in-advance');
const USER_ID = makeUUID('user', 'annual-audit-cutoff-user');
const YEAR = 2030;

const CHARGES = {
  december: makeUUID('charge', 'annual-audit-cutoff-december'),
  batch: makeUUID('charge', 'annual-audit-cutoff-batch'),
  later: makeUUID('charge', 'annual-audit-cutoff-later'),
  minor: makeUUID('charge', 'annual-audit-cutoff-minor'),
  usBilling: makeUUID('charge', 'annual-audit-cutoff-us-billing'),
  swing: makeUUID('charge', 'annual-audit-cutoff-swing'),
};

const CUTOFF = /* GraphQL */ `
  query AnnualAuditCutoffIntegration($ownerId: UUID!, $year: Int!) {
    annualAuditCutoff(ownerId: $ownerId, year: $year) {
      id
      status
      closingYearLocked
      settings {
        materialityAmount
        monthsAfterYearEnd
      }
      accounts {
        account
        closingBalance {
          raw
        }
        priorBalance {
          raw
        }
        flagged
        acknowledgement {
          note
        }
        charges {
          chargeId
        }
      }
      bills {
        chargeId
        billClass
        blocking
        belowMateriality
        accrued
        documents {
          documentId
          servicePeriodHint
          closingYearShare {
            raw
          }
        }
        proposal {
          closingYearShare {
            raw
          }
          wholeCharge
          refusal
        }
        dismissal {
          note
          bulk
        }
      }
    }
  }
`;

const REVIEW = /* GraphQL */ `
  mutation AnnualAuditCutoffReviewIntegration($input: SetAnnualAuditCutoffReviewInput!) {
    setAnnualAuditCutoffReview(input: $input) {
      id
    }
  }
`;

const SETTINGS = /* GraphQL */ `
  mutation AnnualAuditCutoffSettingsIntegration($input: SetAnnualAuditCutoffSettingsInput!) {
    setAnnualAuditCutoffSettings(input: $input) {
      materialityAmount
    }
  }
`;

const UPDATE_SPREAD = /* GraphQL */ `
  mutation AnnualAuditCutoffSpreadIntegration($chargeId: UUID!, $fields: UpdateChargeInput!) {
    updateCharge(chargeId: $chargeId, fields: $fields) {
      __typename
      ... on CommonError {
        message
      }
    }
  }
`;

type Cutoff = {
  id: string;
  status: string;
  closingYearLocked: boolean;
  settings: { materialityAmount: number; monthsAfterYearEnd: number };
  accounts: {
    account: string;
    closingBalance: { raw: number };
    priorBalance: { raw: number };
    flagged: boolean;
    acknowledgement: { note: string } | null;
    charges: { chargeId: string }[];
  }[];
  bills: {
    chargeId: string;
    billClass: string;
    blocking: boolean;
    belowMateriality: boolean;
    accrued: boolean;
    documents: {
      documentId: string;
      servicePeriodHint: string | null;
      closingYearShare: { raw: number } | null;
    }[];
    proposal: {
      closingYearShare: { raw: number };
      wholeCharge: boolean;
      refusal: string | null;
    } | null;
    dismissal: { note: string; bulk: boolean } | null;
  }[];
};

type GraphQLResponse<T> = { data?: T | null; errors?: Array<{ message: string }> };
type Yoga = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
let yoga: Yoga;
let expensesToPayId: string;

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

const cutoff = () =>
  execute<{ annualAuditCutoff: Cutoff }>(CUTOFF, { ownerId: OWNER_ID, year: YEAR }).then(
    data => data.annualAuditCutoff,
  );

async function withOwnerClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [OWNER_ID]);
    return await fn(client);
  } finally {
    client.release();
  }
}

async function removeOwner() {
  await withOwnerClient(async client => {
    for (const table of [
      'ledger_records',
      'charge_spread',
      'documents',
      'annual_audit_step_status',
      'annual_audit_cutoff_settings',
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]);
    }
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE owner_id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE business_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('tax_categories')} WHERE id = $1`, [
      INCOME_IN_ADVANCE_ID,
    ]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [[OWNER_ID, SUPPLIER_ID, INCOME_IN_ADVANCE_ID]],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [
      [SUPPLIER_ID, OWNER_ID],
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      [SUPPLIER_ID, INCOME_IN_ADVANCE_ID, OWNER_ID],
    ]);
  });
}

async function insertDocument(
  client: PoolClient,
  chargeId: string,
  id: string,
  date: string,
  net: number,
  description: string,
) {
  await client.query(
    `INSERT INTO ${qualifyTable('documents')}
       (id, charge_id, type, date, total_amount, vat_amount, currency_code, debtor_id, creditor_id,
        description, serial_number, owner_id)
     VALUES ($1, $2, 'INVOICE', $3, $4, 0, 'ILS', $5, $6, $7, $8, $5)`,
    [id, chargeId, date, net, OWNER_ID, SUPPLIER_ID, description, `cutoff-${id.slice(0, 8)}`],
  );
}

async function createOwner() {
  await removeOwner();
  await withOwnerClient(async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Cutoff Example Ltd', 'business', NULL)`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
      [OWNER_ID],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
      [OWNER_ID],
    );
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID);
    // a tax category of its own for income in advance, which the seeded context may leave unset
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Cutoff income in advance', 'tax_category', $2)`,
      [INCOME_IN_ADVANCE_ID, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
      [INCOME_IN_ADVANCE_ID, OWNER_ID],
    );
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')}
       SET income_in_advance_tax_category_id = $2, ledger_lock = NULL WHERE id = $1`,
      [OWNER_ID, INCOME_IN_ADVANCE_ID],
    );
    const {
      rows: [admin],
    } = await client.query<{ expenses_to_pay_tax_category_id: string }>(
      `SELECT expenses_to_pay_tax_category_id FROM ${qualifyTable('businesses_admin')} WHERE id = $1`,
      [OWNER_ID],
    );
    expensesToPayId = admin.expenses_to_pay_tax_category_id;

    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [USER_ID, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Supplier A', 'business', $2)`,
      [SUPPLIER_ID, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $2)`,
      [SUPPLIER_ID, OWNER_ID],
    );

    for (const chargeId of Object.values(CHARGES)) {
      await client.query(`INSERT INTO ${qualifyTable('charges')} (id, owner_id) VALUES ($1, $2)`, [
        chargeId,
        OWNER_ID,
      ]);
    }
    // a bill dated 1 January for December
    await insertDocument(
      client,
      CHARGES.december,
      makeUUID('document', 'cutoff-december'),
      `${YEAR + 1}-01-01`,
      10_000,
      'Cloud usage, billing period December 1 - December 31',
    );
    // a batch with one closing-year document among new-year ones
    for (const [name, description] of [
      ['a', 'Contractor A, work for January'],
      ['b', 'Contractor B, work for December'],
      ['c', 'Contractor C, work for January'],
    ]) {
      await insertDocument(
        client,
        CHARGES.batch,
        makeUUID('document', `cutoff-batch-${name}`),
        `${YEAR + 1}-02-05`,
        8000,
        description,
      );
    }
    // entirely after year end
    await insertDocument(
      client,
      CHARGES.later,
      makeUUID('document', 'cutoff-later'),
      `${YEAR + 1}-01-20`,
      20_000,
      `Licence, period 01/${YEAR + 1}`,
    );
    // a US vendor's month-first billing period: Dec 4 to Jan 3
    await insertDocument(
      client,
      CHARGES.usBilling,
      makeUUID('document', 'cutoff-us-billing'),
      `${YEAR + 1}-01-05`,
      31_000,
      `US cloud vendor. Billing Period: 12/04/${YEAR} - 01/03/${YEAR + 1}`,
    );
    // no period, below materiality
    await insertDocument(
      client,
      CHARGES.minor,
      makeUUID('document', 'cutoff-minor'),
      `${YEAR + 1}-01-25`,
      1000,
      'Office supplies',
    );
    // accrued expenses: 20,000 at the end of the year before, released during the year
    await client.query(
      `INSERT INTO ${qualifyTable('ledger_records')}
         (owner_id, charge_id, currency, invoice_date, value_date,
          credit_entity1, credit_local_amount1, debit_entity1, debit_local_amount1)
       VALUES ($1, $2, 'ILS', $3, $3, $4, 20000, $5, 20000),
              ($1, $2, 'ILS', $6, $6, $5, 20000, $4, 20000)`,
      [OWNER_ID, CHARGES.swing, `${YEAR - 1}-12-31`, expensesToPayId, SUPPLIER_ID, `${YEAR}-01-15`],
    );
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await createOwner();

  const { application, transformedSchema } = await createGraphQLApp(env, db.getPool());
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({
      env,
      pool: db.getPool(),
      rawAuth: { authType: 'devBypass', token: USER_ID },
    }),
  });
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwner();
});

describe('annualAuditCutoff', () => {
  it('classes the bills by their stated periods and blocks only what matters', async () => {
    const result = await cutoff();
    expect(result.settings).toEqual({ materialityAmount: 5000, monthsAfterYearEnd: 2 });
    const bills = new Map(result.bills.map(bill => [bill.chargeId, bill]));

    expect(bills.get(CHARGES.december)).toMatchObject({
      billClass: 'CLOSING_YEAR',
      blocking: true,
      proposal: { closingYearShare: { raw: 10_000 }, wholeCharge: true, refusal: null },
    });

    const batch = bills.get(CHARGES.batch)!;
    expect(batch).toMatchObject({ billClass: 'CLOSING_YEAR', blocking: true });
    expect(batch.documents).toHaveLength(3);
    expect(batch.documents.filter(doc => doc.closingYearShare)).toEqual([
      {
        documentId: makeUUID('document', 'cutoff-batch-b'),
        servicePeriodHint: 'for December',
        closingYearShare: { raw: 8000 },
      },
    ]);
    expect(batch.proposal?.closingYearShare.raw).toBe(8000);
    expect(batch.proposal?.refusal).toContain('cannot split');

    // read month first: 28 of its 31 days are in December
    expect(bills.get(CHARGES.usBilling)).toMatchObject({
      billClass: 'CLOSING_YEAR',
      blocking: true,
      proposal: { closingYearShare: { raw: 28_000 }, wholeCharge: false },
    });

    expect(bills.get(CHARGES.later)).toMatchObject({
      billClass: 'AFTER_YEAR_END',
      blocking: false,
      proposal: null,
    });
    expect(bills.get(CHARGES.minor)).toMatchObject({
      billClass: 'NO_PERIOD',
      blocking: false,
      belowMateriality: true,
    });

    const toPay = result.accounts.find(account => account.account === 'EXPENSES_TO_PAY')!;
    expect(toPay).toMatchObject({
      priorBalance: { raw: 20_000 },
      closingBalance: { raw: 0 },
      flagged: true,
      charges: [{ chargeId: CHARGES.swing }],
    });
    expect(result.status).toBe('PENDING');
  });

  it('is done once every blocking bill and swing has its answer', async () => {
    await execute(REVIEW, {
      input: {
        ownerId: OWNER_ID,
        year: YEAR,
        kind: 'SWING',
        key: 'EXPENSES_TO_PAY',
        note: 'The suppliers billed on time this year',
      },
    });
    for (const chargeId of [CHARGES.december, CHARGES.batch, CHARGES.usBilling]) {
      await execute(REVIEW, {
        input: {
          ownerId: OWNER_ID,
          year: YEAR,
          kind: 'BILL',
          key: chargeId,
          note: 'Handled outside this test',
        },
      });
    }
    await execute(REVIEW, {
      input: { ownerId: OWNER_ID, year: YEAR, kind: 'MINOR_BILLS', note: 'Small items' },
    });

    const result = await cutoff();
    expect(result.status).toBe('COMPLETED');
    const minor = result.bills.find(bill => bill.chargeId === CHARGES.minor)!;
    expect(minor.dismissal).toEqual({ note: 'Small items', bulk: true });
  });

  it('follows the stored materiality: a bill that becomes material needs its own note', async () => {
    await execute(SETTINGS, { input: { ownerId: OWNER_ID, materialityAmount: 500 } });
    const result = await cutoff();
    const minor = result.bills.find(bill => bill.chargeId === CHARGES.minor)!;
    expect(minor).toMatchObject({ blocking: true, dismissal: null });
    expect(result.status).toBe('IN_PROGRESS');
    await execute(SETTINGS, { input: { ownerId: OWNER_ID, materialityAmount: 5000 } });
  });

  it('refuses to accrue into a locked year, before saving the spread', async () => {
    await withOwnerClient(client =>
      client.query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $2 WHERE id = $1`, [
        OWNER_ID,
        `${YEAR}-12-31`,
      ]),
    );
    try {
      const result = await cutoff();
      expect(result.closingYearLocked).toBe(true);
      const december = result.bills.find(bill => bill.chargeId === CHARGES.december)!;
      expect(december.proposal?.refusal).toContain('prior-period correction');

      const { updateCharge } = await execute<{
        updateCharge: { __typename: string; message?: string };
      }>(UPDATE_SPREAD, {
        chargeId: CHARGES.december,
        fields: { yearsOfRelevance: [{ year: `${YEAR}-12-31` }] },
      });
      expect(updateCharge.__typename).toBe('CommonError');
      expect(updateCharge.message).toContain('locked');

      const spread = await withOwnerClient(client =>
        client.query(`SELECT 1 FROM ${qualifyTable('charge_spread')} WHERE charge_id = $1`, [
          CHARGES.december,
        ]),
      );
      expect(spread.rowCount).toBe(0);
    } finally {
      await withOwnerClient(client =>
        client.query(
          `UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = NULL WHERE id = $1`,
          [OWNER_ID],
        ),
      );
    }
  });
});
