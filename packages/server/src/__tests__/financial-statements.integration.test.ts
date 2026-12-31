import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import type { StatementsSettings } from '../modules/financial-statements/helpers/settings.helper.js';
import { FinancialStatementsProvider } from '../modules/financial-statements/providers/financial-statements.provider.js';
import { agentPlugins } from '../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import {
  accountId,
  ACCOUNT_KEYS,
  ACCOUNTS,
  FIRST_YEAR,
  LAST_YEAR,
  LEDGER_LINES,
  SORT_CODES,
  type AccountKey,
  type Posting,
} from './fixtures/financial-statements/example-software-books.js';
import {
  BALANCE_SHEET_NODES,
  BALANCE_SHEET_TEMPLATE,
  completedSettings,
  LINKED_BY_NAME,
  PROFIT_AND_LOSS_NODES,
  PROFIT_AND_LOSS_TEMPLATE,
  settingsOfYear,
} from './fixtures/financial-statements/example-software-statements.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The annual financial statements through the real application, on the books of a made-up small
 * software company: three years of ledger records, two dynamic report templates and the settings
 * its accountant would save. Every printed figure is compared with one worked out here, in plain
 * sums over the fixture's ledger lines, and with the sums the dynamic report screen reads.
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
                throw new Error(`${String(key)} is stubbed in the financial statements test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_ID = makeUUID('business', 'financial-statements-example-owner');
const USER_ID = makeUUID('user', 'financial-statements-example-user');
/** Belongs to another business only: outside the read scope of the company */
const OUTSIDER_ID = makeUUID('user', 'financial-statements-example-outsider');
const OUTSIDER_BUSINESS_ID = makeUUID('business', 'financial-statements-example-outsider-business');
/** An account that no template knows, for the test of an account that is left out */
const SUSPENSE_ID = makeUUID('financial-entity', 'financial-statements-example:suspense');
const SUSPENSE_CHARGE_ID = makeUUID('charge', 'financial-statements-example:suspense');
const FRACTIONS_CHARGE_ID = makeUUID('charge', 'financial-statements-example:fractions');
const ADVANCE_CHARGE_ID = makeUUID('charge', 'financial-statements-example:advance');

const COMPANY = 'Example Software Ltd';
const REGISTRATION_NUMBER = '514000009';
const YEAR = LAST_YEAR;

// ---------------------------------------------------------------------------------------------
// GraphQL
// ---------------------------------------------------------------------------------------------

const STATEMENTS_FIELDS = /* GraphQL */ `
      id
      version
      ownerId
      year
      status
      finalizedAt
      finalizeReason
      differsFromFinal
      differsFromFinalByRounding
      periodEnd
      priorPeriodEnd
      company {
        name
        registrationNumber
      }
      balanceSheetTemplateName
      profitAndLossTemplateName
      hasComparatives
      priorSource
      titles {
        document
        balanceSheet
        profitAndLoss
        notes
        contents
        note
        currency
      }
      contents {
        key
        title
      }
      balanceSheet {
        rows {
          ...StatementRow
        }
      }
      profitAndLoss {
        rows {
          ...StatementRow
        }
      }
      retainedEarnings {
        title
        dividendInBrackets
        rows {
          ...StatementRow
        }
      }
      notes {
        key
        number
        title
        blocks {
          __typename
          ... on FinancialStatementsTextBlock {
            paragraphs
          }
          ... on FinancialStatementsTableBlock {
            columns
            tableRows
            totalRow
            headerGroups {
              label
              span
            }
          }
          ... on FinancialStatementsBreakdownBlock {
            rows {
              ...StatementRow
            }
            total {
              ...StatementRow
            }
          }
        }
      }
      auditorReport {
        title
        paragraphs
        signerName
        signerTitle
        date
        signatureLine
      }
      approval {
        date
        signatories {
          name
          title
        }
      }
      footnotes {
        marker
        text
      }
      integralNotesLine
      checks {
        key
        status
        message
        details
      }
`;

const STATEMENT_ROW_FRAGMENT = /* GraphQL */ `
  fragment StatementRow on FinancialStatementsRow {
    key
    kind
    label
    noteNumber
    footnote
    current {
      exact
      shown
      text
    }
    prior {
      exact
      shown
      text
    }
  }
`;

const STATEMENTS = /* GraphQL */ `
  query FinancialStatementsIntegration(
    $year: Int!
    $ownerId: UUID
    $version: FinancialStatementsVersion
  ) {
    financialStatements(year: $year, ownerId: $ownerId, version: $version) {
      ${STATEMENTS_FIELDS}
    }
  }
  ${STATEMENT_ROW_FRAGMENT}
`;

const FINALIZE = /* GraphQL */ `
  mutation FinancialStatementsIntegrationFinalize($year: Int!, $ownerId: UUID, $reason: String) {
    finalizeFinancialStatements(year: $year, ownerId: $ownerId, reason: $reason) {
      ${STATEMENTS_FIELDS}
    }
  }
  ${STATEMENT_ROW_FRAGMENT}
`;

const SETTINGS_FIELDS = /* GraphQL */ `
  settings
  balanceSheetTemplateName
  profitAndLossTemplateName
`;

const INITIALIZE = /* GraphQL */ `
  mutation FinancialStatementsIntegrationInitialize($year: Int!, $ownerId: UUID) {
    initializeFinancialStatementsSettings(year: $year, ownerId: $ownerId) {
      ${SETTINGS_FIELDS}
    }
  }
`;

const READ_UPDATED_AT = /* GraphQL */ `
  query FinancialStatementsIntegrationUpdatedAt($year: Int!, $ownerId: UUID) {
    financialStatementsSettings(year: $year, ownerId: $ownerId) {
      id
      updatedAt
    }
  }
`;

const SAVE = /* GraphQL */ `
  mutation FinancialStatementsIntegrationSave(
    $year: Int!
    $ownerId: UUID
    $settings: String!
    $expectedUpdatedAt: DateTime
  ) {
    saveFinancialStatementsSettings(
      year: $year
      ownerId: $ownerId
      settings: $settings
      expectedUpdatedAt: $expectedUpdatedAt
    ) {
      ${SETTINGS_FIELDS}
    }
  }
`;

const INSERT_TEMPLATE = /* GraphQL */ `
  mutation FinancialStatementsIntegrationTemplate($name: String!, $template: String!) {
    insertDynamicReportTemplate(name: $name, template: $template) {
      id
    }
  }
`;

const LOCK_FINAL_TEMPLATE = /* GraphQL */ `
  mutation FinancialStatementsIntegrationFinalTemplate($input: SetAnnualAuditStep09StatusInput!) {
    setAnnualAuditStep09Status(input: $input) {
      id
    }
  }
`;

/** The query of the dynamic report screen, with the filters it sends. */
const SCREEN_SUMS = /* GraphQL */ `
  query FinancialStatementsIntegrationScreen($filters: BusinessTransactionsFilter) {
    businessTransactionsSumFromLedgerRecords(filters: $filters) {
      __typename
      ... on BusinessTransactionsSumFromLedgerRecordsSuccessfulResult {
        businessTransactionsSum {
          business {
            id
          }
          total {
            raw
          }
        }
      }
    }
  }
`;

type Figure = { exact: number; shown: number; text: string };
type Row = {
  key: string;
  kind: 'HEADING' | 'ITEM' | 'SUBTOTAL' | 'TOTAL' | 'NOTE_ROW';
  label: string;
  noteNumber: number | null;
  footnote: string | null;
  current: Figure | null;
  prior: Figure | null;
};
type Block =
  | { __typename: 'FinancialStatementsTextBlock'; paragraphs: string[] }
  | {
      __typename: 'FinancialStatementsTableBlock';
      columns: string[];
      tableRows: string[][];
      totalRow: boolean;
      headerGroups: { label: string; span: number }[];
    }
  | { __typename: 'FinancialStatementsBreakdownBlock'; rows: Row[]; total: Row };
type Statements = {
  id: string;
  version: number;
  ownerId: string;
  year: number;
  status: string;
  finalizedAt: string | null;
  finalizeReason: string | null;
  differsFromFinal: boolean | null;
  differsFromFinalByRounding: boolean | null;
  periodEnd: string;
  priorPeriodEnd: string;
  company: { name: string; registrationNumber: string | null };
  balanceSheetTemplateName: string | null;
  profitAndLossTemplateName: string | null;
  hasComparatives: boolean;
  priorSource: string;
  titles: Record<string, string>;
  contents: { key: string; title: string }[];
  balanceSheet: { rows: Row[] };
  profitAndLoss: { rows: Row[] };
  retainedEarnings: { title: string; dividendInBrackets: boolean; rows: Row[] } | null;
  notes: { key: string; number: number; title: string; blocks: Block[] }[];
  auditorReport: {
    title: string;
    paragraphs: string[];
    signerName: string;
    signerTitle: string;
    date: string | null;
    signatureLine: boolean;
  } | null;
  approval: { date: string | null; signatories: { name: string; title: string }[] };
  footnotes: { marker: string; text: string }[];
  integralNotesLine: string | null;
  checks: { key: string; status: string; message: string; details: string[] }[];
};
type SettingsInfo = {
  settings: string | null;
  balanceSheetTemplateName: string | null;
  profitAndLossTemplateName: string | null;
};

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
  extensions?: {
    transaction?: { mode: string; committed: boolean };
    confirmation?: { token: string; header: string; fields: string[] };
  };
};

type Yoga = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
let db: TestDatabase;
let yoga: Yoga;
let outsiderYoga: Yoga;
/** The owner's requests as the server takes them from an AI agent, with the agent rules on */
let agentYoga: Yoga;

async function executeRaw<T>(
  query: string,
  variables: Record<string, unknown>,
  app: Yoga = yoga,
  headers: Record<string, string> = {},
) {
  const response = await app.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function execute<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const json = await executeRaw<T>(query, variables);
  expect(json.errors).toBeUndefined();
  return json.data!;
}

const readStatements = (
  year: number,
  app: Yoga = yoga,
  ownerId: string | null = OWNER_ID,
  version: 'DRAFT' | 'FINAL' | null = null,
) =>
  executeRaw<{ financialStatements: Statements | null }>(
    STATEMENTS,
    { year, ownerId, version },
    app,
  );

/** The finalized copy of a year; null when it is not finalized. */
async function finalOf(year: number): Promise<Statements | null> {
  const { data, errors } = await readStatements(year, yoga, OWNER_ID, 'FINAL');
  expect(errors).toBeUndefined();
  return data!.financialStatements;
}

const finalize = (
  year: number,
  reason: string | null = null,
  app: Yoga = yoga,
  headers: Record<string, string> = {},
) =>
  executeRaw<{ finalizeFinancialStatements: Statements }>(
    FINALIZE,
    { year, ownerId: OWNER_ID, reason },
    app,
    headers,
  );

async function statementsOf(year: number): Promise<Statements> {
  const { data, errors } = await readStatements(year);
  expect(errors).toBeUndefined();
  expect(data?.financialStatements).not.toBeNull();
  return data!.financialStatements!;
}

async function saveSettings(year: number, settings: StatementsSettings): Promise<SettingsInfo> {
  const { financialStatementsSettings: stored } = await execute<{
    financialStatementsSettings: { updatedAt: string | null };
  }>(READ_UPDATED_AT, { year, ownerId: OWNER_ID });
  const data = await execute<{ saveFinancialStatementsSettings: SettingsInfo }>(SAVE, {
    year,
    ownerId: OWNER_ID,
    settings: JSON.stringify(settings),
    expectedUpdatedAt: stored.updatedAt,
  });
  return data.saveFinancialStatementsSettings;
}

// ---------------------------------------------------------------------------------------------
// The company in the database
// ---------------------------------------------------------------------------------------------

async function withOwnerClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [OWNER_ID]);
    return await fn(client);
  } finally {
    client.release();
  }
}

async function removeCompany() {
  const owners = [OWNER_ID, OUTSIDER_BUSINESS_ID];
  await withOwnerClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = ANY($1)`, [
      owners,
    ]);
    for (const table of [
      'financial_statements_replaced_finals',
      'financial_statements',
      'annual_audit_step_status',
      'dynamic_report_templates',
      'ledger_records',
      'charges',
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [owners]);
    }
    await client.query(
      `DELETE FROM ${qualifyTable('business_users')} WHERE business_id = ANY($1) OR user_id = ANY($2)`,
      [owners, [USER_ID, OUTSIDER_ID]],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
      owners,
    ]);
    // the accounts, then the two businesses themselves
    await client.query(`DELETE FROM ${qualifyTable('tax_categories')} WHERE owner_id = ANY($1)`, [
      owners,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('businesses')} WHERE owner_id = ANY($1) AND id <> ALL($1)`,
      [owners],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('financial_entities')} WHERE owner_id = ANY($1) AND id <> ALL($1)`,
      [owners],
    );
    await client.query(`DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = ANY($1)`, [
      owners,
    ]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [owners],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [owners]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      owners,
    ]);
  });
}

async function createBusiness(client: PoolClient, businessId: string, name: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [businessId, name],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id, vat_number, address, city)
     VALUES ($1, 'ISR', $1, $2, '1 Example St', 'Exampleville')`,
    [businessId, REGISTRATION_NUMBER],
  );
  await client.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
    [businessId],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id, tax_assessing_office)
     VALUES ($1, $1, 'Example office')`,
    [businessId],
  );
  await copyAdminContext(client, SEEDED_ADMIN_ID, businessId);
}

/** The amount of a side as the ledger stores it; null for a side the record does not have. */
const amountOf = (side: Posting | undefined): string | null => side?.amount.toFixed(2) ?? null;
const foreignOf = (side: Posting | undefined): string | null => side?.foreign?.toFixed(2) ?? null;
const entityOf = (side: Posting | undefined): string | null =>
  side ? accountId(side.account) : null;

/** The chart of accounts and every ledger record, each record under a charge of its own. */
async function createBooks(client: PoolClient) {
  await client.query(
    `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id)
     SELECT key, name, $3 FROM unnest($1::int[], $2::text[]) AS code (key, name)`,
    [SORT_CODES.map(([key]) => key), SORT_CODES.map(([, name]) => name), OWNER_ID],
  );
  const accounts = ACCOUNT_KEYS.map(key => ({ id: accountId(key), ...ACCOUNTS[key] }));
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code)
     SELECT id, name, type, $5, sort_code
     FROM unnest($1::uuid[], $2::text[], $3::text[], $4::int[]) AS account (id, name, type, sort_code)`,
    [
      accounts.map(({ id }) => id),
      accounts.map(({ name }) => name),
      accounts.map(({ type }) => type),
      accounts.map(({ sortCode }) => sortCode),
      OWNER_ID,
    ],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id)
     SELECT id, $2 FROM unnest($1::uuid[]) AS category (id)`,
    [accounts.filter(({ type }) => type === 'tax_category').map(({ id }) => id), OWNER_ID],
  );
  const businesses = accounts.filter(({ type }) => type === 'business');
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, owner_id, country)
     SELECT id, $3, country FROM unnest($1::uuid[], $2::text[]) AS business (id, country)`,
    [businesses.map(({ id }) => id), businesses.map(({ country }) => country), OWNER_ID],
  );

  const charges = LEDGER_LINES.map((_, index) =>
    makeUUID('charge', `financial-statements-example:${index}`),
  );
  await client.query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description)
     SELECT id, $3, description FROM unnest($1::uuid[], $2::text[]) AS charge (id, description)`,
    [charges, LEDGER_LINES.map(({ description }) => description), OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('ledger_records')}
       (owner_id, charge_id, currency, invoice_date, value_date, description,
        debit_entity1, debit_local_amount1, debit_foreign_amount1,
        debit_entity2, debit_local_amount2, debit_foreign_amount2,
        credit_entity1, credit_local_amount1, credit_foreign_amount1,
        credit_entity2, credit_local_amount2, credit_foreign_amount2)
     SELECT $1, charge_id, currency::${qualifyTable('currency')}, record_date, record_date, description,
            debit1, debit_amount1, debit_foreign1, debit2, debit_amount2, debit_foreign2,
            credit1, credit_amount1, credit_foreign1, credit2, credit_amount2, credit_foreign2
     FROM unnest(
       $2::uuid[], $3::text[], $4::date[], $5::text[],
       $6::uuid[], $7::numeric[], $8::numeric[], $9::uuid[], $10::numeric[], $11::numeric[],
       $12::uuid[], $13::numeric[], $14::numeric[], $15::uuid[], $16::numeric[], $17::numeric[]
     ) AS record (
       charge_id, currency, record_date, description,
       debit1, debit_amount1, debit_foreign1, debit2, debit_amount2, debit_foreign2,
       credit1, credit_amount1, credit_foreign1, credit2, credit_amount2, credit_foreign2
     )`,
    [
      OWNER_ID,
      charges,
      LEDGER_LINES.map(({ currency }) => currency),
      LEDGER_LINES.map(({ date }) => date),
      LEDGER_LINES.map(({ description }) => description),
      ...(['debit', 'credit'] as const).flatMap(side =>
        [0, 1].flatMap(slot => [
          LEDGER_LINES.map(line => entityOf(line[side][slot])),
          LEDGER_LINES.map(line => amountOf(line[side][slot])),
          LEDGER_LINES.map(line => foreignOf(line[side][slot])),
        ]),
      ),
    ],
  );
}

async function createCompany() {
  await removeCompany();
  await withOwnerClient(async client => {
    await createBusiness(client, OWNER_ID, COMPANY);
    await createBusiness(client, OUTSIDER_BUSINESS_ID, 'Example Outsider Ltd');
    for (const [userId, businessId] of [
      [USER_ID, OWNER_ID],
      [OUTSIDER_ID, OUTSIDER_BUSINESS_ID],
    ]) {
      await ensureUserAccount(client, userId);
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, 'business_owner')`,
        [userId, businessId],
      );
    }
    await createBooks(client);
  });
}

/** The two templates, locked as the final ones of the last year (annual audit step 9). */
async function createTemplates() {
  for (const [name, nodes, reportType] of [
    [BALANCE_SHEET_TEMPLATE, BALANCE_SHEET_NODES, 'BALANCE_SHEET'],
    [PROFIT_AND_LOSS_TEMPLATE, PROFIT_AND_LOSS_NODES, 'PROFIT_AND_LOSS'],
  ] as const) {
    await execute(INSERT_TEMPLATE, { name, template: JSON.stringify(nodes) });
    await execute(LOCK_FINAL_TEMPLATE, {
      input: { ownerId: OWNER_ID, year: YEAR, templateName: name, reportType },
    });
  }
}

// ---------------------------------------------------------------------------------------------
// The statements, worked out here
// ---------------------------------------------------------------------------------------------

/** Where the sums of the accounts come from: in agorot, a debit positive. */
type Sums = {
  /** What the account stands at when the year ends */
  balance: (account: AccountKey, year: number) => number;
  /** What was added to the account during the year */
  movement: (account: AccountKey, year: number) => number;
};

const agorot = (shekels: number): number => Math.round(shekels * 100);

/** Debits less credits of an account in the fixture's ledger lines between two dates. */
function debitsLessCredits(account: AccountKey, from: string, to: string): number {
  let total = 0;
  for (const line of LEDGER_LINES) {
    if (line.date < from || line.date > to) {
      continue;
    }
    for (const side of line.debit) {
      if (side.account === account) total += agorot(side.amount);
    }
    for (const side of line.credit) {
      if (side.account === account) total -= agorot(side.amount);
    }
  }
  return total;
}

const BOOKS: Sums = {
  balance: (account, year) => debitsLessCredits(account, '0000-00-00', `${year}-12-31`),
  movement: (account, year) => debitsLessCredits(account, `${year}-01-01`, `${year}-12-31`),
};

/**
 * The same sums as the dynamic report screen reads them: its balance sheet runs from 1900-01-01 to
 * the end of the year, its profit and loss over the year. The totals are credit less debit.
 */
async function screenSums(years: number[]): Promise<Sums> {
  const read = async (fromDate: string, toDate: string): Promise<Map<string, number>> => {
    const data = await execute<{
      businessTransactionsSumFromLedgerRecords: {
        __typename: string;
        businessTransactionsSum?: { business: { id: string }; total: { raw: number } }[];
      };
    }>(SCREEN_SUMS, { filters: { fromDate, toDate, ownerIds: [OWNER_ID] } });
    const result = data.businessTransactionsSumFromLedgerRecords;
    expect(result.__typename).toBe('BusinessTransactionsSumFromLedgerRecordsSuccessfulResult');
    return new Map(
      result.businessTransactionsSum!.map(sum => [sum.business.id, 0 - agorot(sum.total.raw)]),
    );
  };
  const balances = new Map<number, Map<string, number>>();
  const movements = new Map<number, Map<string, number>>();
  for (const year of years) {
    balances.set(year, await read('1900-01-01', `${year}-12-31`));
    movements.set(year, await read(`${year}-01-01`, `${year}-12-31`));
  }
  return {
    balance: (account, year) => balances.get(year)!.get(accountId(account)) ?? 0,
    movement: (account, year) => movements.get(year)!.get(accountId(account)) ?? 0,
  };
}

type Amount = (year: number) => number;
type Line = {
  key: string;
  kind: Row['kind'];
  label: string;
  /** The label when the current year's figure is negative */
  negativeLabel?: string;
  /** None for a heading */
  amount?: Amount;
  /** The key of the note the row points at */
  note?: string;
  /** Printed even with no amount in either year */
  always?: boolean;
};

const SUPPLIERS = ACCOUNT_KEYS.filter(key => key.startsWith('supplier'));
const DIVIDENDS: AccountKey[] = ['dividendInterim', 'dividendFinal'];
const INCOME: AccountKey[] = [
  'revenueSubscriptionsIsrael',
  'revenueServicesIsrael',
  'revenueSubscriptionsExport',
  'revenueServicesExport',
];
const FINANCE: AccountKey[] = ['bankFees', 'exchangeDifferences', 'interestIncome'];

/** The numbers of the notes that print: the digital assets note does not, and takes none. */
const NOTE_NUMBERS: Record<string, number> = {
  general: 1,
  accountingPolicies: 2,
  debtors: 3,
  creditors: 4,
  researchAndDevelopment: 5,
  generalAndAdministrative: 6,
  shareCapital: 7,
  incomeTax: 8,
};

/**
 * The layout of the statements with the accounts of every line, written out by hand: which
 * accounts a line adds up does not come from the templates here.
 */
function layout(sums: Sums) {
  const total = (amounts: number[]) => amounts.reduce((sum, amount) => sum + amount, 0);
  /** A line of assets or expenses: debits are positive. */
  const assets =
    (...accounts: AccountKey[]): Amount =>
    year =>
      total(accounts.map(account => sums.balance(account, year)));
  /** A line of liabilities or equity: credits are positive. */
  const liabilities =
    (...accounts: AccountKey[]): Amount =>
    year =>
      -assets(...accounts)(year);
  const expenses =
    (...accounts: AccountKey[]): Amount =>
    year =>
      total(accounts.map(account => sums.movement(account, year)));
  const income =
    (...accounts: AccountKey[]): Amount =>
    year =>
      -expenses(...accounts)(year);
  const plus =
    (...amounts: Amount[]): Amount =>
    year =>
      total(amounts.map(amount => amount(year)));
  const less =
    (from: Amount, ...amounts: Amount[]): Amount =>
    year =>
      from(year) - plus(...amounts)(year);
  const noteRows = (itemKey: string, rows: [name: string, label: string, amount: Amount][]) =>
    rows.map(
      ([name, label, amount]): Line => ({
        key: `${itemKey}.${name}`,
        kind: 'NOTE_ROW',
        label,
        amount,
      }),
    );
  const amountsOf = (lines: Line[]) => plus(...lines.map(line => line.amount!));

  // A supplier that was paid ahead is a debtor that year; one that is owed is a creditor.
  const supplierAdvances: Amount = year =>
    total(SUPPLIERS.map(supplier => Math.max(sums.balance(supplier, year), 0)));
  const suppliersOwed: Amount = year =>
    total(SUPPLIERS.map(supplier => Math.max(-sums.balance(supplier, year), 0)));

  const debtors = noteRows('debtors', [
    ['incomeReceivable', 'הכנסות לקבל', assets('incomeReceivable')],
    ['government', 'מוסדות ממשלתיים', assets('withholdingTaxReceivable')],
    ['supplierAdvances', 'מקדמות לספקים', supplierAdvances],
    ['prepaidExpenses', 'הוצאות מראש', assets('prepaidExpenses')],
  ]);
  const creditors = noteRows('creditors', [
    [
      'employees',
      'עובדים ומוסדות בגין שכר',
      liabilities(
        'salariesPayable',
        'payrollTaxWithheld',
        'nationalInsurance',
        'pensionEvergreen',
        'pensionSummit',
        'trainingFundHorizon',
      ),
    ],
    ['vacationProvision', 'הפרשה לחופשה והבראה', liabilities('vacationProvision', 'recoveryProvision')],
    ['accruedExpenses', 'הוצאות לשלם', liabilities('accruedExpenses', 'accruedAudit')],
    ['deferredIncome', 'הכנסות מראש', liabilities('deferredIncome')],
    ['government', 'מוסדות ממשלתיים', liabilities('vat', 'incomeTaxAuthority', 'dividendTaxWithheld')],
    ['shareholders', 'בעלי מניות', liabilities('shareholderDana', 'shareholderNoam', 'dividendPayable')],
  ]);
  const research = noteRows('researchAndDevelopment', [
    ['salaries', 'משכורות ונלוות לשכר', expenses('developerSalaries', 'developerBenefits')],
    ['computing', 'תוכנה וכלי פיתוח', expenses('developerTools')],
    ['travelAbroad', 'נסיעות לחו"ל', expenses('conferenceTravel')],
    ['depreciation', 'פחת', expenses('developmentDepreciation')],
    ['subcontractors', 'קבלני משנה', expenses('subcontractors')],
  ]);
  const general = noteRows('generalAndAdministrative', [
    ['rent', 'שכר דירה', expenses('rent')],
    ['officeMaintenance', 'אחזקת משרד', expenses('officeMaintenance')],
    ['professionalServices', 'שירותים מקצועיים', expenses('accountingFees', 'legalFees')],
    ['marketing', 'שיווק', expenses('marketing')],
    ['insurance', 'ביטוחים', expenses('insurance')],
    ['travelAbroad', 'נסיעות לחו"ל', expenses('managementTravel')],
    ['taxesAndFees', 'מיסים ואגרות', expenses('feesAndTaxes')],
    ['depreciation', 'פחת', expenses('furnitureDepreciationExpense')],
    ['other', 'משרדיות ותקשורת', expenses('officeSupplies', 'communications')],
  ]);

  // The profit and loss
  const revenues = income(...INCOME);
  const costOfRevenues = expenses('hosting');
  const grossProfit = less(revenues, costOfRevenues);
  const operatingProfit = less(grossProfit, amountsOf(research), amountsOf(general));
  const financeIncome = income(...FINANCE);
  const profitBeforeTax = plus(operatingProfit, financeIncome);
  const incomeTax = expenses('incomeTaxExpense');
  const netProfit = less(profitBeforeTax, incomeTax);
  const dividend = expenses(...DIVIDENDS);
  // The books are never closed: retained earnings are every year's result so far, less dividends.
  const retainedEarnings: Amount = year => {
    let retained = 0;
    for (let each = FIRST_YEAR; each <= year; each++) {
      retained += netProfit(each) - dividend(each);
    }
    return retained;
  };

  // The balance sheet
  const cash = assets('bankIls', 'bankUsd', 'bankEur');
  const deposits = assets('deposit');
  const customers = assets(
    'customerOrchard',
    'customerHarbor',
    'customerLantern',
    'customerMaple',
    'customerBluefin',
    'customerAlpine',
  );
  const currentAssets = plus(cash, deposits, customers, amountsOf(debtors));
  const intangibleAssets = assets('softwareLicenseCost', 'softwareLicenseAmortization');
  const fixedAssets = assets(
    'computersCost',
    'furnitureCost',
    'computersDepreciation',
    'furnitureDepreciation',
  );
  const nonCurrentAssets = plus(intangibleAssets, fixedAssets);
  const currentLiabilities = plus(suppliersOwed, amountsOf(creditors));
  const shareCapital = liabilities('shareCapital', 'sharePremium');
  const equity = plus(shareCapital, retainedEarnings);

  const heading = (key: string, label: string): Line => ({ key, kind: 'HEADING', label });
  const item = (key: string, label: string, amount: Amount, more: Partial<Line> = {}): Line => ({
    key,
    kind: 'ITEM',
    label,
    amount,
    ...more,
  });
  const sum = (
    kind: 'SUBTOTAL' | 'TOTAL',
    key: string,
    label: string,
    amount: Amount,
    negativeLabel?: string,
  ): Line => ({ key, kind, label, amount, negativeLabel });

  return {
    balanceSheet: [
      heading('currentAssetsHeading', 'נכסים שוטפים'),
      item('cash', 'מזומנים ושווי מזומנים', cash),
      item('fxDeposits', 'פקדונות בבנקים', deposits),
      item('customers', 'לקוחות', customers),
      item('debtors', 'חייבים ויתרות חובה', amountsOf(debtors), { note: 'debtors' }),
      sum('SUBTOTAL', 'currentAssets', 'סה"כ נכסים שוטפים', currentAssets),
      // lines of their own, in no subtotal: each is counted in the total
      item('intangibleAssets', 'נכסים בלתי מוחשיים, נטו', intangibleAssets),
      item('fixedAssets', 'רכוש קבוע, נטו', fixedAssets),
      sum('TOTAL', 'totalAssets', 'סה"כ נכסים', plus(currentAssets, nonCurrentAssets)),
      heading('currentLiabilitiesHeading', 'התחייבויות שוטפות'),
      item('suppliers', 'ספקים ונותני שירותים', suppliersOwed),
      item('creditors', 'זכאים ויתרות זכות', amountsOf(creditors), { note: 'creditors' }),
      sum('SUBTOTAL', 'currentLiabilities', 'סה"כ התחייבויות שוטפות', currentLiabilities),
      heading('equityHeading', 'הון'),
      item('shareCapital', 'הון מניות', shareCapital, { note: 'shareCapital', always: true }),
      item('retainedEarnings', 'יתרת עודפים', retainedEarnings, { negativeLabel: 'יתרת הפסד' }),
      sum('SUBTOTAL', 'equity', 'סה"כ הון', equity),
      sum(
        'TOTAL',
        'totalLiabilitiesAndEquity',
        'סה"כ התחייבויות והון',
        plus(currentLiabilities, equity),
      ),
    ],
    profitAndLoss: [
      item('revenues', 'הכנסות', revenues),
      item('operatingExpenses', 'הוצאות תפעול', costOfRevenues),
      sum('SUBTOTAL', 'grossProfit', 'רווח גולמי', grossProfit, 'הפסד גולמי'),
      item('researchAndDevelopment', 'הוצאות מחקר ופיתוח', amountsOf(research), {
        note: 'researchAndDevelopment',
      }),
      item('generalAndAdministrative', 'הוצאות הנהלה וכלליות', amountsOf(general), {
        note: 'generalAndAdministrative',
      }),
      sum('SUBTOTAL', 'operatingProfit', 'רווח הפעלה', operatingProfit, 'הפסד הפעלה'),
      item('financeIncome', 'הכנסות (הוצאות) מימון, נטו', financeIncome),
      sum(
        'SUBTOTAL',
        'profitBeforeTax',
        'רווח לפני מיסים על הכנסה',
        profitBeforeTax,
        'הפסד לפני מיסים על הכנסה',
      ),
      item('incomeTax', 'מיסים על הכנסה', incomeTax, {
        note: 'incomeTax',
        negativeLabel: 'הטבת מס',
      }),
      sum('TOTAL', 'netProfit', 'רווח נקי השנה', netProfit, 'הפסד השנה'),
    ],
    retainedEarnings: [
      // the opening balance and the year's result print whatever they are
      item(
        'retainedEarningsMovement.opening',
        'יתרת עודפים ליום 1 בינואר',
        year => retainedEarnings(year - 1),
        { always: true },
      ),
      item('retainedEarningsMovement.profit', 'רווח נקי לשנה', netProfit, {
        negativeLabel: 'הפסד לשנה',
        always: true,
      }),
      // a deduction: it prints in brackets
      item('retainedEarningsMovement.dividend', 'דיבידנד שחולק בשנה', year => -dividend(year)),
      sum(
        'TOTAL',
        'retainedEarningsMovement.closing',
        'יתרת עודפים ליום 31 בדצמבר',
        retainedEarnings,
      ),
    ] as Line[],
    breakdowns: { debtors, creditors, researchAndDevelopment: research, generalAndAdministrative: general },
    amounts: { netProfit, retainedEarnings, cash, incomeTax, dividend },
  };
}

/** A figure as the statements print it: whole shekels, half away from zero, brackets, a dash. */
function figure(amount: number): Figure {
  const whole = Math.sign(amount) * Math.round(Math.abs(amount) / 100);
  const digits = Math.abs(whole).toLocaleString('en-US');
  return {
    // never a negative zero
    exact: amount === 0 ? 0 : amount / 100,
    shown: whole === 0 ? 0 : whole,
    text: whole === 0 ? '-' : whole < 0 ? `(${digits})` : digits,
  };
}

/** The lines as rows of the statements of a year, with the prior year beside it when it prints. */
function rowsOf(lines: Line[], year: number, hasPrior: boolean): Row[] {
  return lines.flatMap((line): Row[] => {
    const current = line.amount ? figure(line.amount(year)) : null;
    const prior = line.amount && hasPrior ? figure(line.amount(year - 1)) : null;
    const isSum = line.kind === 'SUBTOTAL' || line.kind === 'TOTAL';
    // An item or a note row with nothing to show in any printed year is left out.
    if (current && !isSum && !line.always && current.shown === 0 && !prior?.shown) {
      return [];
    }
    return [
      {
        key: line.key,
        kind: line.kind,
        label: current && current.shown < 0 && line.negativeLabel ? line.negativeLabel : line.label,
        noteNumber: line.note ? NOTE_NUMBERS[line.note]! : null,
        footnote: null,
        current,
        prior,
      },
    ];
  });
}

/** A breakdown of an item in its note: its note rows, and the item again as their total. */
function breakdownOf(
  lines: Line[],
  itemKey: string,
  year: number,
  hasPrior: boolean,
): Extract<Block, { __typename: 'FinancialStatementsBreakdownBlock' }> {
  const [total] = rowsOf(
    [
      {
        key: itemKey,
        kind: 'TOTAL',
        label: 'סה"כ',
        amount: each => lines.reduce((sum, line) => sum + line.amount!(each), 0),
      },
    ],
    year,
    hasPrior,
  );
  return {
    __typename: 'FinancialStatementsBreakdownBlock',
    rows: rowsOf(lines, year, hasPrior),
    total: total!,
  };
}

const longDate = (year: number, monthAndDay: '31 בדצמבר' | '31 במרץ') => `${monthAndDay} ${year}`;

/** The notes of a year, with the texts of the fixture's settings filled in by hand. */
function notesOf(sums: Sums, year: number, hasPrior: boolean): Statements['notes'] {
  const { breakdowns } = layout(sums);
  const text = (...paragraphs: string[]): Block => ({
    __typename: 'FinancialStatementsTextBlock',
    paragraphs,
  });
  const note = (key: string, title: string, blocks: Block[]) => ({
    key,
    number: NOTE_NUMBERS[key]!,
    title,
    blocks,
  });
  return [
    note('general', 'כללי', [
      text(
        `${COMPANY} (להלן - "החברה") התאגדה בישראל בחודש ינואר 2023 ועוסקת בפיתוח תוכנה ובמתן שירותי תוכנה ללקוחות בארץ ובחו"ל.`,
        `הדוחות הכספיים ליום ${longDate(year, '31 בדצמבר')} אושרו על ידי דירקטוריון החברה ביום ${longDate(year + 1, '31 במרץ')}.`,
      ),
    ]),
    note('accountingPolicies', 'עיקרי המדיניות החשבונאית', [
      text(
        `הדוחות הכספיים ערוכים על בסיס העלות ההיסטורית, בהתאם לכללי חשבונאות מקובלים בישראל.\nמספרי ההשוואה מתייחסים לשנה שהסתיימה ביום ${longDate(year - 1, '31 בדצמבר')}.`,
        'הרכוש הקבוע מוצג לפי העלות בניכוי פחת שנצבר. הפחת מחושב בשיטת הקו הישר, בשיעורים שנתיים שווים:',
      ),
      {
        __typename: 'FinancialStatementsTableBlock',
        columns: ['סוג הנכס', 'שיעור פחת'],
        tableRows: [
          ['מחשבים וציוד היקפי', '33%'],
          ['ריהוט וציוד משרדי', '7%'],
          ['רישיונות תוכנה', '33%'],
        ],
        totalRow: false,
        headerGroups: [],
      },
    ]),
    note('debtors', 'חייבים ויתרות חובה', [
      breakdownOf(breakdowns.debtors, 'debtors', year, hasPrior),
    ]),
    note('creditors', 'זכאים ויתרות זכות', [
      breakdownOf(breakdowns.creditors, 'creditors', year, hasPrior),
    ]),
    note('researchAndDevelopment', 'הוצאות מחקר ופיתוח', [
      breakdownOf(breakdowns.researchAndDevelopment, 'researchAndDevelopment', year, hasPrior),
    ]),
    note('generalAndAdministrative', 'הוצאות הנהלה וכלליות', [
      breakdownOf(breakdowns.generalAndAdministrative, 'generalAndAdministrative', year, hasPrior),
    ]),
    note('shareCapital', 'הון מניות', [
      {
        __typename: 'FinancialStatementsTableBlock',
        columns: ['', 'רשום', 'מונפק ונפרע'],
        tableRows: [['מניות רגילות בנות 0.01 ש"ח ע.נ. כל אחת', '1,000,000', '10,000']],
        totalRow: false,
        headerGroups: [],
      },
    ]),
    note('incomeTax', 'מיסים על הכנסה', [
      text(
        `שיעור מס החברות שחל על החברה בשנת ${year} ובשנת ${year - 1} הוא 23%.`,
        'לחברה טרם הוצאו שומות מס סופיות.',
      ),
    ]),
  ];
}

/** Everything of the statements of a year that is figures and notes, from the given sums. */
function documentOf(sums: Sums, year: number, hasPrior: boolean) {
  const lines = layout(sums);
  return {
    balanceSheet: { rows: rowsOf(lines.balanceSheet, year, hasPrior) },
    profitAndLoss: { rows: rowsOf(lines.profitAndLoss, year, hasPrior) },
    retainedEarnings: {
      title: 'תנועה ביתרת העודפים',
      dividendInBrackets: true,
      rows: rowsOf(lines.retainedEarnings, year, hasPrior),
    },
    notes: notesOf(sums, year, hasPrior),
  };
}

/**
 * A part of the document with every figure rounded on its own, to compare with what is worked out
 * here amount by amount. The statements round the figures of a column together, so that every
 * printed total is the sum of its printed rows (`docs/financial-statements/spec.md`, "Rounding"),
 * and that can print the other whole shekel beside an amount. Each figure is first held to its
 * amount, less than a shekel away from it; that the printed figures add up is the `shown-sums`
 * check, which `expectChecksPass` holds to PASS.
 */
function eachOnItsOwn<T>(part: T): T {
  if (Array.isArray(part)) {
    return part.map(eachOnItsOwn) as T;
  }
  if (part === null || typeof part !== 'object') {
    return part;
  }
  const { exact, shown, text } = part as Partial<Figure>;
  if (typeof exact === 'number' && typeof shown === 'number' && typeof text === 'string') {
    expect(Math.abs(shown - exact)).toBeLessThan(1);
    return figure(Math.round(exact * 100)) as T;
  }
  return Object.fromEntries(
    Object.entries(part).map(([key, value]) => [key, eachOnItsOwn(value)]),
  ) as T;
}

const printed = (rows: Row[]): [string, string | null, string | null][] =>
  rows.map(row => [row.label, row.current?.text ?? null, row.prior?.text ?? null]);

const rowOf = (rows: Row[], key: string): Row => {
  const row = rows.find(candidate => candidate.key === key);
  if (!row) {
    throw new Error(`The row "${key}" is not printed`);
  }
  return row;
};

const statuses = (statements: Statements): Record<string, string> =>
  Object.fromEntries(statements.checks.map(check => [check.key, check.status]));

const checkOf = (statements: Statements, key: string) =>
  statements.checks.find(check => check.key === key)!;

/**
 * Every check of the year's own books passes, the one that adds up the printed figures included.
 * The check of the prior year fails for as long as that year has figures and is not finalized.
 */
function expectChecksPass(statements: Statements, priorYear: 'PASS' | 'FAIL') {
  const { 'shown-sums': shownSums, ...others } = statuses(statements);
  // The general note says when the company was founded: a year typed by hand, which is listed in
  // the statements of any other year.
  const namesAnotherYear = statements.year !== FIRST_YEAR;
  expect(others).toEqual({
    links: 'PASS',
    'all-placed': 'PASS',
    'balance-sheet-equal': 'PASS',
    'retained-earnings': 'PASS',
    'opening-retained-earnings': 'PASS',
    'profit-equals-ledger': 'PASS',
    'note-totals': 'PASS',
    'prior-year': priorYear,
    'notes-reviewed': namesAnotherYear ? 'INFO' : 'PASS',
  });
  expect(shownSums).toBe('PASS');
  for (const check of statements.checks.filter(({ key }) => key !== 'shown-sums')) {
    expect(check.details).toEqual(
      check.key === 'notes-reviewed' && namesAnotherYear
        ? [`The note "כללי" names ${FIRST_YEAR}, typed by hand.`]
        : [],
    );
  }
}

/** The settings of a year, as its accountant completes them; the last year's are saved first. */
let completed: StatementsSettings;

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await createCompany();

  const { application, transformedSchema } = await createGraphQLApp(env, db.getPool());
  const yogaFor = (userId: string) =>
    createYoga({
      maskedErrors: false,
      logging: false,
      plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
      context: () => ({
        env,
        pool: db.getPool(),
        rawAuth: { authType: 'devBypass', token: userId },
      }),
    });
  yoga = yogaFor(USER_ID);
  outsiderYoga = yogaFor(OUTSIDER_ID);
  agentYoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [
      dbCleanupPlugin(),
      // the same order as the server: the agent rules before the modules plugin
      ...agentPlugins(transformedSchema, { confirmationSecret: 'financial-statements-test-secret' }),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: () => ({
      env,
      pool: db.getPool(),
      rawAuth: { authType: 'devBypass', token: USER_ID },
    }),
  });
  await createTemplates();
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeCompany();
});

describe('the fixture', () => {
  it('is three years of balanced ledger records over a full chart of accounts', () => {
    expect(ACCOUNT_KEYS.length).toBeGreaterThanOrEqual(50);
    expect(LEDGER_LINES.length).toBeGreaterThanOrEqual(300);
    expect(new Set(LEDGER_LINES.map(line => line.date.slice(0, 4)))).toEqual(
      new Set(['2023', '2024', '2025']),
    );
    for (const line of LEDGER_LINES) {
      const side = (postings: Posting[]) =>
        postings.reduce((sum, posting) => sum + agorot(posting.amount), 0);
      expect(line.debit.length).toBeGreaterThan(0);
      expect(line.debit.length).toBeLessThanOrEqual(2);
      expect(line.credit.length).toBeLessThanOrEqual(2);
      expect(side(line.debit), line.description).toBe(side(line.credit));
    }
    expect(LEDGER_LINES.some(line => line.currency === 'USD')).toBe(true);
    expect(LEDGER_LINES.some(line => line.currency === 'EUR')).toBe(true);
    // the income and expense accounts are never closed
    expect(BOOKS.balance('developerSalaries', 2025)).toBe(
      BOOKS.movement('developerSalaries', 2023) +
        BOOKS.movement('developerSalaries', 2024) +
        BOOKS.movement('developerSalaries', 2025),
    );
  });

  it('has suppliers on both sides of the balance sheet, one of them on a different side each year', () => {
    const paidAhead = (year: number) =>
      SUPPLIERS.filter(supplier => BOOKS.balance(supplier, year) > 0);
    expect(paidAhead(2025)).toEqual(['supplierCompass', 'supplierQuill']);
    expect(paidAhead(2024)).toEqual(['supplierPixelForge']);
    expect(BOOKS.balance('supplierPixelForge', 2025)).toBeLessThan(0);
    expect(BOOKS.balance('supplierCompass', 2024)).toBeLessThan(0);
  });
});

// The tests build on each other, in order: the last year first, then the two before it.
describe('financial statements', () => {
  it('has no statements for a year with no settings', async () => {
    const { data, errors } = await readStatements(YEAR);
    expect(errors).toBeUndefined();
    expect(data).toEqual({ financialStatements: null });
  });

  it('starts the year from the standard layout, linked to the final templates of the year', async () => {
    const data = await execute<{ initializeFinancialStatementsSettings: SettingsInfo }>(
      INITIALIZE,
      { year: YEAR, ownerId: OWNER_ID },
    );
    const info = data.initializeFinancialStatementsSettings;
    // nothing names the templates but the annual audit's step 9
    expect(info.balanceSheetTemplateName).toBe(BALANCE_SHEET_TEMPLATE);
    expect(info.profitAndLossTemplateName).toBe(PROFIT_AND_LOSS_TEMPLATE);
    const initialized = JSON.parse(info.settings!) as StatementsSettings;
    expect(initialized.templates).toEqual({ balanceSheet: null, profitAndLoss: null });

    for (const statement of ['balanceSheet', 'profitAndLoss'] as const) {
      const links: Record<string, string[]> = {};
      for (const row of initialized.statements[statement]) {
        if (row.kind === 'item') {
          for (const linkable of [row, ...(row.noteRows ?? [])]) {
            if (linkable.nodeIds.length > 0) {
              links[linkable.key] = linkable.nodeIds;
            }
          }
        }
      }
      expect(links).toEqual(LINKED_BY_NAME[statement]);
    }
  });

  it('builds a draft from the layout alone, and says what is still missing', async () => {
    const statements = await statementsOf(YEAR);
    expect(statements.status).toBe('DRAFT');
    expect(statuses(statements)).toMatchObject({
      links: 'PASS',
      // the deposit and two kinds of expenses sit under headings with names of their own
      'all-placed': 'FAIL',
      'balance-sheet-equal': 'FAIL',
      // nothing says yet which accounts are the dividend
      'retained-earnings': 'FAIL',
      'notes-reviewed': 'FAIL',
    });
    // once for each year in which it has a balance
    expect(checkOf(statements, 'all-placed').details).toEqual([
      `"${ACCOUNTS.deposit.name}" has a balance of 150,000.00 at the end of 2025 and sits in the balance sheet template under no linked row.`,
      `"${ACCOUNTS.deposit.name}" has a balance of 150,000.00 at the end of 2024 and sits in the balance sheet template under no linked row.`,
    ]);
    // The standard layout does not split the suppliers: those that were paid ahead are netted
    // with those that are owed, and no advances row prints.
    const netOwed = (year: number) =>
      -SUPPLIERS.reduce((total, supplier) => total + BOOKS.balance(supplier, year), 0);
    expect(rowOf(statements.balanceSheet.rows, 'suppliers')).toMatchObject({
      current: figure(netOwed(YEAR)),
      prior: figure(netOwed(YEAR - 1)),
    });
    expect(
      statements.notes
        .flatMap(note => note.blocks)
        .flatMap(block =>
          block.__typename === 'FinancialStatementsBreakdownBlock' ? block.rows : [],
        )
        .map(row => row.key),
    ).not.toContain('debtors.supplierAdvances');
    // a table of the layout that nobody filled in is left out, and named
    expect(statements.notes.find(note => note.key === 'shareCapital')?.blocks).toEqual([]);
    expect(checkOf(statements, 'note-totals').details).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`"${ACCOUNTS.developerTools.name}"`),
        expect.stringContaining(`"${ACCOUNTS.communications.name}"`),
      ]),
    );
    expect(checkOf(statements, 'notes-reviewed').details).toEqual(
      expect.arrayContaining([
        'The note "כללי" is not marked as reviewed.',
        'The note "כללי" has a text with nothing in it.',
        'The note "הון מניות" has a table with no rows, which is left out of the document.',
        'The date the statements were approved on is missing.',
        'Nobody is set to sign the statements.',
      ]),
    );
    expect(statements.auditorReport).toBeNull();
  });

  it('saves the settings the accountant completes', async () => {
    const data = await execute<{ financialStatementsSettings: SettingsInfo }>(
      /* GraphQL */ `
        query FinancialStatementsIntegrationSettings($year: Int!, $ownerId: UUID) {
          financialStatementsSettings(year: $year, ownerId: $ownerId) {
            ${SETTINGS_FIELDS}
          }
        }
      `,
      { year: YEAR, ownerId: OWNER_ID },
    );
    completed = completedSettings(
      JSON.parse(data.financialStatementsSettings.settings!) as StatementsSettings,
      YEAR,
    );
    const saved = await saveSettings(YEAR, completed);
    expect(JSON.parse(saved.settings!)).toEqual(completed);
  });

  it('prints the whole document of the year, every figure as worked out from the ledger lines', async () => {
    const statements = await statementsOf(YEAR);
    const { balanceSheet, profitAndLoss, retainedEarnings, notes, checks, ...cover } = statements;

    expect(cover).toEqual({
      id: `${OWNER_ID}:${YEAR}`,
      version: 1,
      ownerId: OWNER_ID,
      year: YEAR,
      status: 'DRAFT',
      finalizedAt: null,
      finalizeReason: null,
      differsFromFinal: null,
      differsFromFinalByRounding: null,
      periodEnd: '2025-12-31',
      priorPeriodEnd: '2024-12-31',
      company: { name: COMPANY, registrationNumber: REGISTRATION_NUMBER },
      balanceSheetTemplateName: BALANCE_SHEET_TEMPLATE,
      profitAndLossTemplateName: PROFIT_AND_LOSS_TEMPLATE,
      hasComparatives: true,
      priorSource: 'BOOKS',
      titles: {
        document: 'דוחות כספיים',
        balanceSheet: 'מאזן',
        profitAndLoss: 'דוח רווח והפסד',
        notes: 'ביאורים לדוחות הכספיים',
        contents: 'תוכן העניינים',
        note: 'ביאור',
        currency: 'ש"ח',
      },
      contents: [
        { key: 'auditorReport', title: 'דוח רואה החשבון המבקר' },
        { key: 'balanceSheet', title: 'מאזן' },
        { key: 'profitAndLoss', title: 'דוח רווח והפסד' },
        { key: 'notes', title: 'ביאורים לדוחות הכספיים' },
      ],
      auditorReport: {
        title: 'דוח רואה החשבון המבקר',
        paragraphs: [
          `ביקרנו את המאזן המצורף של ${COMPANY} ליום 31 בדצמבר 2025 ואת דוח רווח והפסד לשנה שהסתיימה באותו תאריך.`,
          'לדעתנו, הדוחות הכספיים הנ"ל משקפים באופן נאות, מכל הבחינות המהותיות, את מצבה הכספי של החברה ליום 31 בדצמבר 2025 ואת תוצאות פעולותיה לשנת 2025.',
        ],
        signerName: 'Example & Co',
        signerTitle: 'רואי חשבון',
        date: '2026-03-31',
        signatureLine: false,
      },
      approval: {
        date: '2026-03-31',
        signatories: [
          { name: 'דנה לדוגמה', title: 'יו"ר הדירקטוריון' },
          { name: 'נועם לדוגמה', title: 'דירקטור' },
        ],
      },
      footnotes: [],
      integralNotesLine: 'הביאורים המצורפים מהווים חלק בלתי נפרד מהדוחות הכספיים.',
    });

    const expected = documentOf(BOOKS, YEAR, true);
    expect(eachOnItsOwn(balanceSheet)).toEqual(expected.balanceSheet);
    expect(eachOnItsOwn(profitAndLoss)).toEqual(expected.profitAndLoss);
    expect(eachOnItsOwn(retainedEarnings)).toEqual(expected.retainedEarnings);
    expect(eachOnItsOwn(notes)).toEqual(expected.notes);

    expect(checks.map(check => check.key)).toEqual([
      'links',
      'all-placed',
      'balance-sheet-equal',
      'retained-earnings',
      'opening-retained-earnings',
      'profit-equals-ledger',
      'note-totals',
      'prior-year',
      'notes-reviewed',
      'shown-sums',
    ]);
    // 2024 has figures and is not finalized yet: its column is computed from the books
    expectChecksPass(statements, 'FAIL');
    expect(checkOf(statements, 'prior-year').message).toBe(
      'The books of 2024 have figures and its financial statements are not finalized: finalize 2024 first, or accept prior-year figures computed from the books.',
    );
  });

  it('prints the figures of the year as a reader would see them', async () => {
    const { balanceSheet, profitAndLoss, retainedEarnings, notes } = await statementsOf(YEAR);

    // The headline figures, written out: they follow from the fixture's story.
    // The year's result prints its own rounding, and the retained earnings close at what the
    // movement adds up to: (124,204) + 441,082 - 190,000 is 126,878.
    expect(printed(profitAndLoss.rows).at(-1)).toEqual(['רווח נקי השנה', '441,082', '220,009']);
    expect(printed([rowOf(profitAndLoss.rows, 'incomeTax')])).toEqual([
      // the profit of 2024 was covered by the loss of 2023: no tax that year
      // 94,651.64: the profit before tax of 535,733 less the result of 441,082
      ['מיסים על הכנסה', '94,651', '-'],
    ]);
    expect(printed([rowOf(profitAndLoss.rows, 'financeIncome')])).toEqual([
      // the dollar fell during 2025; (49.77) in 2024, between two profits that print their own
      // rounding: 220,058 and 220,009
      ['הכנסות (הוצאות) מימון, נטו', '(6,463)', '(49)'],
    ]);
    expect(printed([rowOf(balanceSheet.rows, 'cash')])).toEqual([
      ['מזומנים ושווי מזומנים', '568,464', '274,135'],
    ]);
    expect(printed([rowOf(balanceSheet.rows, 'retainedEarnings')])).toEqual([
      // retained earnings this year, after an accumulated loss last year
      ['יתרת עודפים', '126,878', '(124,204)'],
    ]);
    expect(printed(retainedEarnings!.rows)).toEqual([
      ['יתרת עודפים ליום 1 בינואר', '(124,204)', '(344,213)'],
      ['רווח נקי לשנה', '441,082', '220,009'],
      ['דיבידנד שחולק בשנה', '(190,000)', '-'],
      ['יתרת עודפים ליום 31 בדצמבר', '126,878', '(124,204)'],
    ]);

    // The whole balance sheet: no digital assets and no long-term investments, so neither prints.
    expect(balanceSheet.rows.map(row => [row.kind, row.label, row.noteNumber])).toEqual([
      ['HEADING', 'נכסים שוטפים', null],
      ['ITEM', 'מזומנים ושווי מזומנים', null],
      ['ITEM', 'פקדונות בבנקים', null],
      ['ITEM', 'לקוחות', null],
      ['ITEM', 'חייבים ויתרות חובה', 3],
      ['SUBTOTAL', 'סה"כ נכסים שוטפים', null],
      ['ITEM', 'נכסים בלתי מוחשיים, נטו', null],
      ['ITEM', 'רכוש קבוע, נטו', null],
      ['TOTAL', 'סה"כ נכסים', null],
      ['HEADING', 'התחייבויות שוטפות', null],
      ['ITEM', 'ספקים ונותני שירותים', null],
      ['ITEM', 'זכאים ויתרות זכות', 4],
      ['SUBTOTAL', 'סה"כ התחייבויות שוטפות', null],
      ['HEADING', 'הון', null],
      ['ITEM', 'הון מניות', 7],
      ['ITEM', 'יתרת עודפים', null],
      ['SUBTOTAL', 'סה"כ הון', null],
      ['TOTAL', 'סה"כ התחייבויות והון', null],
    ]);
    const totalAssets = rowOf(balanceSheet.rows, 'totalAssets');
    const totalLiabilitiesAndEquity = rowOf(balanceSheet.rows, 'totalLiabilitiesAndEquity');
    expect(totalLiabilitiesAndEquity.current).toEqual(totalAssets.current);
    expect(totalLiabilitiesAndEquity.prior).toEqual(totalAssets.prior);

    // Suppliers that were paid ahead are debtors, in each year by that year's balances:
    // the travel agency and the tools vendor in 2025, the design studio in 2024.
    const [debtors] = notes.find(note => note.key === 'debtors')!.blocks;
    expect(debtors).toMatchObject({ __typename: 'FinancialStatementsBreakdownBlock' });
    const advances = rowOf((debtors as { rows: Row[] }).rows, 'debtors.supplierAdvances');
    expect(advances.current?.exact).toBe(
      (BOOKS.balance('supplierCompass', 2025) + BOOKS.balance('supplierQuill', 2025)) / 100,
    );
    expect(advances.prior?.exact).toBe(BOOKS.balance('supplierPixelForge', 2024) / 100);
    expect(printed([advances])).toEqual([['מקדמות לספקים', '28,444', '35,100']]);
    // and the studio, owed again in 2025, is back among the suppliers
    expect(rowOf(balanceSheet.rows, 'suppliers').current?.exact).toBe(
      -SUPPLIERS.filter(supplier => BOOKS.balance(supplier, 2025) < 0).reduce(
        (sum, supplier) => sum + BOOKS.balance(supplier, 2025),
        0,
      ) / 100,
    );

    // A line with an amount in one year only keeps a dash in the other.
    const [research] = notes.find(note => note.key === 'researchAndDevelopment')!.blocks;
    expect(printed((research as { rows: Row[] }).rows)).toContainEqual([
      'נסיעות לחו"ל',
      '-',
      '18,340',
    ]);
    // The notes are numbered over those that print: the digital assets note is not one of them.
    expect(notes.map(note => [note.number, note.key])).toEqual(Object.entries(NOTE_NUMBERS).map(([key, number]) => [number, key]));
  });

  it('shows the sums the dynamic report screen shows for the same periods', async () => {
    const screen = await screenSums([2022, 2023, 2024, 2025]);
    // account by account, the screen has what the ledger lines add up to
    for (const account of ACCOUNT_KEYS) {
      for (const year of [2023, 2024, 2025]) {
        expect(screen.balance(account, year), `${account} at the end of ${year}`).toBe(
          BOOKS.balance(account, year),
        );
        expect(screen.movement(account, year), `${account} in ${year}`).toBe(
          BOOKS.movement(account, year),
        );
      }
    }
    // and the statements are those sums, line by line, in both columns
    const statements = await statementsOf(YEAR);
    const expected = documentOf(screen, YEAR, true);
    expect(eachOnItsOwn(statements.balanceSheet)).toEqual(expected.balanceSheet);
    expect(eachOnItsOwn(statements.profitAndLoss)).toEqual(expected.profitAndLoss);
    expect(eachOnItsOwn(statements.retainedEarnings)).toEqual(expected.retainedEarnings);
    expect(eachOnItsOwn(statements.notes)).toEqual(expected.notes);
  });

  it('names an account that no row holds, and the balance sheet stops balancing', async () => {
    await withOwnerClient(async client => {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code)
         VALUES ($1, 'Suspense account', 'tax_category', $2, 300)`,
        [SUSPENSE_ID, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
        [SUSPENSE_ID, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description)
         VALUES ($1, $2, 'Unidentified receipt')`,
        [SUSPENSE_CHARGE_ID, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('ledger_records')}
           (owner_id, charge_id, currency, invoice_date, value_date,
            debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
         VALUES ($1, $2, 'ILS', '2025-12-29', '2025-12-29', $3, 7450.25, $4, 7450.25)`,
        [OWNER_ID, SUSPENSE_CHARGE_ID, accountId('bankIls'), SUSPENSE_ID],
      );
    });
    try {
      const statements = await statementsOf(YEAR);
      expect(checkOf(statements, 'all-placed')).toEqual({
        key: 'all-placed',
        status: 'FAIL',
        message:
          'Some accounts with a balance sit under no row of their statement, so the statements leave them out.',
        details: [
          '"Suspense account" has a balance of -7,450.25 at the end of 2025 and is not in the balance sheet template.',
        ],
      });
      const books = layout(BOOKS);
      const assets = books.balanceSheet.find(line => line.key === 'totalAssets')!.amount!(YEAR);
      const amount = (value: number) =>
        (value / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
      expect(checkOf(statements, 'balance-sheet-equal')).toEqual({
        key: 'balance-sheet-equal',
        status: 'FAIL',
        message:
          'The balance sheet does not balance: its debit side and its credit side differ by 7,450.25 in 2025.',
        details: [
          `In 2025 the debit side items of the balance sheet add up to ${amount(assets + 745_025)} and the credit side items to ${amount(assets)}, a difference of 7,450.25.`,
        ],
      });
      // the rest of the checks are not touched by it
      expect(statuses(statements)).toMatchObject({
        links: 'PASS',
        'retained-earnings': 'PASS',
        'profit-equals-ledger': 'PASS',
        'note-totals': 'PASS',
        'notes-reviewed': 'INFO',
      });
      expect(rowOf(statements.balanceSheet.rows, 'cash').current?.exact).toBe(
        (layout(BOOKS).amounts.cash(YEAR) + 745_025) / 100,
      );
    } finally {
      await withOwnerClient(async client => {
        await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [
          SUSPENSE_CHARGE_ID,
        ]);
        await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [
          SUSPENSE_CHARGE_ID,
        ]);
        await client.query(`DELETE FROM ${qualifyTable('tax_categories')} WHERE id = $1`, [
          SUSPENSE_ID,
        ]);
        await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
          SUSPENSE_ID,
        ]);
      });
    }
    expectChecksPass(await statementsOf(YEAR), 'FAIL');
  });

  it('balances books whose amounts have fractions of an agora, and says when the ledger does not', async () => {
    // Six customers billed in a foreign currency: each conversion leaves 0.4 of an agora, in the
    // year and in the year before it. Rounded per account, the customers would lose 2.4 agorot
    // and the revenue account would keep 2: the two sides would differ by 2 agorot.
    const customers: AccountKey[] = [
      'customerOrchard',
      'customerHarbor',
      'customerLantern',
      'customerMaple',
      'customerBluefin',
      'customerAlpine',
    ];
    const insertRecord = (
      client: PoolClient,
      date: string,
      debit: AccountKey,
      debitAmount: string,
      credit: AccountKey,
      creditAmount: string,
    ) =>
      client.query(
        `INSERT INTO ${qualifyTable('ledger_records')}
           (owner_id, charge_id, currency, invoice_date, value_date,
            debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
         VALUES ($1, $2, 'ILS', $3, $3, $4, $5, $6, $7)`,
        [
          OWNER_ID,
          FRACTIONS_CHARGE_ID,
          date,
          accountId(debit),
          debitAmount,
          accountId(credit),
          creditAmount,
        ],
      );
    await withOwnerClient(async client => {
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description)
         VALUES ($1, $2, 'Invoices converted from a foreign currency')`,
        [FRACTIONS_CHARGE_ID, OWNER_ID],
      );
      for (const customer of customers) {
        await insertRecord(
          client,
          '2025-11-20',
          customer,
          '100.004',
          'revenueServicesExport',
          '100.004',
        );
        await insertRecord(
          client,
          '2024-11-20',
          customer,
          '70.0044',
          'revenueServicesExport',
          '70.0044',
        );
      }
    });
    try {
      const statements = await statementsOf(YEAR);
      // every check of the books passes, in both years
      expectChecksPass(statements, 'FAIL');
      const lines = layout(BOOKS);
      const customersLine = lines.balanceSheet.find(line => line.key === 'customers')!.amount!;
      const revenuesLine = lines.profitAndLoss.find(line => line.key === 'revenues')!.amount!;
      // 6 x (100.004 + 70.0044) = 1,020.0504, and 6 x 70.0044 = 420.0264
      expect(rowOf(statements.balanceSheet.rows, 'customers')).toMatchObject({
        current: { exact: (customersLine(YEAR) + 102_005) / 100 },
        prior: { exact: (customersLine(YEAR - 1) + 42_003) / 100 },
      });
      // 6 x 100.004 = 600.024
      expect(rowOf(statements.profitAndLoss.rows, 'revenues')).toMatchObject({
        current: { exact: (revenuesLine(YEAR) + 60_002) / 100 },
        prior: { exact: (revenuesLine(YEAR - 1) + 42_003) / 100 },
      });
      const totalAssets = rowOf(statements.balanceSheet.rows, 'totalAssets');
      const totalLiabilitiesAndEquity = rowOf(
        statements.balanceSheet.rows,
        'totalLiabilitiesAndEquity',
      );
      expect(totalAssets.current).toEqual(totalLiabilitiesAndEquity.current);
      expect(totalAssets.prior).toEqual(totalLiabilitiesAndEquity.prior);

      // A record whose two sides differ by a shekel or more: the ledger itself is off, and the
      // check says by how much. (Under a shekel it fails nothing by itself: the unit tests.)
      await withOwnerClient(client =>
        insertRecord(client, '2025-12-30', 'bankIls', '501.34', 'revenueServicesExport', '500.00'),
      );
      const unbalanced = await statementsOf(YEAR);
      expect(checkOf(unbalanced, 'balance-sheet-equal')).toMatchObject({
        status: 'FAIL',
        message:
          'The ledger itself does not balance: up to the end of 2025 its debits and its credits differ by 1.34, so the balance sheet cannot balance.',
        details: [
          'In the ledger up to the end of 2025 the debits and the credits of all the accounts differ by 1.34, so the ledger itself does not balance.',
          expect.stringMatching(
            /^In 2025 the debit side items of the balance sheet add up to .*, a difference of 1\.34\.$/,
          ),
        ],
      });
    } finally {
      await withOwnerClient(async client => {
        await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [
          FRACTIONS_CHARGE_ID,
        ]);
        await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [
          FRACTIONS_CHARGE_ID,
        ]);
      });
    }
    expectChecksPass(await statementsOf(YEAR), 'FAIL');
  });

  it('moves the suppliers as one row in a year when together they were paid ahead', async () => {
    const netOwed = (year: number) =>
      -SUPPLIERS.reduce((total, supplier) => total + BOOKS.balance(supplier, year), 0);
    // In the books as they are, the suppliers together were paid ahead at the end of 2024 and are
    // owed at the end of 2025.
    expect(netOwed(YEAR)).toBeGreaterThan(0);
    expect(netOwed(YEAR - 1)).toBeLessThan(0);
    const byNet = structuredClone(completed);
    const suppliers = byNet.statements.balanceSheet.find(row => row.key === 'suppliers');
    if (suppliers?.kind !== 'item') {
      throw new Error('The settings have no suppliers item');
    }
    suppliers.splitBy = 'net';
    const advancesOf = (statements: Statements) =>
      statements.notes
        .flatMap(note => note.blocks)
        .flatMap(block =>
          block.__typename === 'FinancialStatementsBreakdownBlock' ? block.rows : [],
        )
        .find(row => row.key === 'debtors.supplierAdvances');
    const paidAhead = (year: number) =>
      SUPPLIERS.reduce((total, supplier) => total + Math.max(BOOKS.balance(supplier, year), 0), 0);

    // By account, the default: each supplier goes by its own balance, in each year.
    const byAccount = await statementsOf(YEAR);
    expect(advancesOf(byAccount)).toMatchObject({
      current: figure(paidAhead(YEAR)),
      prior: figure(paidAhead(YEAR - 1)),
    });
    expect(paidAhead(YEAR)).toBeGreaterThan(0);

    await saveSettings(YEAR, byNet);
    try {
      // 2025 stays whole with the suppliers, netted; 2024 is an advance, whole. Each year is
      // decided on its own.
      const netted = await statementsOf(YEAR);
      expect(rowOf(netted.balanceSheet.rows, 'suppliers')).toMatchObject({
        current: figure(netOwed(YEAR)),
        prior: figure(0),
      });
      expect(advancesOf(netted)).toMatchObject({
        current: figure(0),
        prior: figure(-netOwed(YEAR - 1)),
      });
      expectChecksPass(netted, 'FAIL');

      // A large advance to one supplier at the end of 2025 turns that year as well.
      const advance = netOwed(YEAR) + 12_345_00;
      await withOwnerClient(async client => {
        await client.query(
          `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description)
           VALUES ($1, $2, 'Advance to a supplier')`,
          [ADVANCE_CHARGE_ID, OWNER_ID],
        );
        await client.query(
          `INSERT INTO ${qualifyTable('ledger_records')}
             (owner_id, charge_id, currency, invoice_date, value_date,
              debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
           VALUES ($1, $2, 'ILS', '2025-12-30', '2025-12-30', $3, $5, $4, $5)`,
          [
            OWNER_ID,
            ADVANCE_CHARGE_ID,
            accountId(SUPPLIERS[0]!),
            accountId('bankIls'),
            (advance / 100).toFixed(2),
          ],
        );
      });
      const flipped = await statementsOf(YEAR);
      // with nothing left in either year, the suppliers row is left out
      expect(flipped.balanceSheet.rows.map(row => row.key)).not.toContain('suppliers');
      expect(advancesOf(flipped)).toMatchObject({
        current: figure(12_345_00),
        prior: figure(-netOwed(YEAR - 1)),
      });
      expectChecksPass(flipped, 'FAIL');
    } finally {
      await saveSettings(YEAR, completed);
      await withOwnerClient(async client => {
        await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [
          ADVANCE_CHARGE_ID,
        ]);
        await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [
          ADVANCE_CHARGE_ID,
        ]);
      });
    }
    expectChecksPass(await statementsOf(YEAR), 'FAIL');
  });

  it('places the suppliers as the template rule does, each by its balance of the year', async () => {
    // What the row option gives, each supplier by its own balance: the figures to arrive at.
    const byRow = await statementsOf(YEAR);
    const advancesOf = (statements: Statements) =>
      statements.notes
        .flatMap(note => note.blocks)
        .flatMap(block =>
          block.__typename === 'FinancialStatementsBreakdownBlock' ? block.rows : [],
        )
        .find(row => row.key === 'debtors.supplierAdvances');
    expect(advancesOf(byRow)?.current?.exact).toBeGreaterThan(0);
    expect(advancesOf(byRow)?.prior?.exact).toBeGreaterThan(0);

    // The same template with a branch for the advances, and the rule on the suppliers: one with
    // a debit balance is shown under the advances, as the dynamic report shows it.
    const suppliersNode = BALANCE_SHEET_NODES.find(node => node.id === 'bs-suppliers')!;
    const advancesNode = {
      ...suppliersNode,
      id: 'bs-supplier-advances',
      parent: BALANCE_SHEET_NODES.find(node => node.id === 'bs-debtors')!.parent,
      text: 'Advances to suppliers',
      data: { ...suppliersNode.data, hebrewText: 'מקדמות לספקים' },
    };
    const name = `${BALANCE_SHEET_TEMPLATE}, suppliers by side`;
    await execute(INSERT_TEMPLATE, {
      name,
      template: JSON.stringify([
        ...BALANCE_SHEET_NODES.map(node =>
          node.id === 'bs-suppliers'
            ? {
                ...node,
                data: {
                  ...node.data,
                  oppositeSide: { side: 'debit', branchId: 'bs-supplier-advances' },
                },
              }
            : node,
        ),
        advancesNode,
      ]),
    });

    const byTemplate = structuredClone(completed);
    byTemplate.templates.balanceSheet = name;
    for (const row of byTemplate.statements.balanceSheet) {
      if (row.kind !== 'item') {
        continue;
      }
      if (row.key === 'suppliers') {
        // the row moves nothing itself
        delete row.splitBySignTo;
      }
      for (const noteRow of row.noteRows ?? []) {
        if (noteRow.key === 'debtors.supplierAdvances') {
          noteRow.nodeIds = ['bs-supplier-advances'];
        }
      }
    }
    await saveSettings(YEAR, byTemplate);
    try {
      const split = await statementsOf(YEAR);
      expect(split.balanceSheetTemplateName).toBe(name);
      for (const key of ['suppliers', 'debtors', 'totalAssets', 'totalLiabilitiesAndEquity']) {
        const { current, prior } = rowOf(split.balanceSheet.rows, key);
        const expected = rowOf(byRow.balanceSheet.rows, key);
        expect({ current, prior }, key).toEqual({
          current: expected.current,
          prior: expected.prior,
        });
      }
      expect(advancesOf(split)).toMatchObject({
        current: advancesOf(byRow)!.current,
        prior: advancesOf(byRow)!.prior,
      });
      expectChecksPass(split, 'FAIL');
    } finally {
      await saveSettings(YEAR, completed);
    }
  });

  it('builds an earlier year from the templates its settings name', async () => {
    const year = 2024;
    // The final templates of 2025 are not those of 2024: with none named, there is nothing to read.
    const unnamed = settingsOfYear(completed, year);
    await saveSettings(year, unnamed);
    const without = await statementsOf(year);
    expect(without.balanceSheetTemplateName).toBeNull();
    expect(without.profitAndLossTemplateName).toBeNull();
    expect(checkOf(without, 'links')).toMatchObject({
      status: 'FAIL',
      details: [
        'The balance sheet has no dynamic report template.',
        'The profit and loss statement has no dynamic report template.',
      ],
    });
    expect(without.balanceSheet.rows.every(row => row.current === null && row.prior === null)).toBe(
      true,
    );

    const saved = await saveSettings(year, {
      ...unnamed,
      templates: { balanceSheet: BALANCE_SHEET_TEMPLATE, profitAndLoss: PROFIT_AND_LOSS_TEMPLATE },
    });
    expect(saved.balanceSheetTemplateName).toBe(BALANCE_SHEET_TEMPLATE);

    const statements = await statementsOf(year);
    expect(statements).toMatchObject({
      year,
      periodEnd: '2024-12-31',
      priorPeriodEnd: '2023-12-31',
      balanceSheetTemplateName: BALANCE_SHEET_TEMPLATE,
      profitAndLossTemplateName: PROFIT_AND_LOSS_TEMPLATE,
      hasComparatives: true,
      priorSource: 'BOOKS',
      approval: { date: '2025-03-31' },
    });
    const expected = documentOf(BOOKS, year, true);
    expect(eachOnItsOwn(statements.balanceSheet)).toEqual(expected.balanceSheet);
    expect(eachOnItsOwn(statements.profitAndLoss)).toEqual(expected.profitAndLoss);
    expect(eachOnItsOwn(statements.retainedEarnings)).toEqual(expected.retainedEarnings);
    expect(eachOnItsOwn(statements.notes)).toEqual(expected.notes);
    expectChecksPass(statements, 'FAIL');

    // A profit after a loss: the year's own figure names each line.
    expect(printed(statements.profitAndLoss.rows)).toEqual(
      expect.arrayContaining([
        ['רווח הפעלה', '220,058', '(344,602)'],
        ['רווח נקי השנה', '220,009', '(344,213)'],
      ]),
    );
    // no income tax in either year: the line is left out, and its note of texts still prints
    expect(statements.profitAndLoss.rows.map(row => row.key)).not.toContain('incomeTax');
    expect(statements.notes.at(-1)).toMatchObject({ key: 'incomeTax', number: 8 });
    // the profit did not cover the loss of the year before
    expect(printed([rowOf(statements.balanceSheet.rows, 'retainedEarnings')])).toEqual([
      ['יתרת הפסד', '(124,204)', '(344,213)'],
    ]);
    expect(printed(statements.retainedEarnings!.rows)).toEqual([
      ['יתרת עודפים ליום 1 בינואר', '(344,213)', '-'],
      ['רווח נקי לשנה', '220,009', '(344,213)'],
      ['יתרת עודפים ליום 31 בדצמבר', '(124,204)', '(344,213)'],
    ]);
  });

  it('prints a loss in the first year of the books, with no comparatives', async () => {
    const year = FIRST_YEAR;
    await saveSettings(year, {
      ...settingsOfYear(completed, year),
      templates: { balanceSheet: BALANCE_SHEET_TEMPLATE, profitAndLoss: PROFIT_AND_LOSS_TEMPLATE },
    });
    const statements = await statementsOf(year);
    expect(statements).toMatchObject({
      year,
      periodEnd: '2023-12-31',
      priorPeriodEnd: '2022-12-31',
      hasComparatives: false,
      priorSource: 'NONE',
    });

    const expected = documentOf(BOOKS, year, false);
    expect(eachOnItsOwn(statements.balanceSheet)).toEqual(expected.balanceSheet);
    expect(eachOnItsOwn(statements.profitAndLoss)).toEqual(expected.profitAndLoss);
    expect(eachOnItsOwn(statements.retainedEarnings)).toEqual(expected.retainedEarnings);
    expect(eachOnItsOwn(statements.notes)).toEqual(expected.notes);
    // nothing was booked before the first year, so there is no prior year to finalize
    expectChecksPass(statements, 'PASS');

    // no figure of a prior year anywhere
    const everyRow = [
      ...statements.balanceSheet.rows,
      ...statements.profitAndLoss.rows,
      ...statements.retainedEarnings!.rows,
      ...statements.notes.flatMap(note =>
        note.blocks.flatMap(block =>
          block.__typename === 'FinancialStatementsBreakdownBlock'
            ? [...block.rows, block.total]
            : [],
        ),
      ),
    ];
    expect(everyRow.length).toBeGreaterThan(40);
    expect(everyRow.every(row => row.prior === null)).toBe(true);

    // The loss, in brackets and under the names of a loss.
    expect(printed(statements.profitAndLoss.rows)).toEqual([
      ['הכנסות', '415,204', null],
      ['הוצאות תפעול', '26,716', null],
      ['רווח גולמי', '388,488', null],
      ['הוצאות מחקר ופיתוח', '584,526', null],
      ['הוצאות הנהלה וכלליות', '148,564', null],
      ['הפסד הפעלה', '(344,602)', null],
      ['הכנסות (הוצאות) מימון, נטו', '389', null],
      ['הפסד לפני מיסים על הכנסה', '(344,213)', null],
      ['הפסד השנה', '(344,213)', null],
    ]);
    expect(printed([rowOf(statements.balanceSheet.rows, 'retainedEarnings')])).toEqual([
      ['יתרת הפסד', '(344,213)', null],
    ]);
    expect(printed([rowOf(statements.balanceSheet.rows, 'equity')])).toEqual([
      ['סה"כ הון', '255,787', null],
    ]);
    expect(printed(statements.retainedEarnings!.rows)).toEqual([
      ['יתרת עודפים ליום 1 בינואר', '-', null],
      ['הפסד לשנה', '(344,213)', null],
      ['יתרת עודפים ליום 31 בדצמבר', '(344,213)', null],
    ]);
    // nothing was bought for more than a year yet, and nobody was paid ahead
    expect(statements.balanceSheet.rows.map(row => row.key)).not.toContain('intangibleAssets');
    expect(statements.balanceSheet.rows.map(row => row.key)).not.toContain('fxDeposits');
  });

  it('is closed to a user of another business, who has no statements of their own', async () => {
    const refused = await readStatements(YEAR, outsiderYoga);
    expect(refused.data?.financialStatements ?? null).toBeNull();
    expect(refused.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    // with no business named, the outsider reads their own, which has no settings
    const own = await readStatements(YEAR, outsiderYoga, null);
    expect(own.errors).toBeUndefined();
    expect(own.data).toEqual({ financialStatements: null });
  });
});

// ---------------------------------------------------------------------------------------------
// Finalizing
// ---------------------------------------------------------------------------------------------

const AGENT_HEADERS = { 'x-agent-client': 'mcp/test; client=vitest' };
/** A receipt from a customer booked into 2024 after 2024 was finalized */
const LATE_CHARGE_ID = makeUUID('charge', 'financial-statements-example:late-receipt');

/** Every row of the document that carries figures, in print order. */
const figureRows = (statements: Statements): Row[] =>
  [
    ...statements.balanceSheet.rows,
    ...statements.profitAndLoss.rows,
    ...(statements.retainedEarnings?.rows ?? []),
    ...statements.notes.flatMap(note =>
      note.blocks.flatMap(block =>
        block.__typename === 'FinancialStatementsBreakdownBlock'
          ? [...block.rows, block.total]
          : [],
      ),
    ),
  ].filter(row => row.kind !== 'HEADING');

/** What a reader sees of a document: everything but its checks and how it was read. */
const printedDocument = ({
  id: _id,
  checks: _checks,
  status: _status,
  finalizedAt: _finalizedAt,
  finalizeReason: _finalizeReason,
  differsFromFinal: _differsFromFinal,
  differsFromFinalByRounding: _differsFromFinalByRounding,
  ...printedPart
}: Statements) => printedPart;

async function storedRow(year: number) {
  return withOwnerClient(async client => {
    const { rows } = await client.query<{
      finalized: boolean;
      finalized_at: Date | null;
      finalized_by: string | null;
      finalize_reason: string | null;
    }>(
      `SELECT final_model IS NOT NULL AS finalized, finalized_at, finalized_by, finalize_reason
       FROM ${qualifyTable('financial_statements')} WHERE owner_id = $1 AND year = $2`,
      [OWNER_ID, year],
    );
    return rows[0];
  });
}

/** The final copies of a year that were replaced, as the provider reads them: the latest first. */
async function replacedFinalsOf(year: number) {
  return withOwnerClient(client =>
    // the provider only runs its queries on what it is given
    new FinancialStatementsProvider(client as never).getReplacedFinals(OWNER_ID, year, client),
  );
}

async function auditStep12(year: number) {
  return withOwnerClient(async client => {
    const { rows } = await client.query<{ status: string; completed_at: Date | null }>(
      `SELECT status, completed_at FROM ${qualifyTable('annual_audit_step_status')}
       WHERE owner_id = $1 AND year = $2 AND step_id = '12'`,
      [OWNER_ID, year],
    );
    return rows[0];
  });
}

async function auditLogOf(year: number) {
  return withOwnerClient(async client => {
    const { rows } = await client.query<{
      action: string;
      user_id: string | null;
      details: { year: number; failedChecks: string[]; reason?: string; replaced?: object };
    }>(
      `SELECT action, user_id, details FROM ${qualifyTable('audit_logs')}
       WHERE business_id = $1 AND entity = 'FinancialStatements' AND entity_id = $2
       ORDER BY created_at`,
      [OWNER_ID, `${OWNER_ID}:${year}`],
    );
    return rows;
  });
}

// These build on the three years above, and on each other, in order.
describe('finalizing the financial statements', () => {
  /** The statements of 2024 as they were finalized */
  let final2024: Statements;

  it('refuses a year that has no settings', async () => {
    const { data, errors } = await finalize(2022);
    expect(data ?? null).toBeNull();
    expect(errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect(errors?.[0]?.message).toBe(
      'The financial statements of 2022 have no settings, so there is nothing to finalize; start them with initializeFinancialStatementsSettings.',
    );
  });

  it('refuses a year with a failing check until a reason is given', async () => {
    // 2023 is not finalized, so the prior year of 2024 is computed from the books
    expect(await finalOf(2024)).toBeNull();
    for (const reason of [null, '   ']) {
      const { data, errors } = await finalize(2024, reason);
      expect(data ?? null).toBeNull();
      expect(errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
      expect(errors?.[0]?.message).toBe(
        'The financial statements of 2024 have checks that fail (prior-year); fix them, or give a reason to finalize the statements as they are.',
      );
    }
    expect(await finalOf(2024)).toBeNull();
    expect(await storedRow(2024)).toMatchObject({ finalized: false, finalized_at: null });
    expect(await auditStep12(2024)).toBeUndefined();
  });

  it('stores the document of the year as computed, with who finalized it and why', async () => {
    const draft = await statementsOf(2024);
    expect(draft).toMatchObject({ status: 'DRAFT', finalizedAt: null, differsFromFinal: null });

    const reason = '  The statements of 2023 were signed before the books moved here  ';
    const { data, errors } = await finalize(2024, reason);
    expect(errors).toBeUndefined();
    final2024 = data!.finalizeFinancialStatements;
    expect(final2024).toMatchObject({
      // an object of its own beside the draft, for a client that stores objects by id
      id: `${OWNER_ID}:2024:final`,
      status: 'FINAL',
      year: 2024,
      priorSource: 'BOOKS',
      finalizeReason: reason.trim(),
      differsFromFinal: null,
      differsFromFinalByRounding: null,
    });
    expect(Date.parse(final2024.finalizedAt!)).toBeGreaterThan(Date.now() - 60_000);
    expect(printedDocument(final2024)).toEqual(printedDocument(draft));
    // the checks are stored as they stood
    expect(final2024.checks).toEqual(draft.checks);

    // what was returned is what is stored, and what the final version reads
    expect(await finalOf(2024)).toEqual(final2024);
    expect(await storedRow(2024)).toMatchObject({
      finalized: true,
      finalized_by: USER_ID,
      finalize_reason: reason.trim(),
    });
    // the draft is still computed, and knows it has a final copy that prints the same
    expect(await statementsOf(2024)).toMatchObject({
      id: `${OWNER_ID}:2024`,
      status: 'DRAFT',
      finalizedAt: final2024.finalizedAt,
      finalizeReason: reason.trim(),
      differsFromFinal: false,
      differsFromFinalByRounding: false,
    });

    // step 12 of the year's annual audit is done, and the audit log has the action
    expect(await auditStep12(2024)).toMatchObject({ status: 'COMPLETED' });
    expect(await auditLogOf(2024)).toEqual([
      {
        action: 'FINANCIAL_STATEMENTS_FINALIZED',
        user_id: USER_ID,
        details: { year: 2024, failedChecks: ['prior-year'], reason: reason.trim() },
      },
    ]);
  });

  it('prints the finalized figures as the prior year of the next year, figure for figure', async () => {
    const statements = await statementsOf(YEAR);
    expect(statements).toMatchObject({ hasComparatives: true, priorSource: 'FINALIZED' });
    expectChecksPass(statements, 'PASS');
    expect(checkOf(statements, 'prior-year').message).toBe(
      'The prior-year figures are those the finalized statements of 2024 printed.',
    );
    expect(checkOf(statements, 'opening-retained-earnings').message).toMatch(
      /^The retained earnings open 2025 at .*, the closing balance the finalized statements of 2024 printed\.$/,
    );

    const printedThen = new Map<string, Figure>();
    for (const row of figureRows(final2024)) {
      printedThen.set(row.key, row.current!);
    }
    const rows = figureRows(statements);
    expect(rows.length).toBeGreaterThan(50);
    const leftOutThen: string[] = [];
    for (const row of rows) {
      const figureThen = printedThen.get(row.key);
      if (figureThen) {
        expect(row.prior, row.key).toEqual(figureThen);
      } else {
        // a row 2024 left out had nothing to show then
        leftOutThen.push(row.key);
        expect(row.prior, row.key).toMatchObject({ shown: 0, text: '-' });
      }
    }
    // no income tax and no dividend in 2024 or before it
    expect(leftOutThen).toEqual(
      expect.arrayContaining(['incomeTax', 'retainedEarningsMovement.dividend']),
    );

    // the design studio was paid ahead in 2024 and is owed in 2025: an advance in the prior column
    const [debtors] = statements.notes.find(note => note.key === 'debtors')!.blocks;
    const advances = rowOf((debtors as { rows: Row[] }).rows, 'debtors.supplierAdvances');
    expect(printed([advances])).toEqual([['מקדמות לספקים', '28,444', '35,100']]);
    // the books have not moved since, so it is also what they give
    const expected = documentOf(BOOKS, YEAR, true);
    expect(eachOnItsOwn(statements.balanceSheet)).toEqual(expected.balanceSheet);
    expect(eachOnItsOwn(statements.profitAndLoss)).toEqual(expected.profitAndLoss);
    expect(eachOnItsOwn(statements.retainedEarnings)).toEqual(expected.retainedEarnings);
    expect(eachOnItsOwn(statements.notes)).toEqual(expected.notes);
    // rounded each on its own in 2024, the figures still do not add up to every printed total
    expect(checkOf(final2024, 'shown-sums').details.filter(detail => detail.includes('in 2024')))
      .toEqual(
        checkOf(statements, 'shown-sums').details.filter(detail => detail.includes('in 2024')),
      );
  });

  it('keeps the comparatives when the books of the finalized year change, and says which rows moved', async () => {
    const before = await statementsOf(YEAR);
    await withOwnerClient(async client => {
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description)
         VALUES ($1, $2, 'A receipt of 2024 that was booked late')`,
        [LATE_CHARGE_ID, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('ledger_records')}
           (owner_id, charge_id, currency, invoice_date, value_date,
            debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
         VALUES ($1, $2, 'ILS', '2024-12-30', '2024-12-30', $3, 1234.56, $4, 1234.56)`,
        [OWNER_ID, LATE_CHARGE_ID, accountId('bankIls'), accountId('customerOrchard')],
      );
    });
    try {
      const statements = await statementsOf(YEAR);
      // the prior column is what 2024 printed, to the agora
      expect(figureRows(statements).map(row => [row.key, row.prior])).toEqual(
        figureRows(before).map(row => [row.key, row.prior]),
      );
      expect(statements.priorSource).toBe('FINALIZED');

      const exact = (amount: number) =>
        amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const cash = rowOf(final2024.balanceSheet.rows, 'cash').current!.exact;
      const customers = rowOf(final2024.balanceSheet.rows, 'customers').current!.exact;
      expect(checkOf(statements, 'prior-year')).toEqual({
        key: 'prior-year',
        status: 'INFO',
        message:
          'The prior-year figures are those the finalized statements of 2024 printed, and the books of 2024 have changed since: the comparatives were not changed.',
        details: [
          `"מזומנים ושווי מזומנים": the finalized statements of 2024 printed ${exact(cash)}, and the books of 2024 now give ${exact(cash + 1234.56)}.`,
          `"לקוחות": the finalized statements of 2024 printed ${exact(customers)}, and the books of 2024 now give ${exact(customers - 1234.56)}.`,
        ],
      });
      // the draft of 2024 itself has moved away from its final copy
      expect(await statementsOf(2024)).toMatchObject({ status: 'DRAFT', differsFromFinal: true });
      expect(await finalOf(2024)).toEqual(final2024);
    } finally {
      await withOwnerClient(async client => {
        await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [
          LATE_CHARGE_ID,
        ]);
        await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [
          LATE_CHARGE_ID,
        ]);
      });
    }
    expectChecksPass(await statementsOf(YEAR), 'PASS');
  });

  it('prints an override of a prior-year figure with its remark as a footnote', async () => {
    const remark = 'סווג מחדש לצורכי השוואה';
    const printedThen = rowOf(final2024.balanceSheet.rows, 'customers').current!;
    const exact = (amount: number) =>
      amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    // a shekel more than 2024 printed: the column still adds up, to what rounding explains
    const amount = printedThen.exact + 1;
    await saveSettings(YEAR, { ...completed, priorOverrides: { customers: { amount, remark } } });
    try {
      const statements = await statementsOf(YEAR);
      const customers = rowOf(statements.balanceSheet.rows, 'customers');
      expect(customers.prior).toEqual(figure(Math.round(amount * 100)));
      expect(customers.prior?.shown).toBe(printedThen.shown + 1);
      expect(customers.footnote).toBe('1');
      expect(statements.footnotes).toEqual([{ marker: '1', text: remark }]);
      expect(figureRows(statements).filter(row => row.footnote !== null)).toHaveLength(1);
      // every other row keeps what 2024 printed
      expect(rowOf(statements.balanceSheet.rows, 'cash').prior).toEqual(
        rowOf(final2024.balanceSheet.rows, 'cash').current,
      );
      expect(checkOf(statements, 'prior-year')).toMatchObject({
        status: 'INFO',
        details: [
          `"לקוחות" prints a prior-year figure of ${exact(amount)} that the settings override, with the remark "${remark}".`,
        ],
      });

      // The figure as it was filed, with nothing to remark: no marker and no footnote.
      await saveSettings(YEAR, { ...completed, priorOverrides: { customers: { amount } } });
      const asFiled = await statementsOf(YEAR);
      expect(rowOf(asFiled.balanceSheet.rows, 'customers')).toMatchObject({
        prior: figure(Math.round(amount * 100)),
        footnote: null,
      });
      expect(asFiled.footnotes).toEqual([]);
      expect(figureRows(asFiled).filter(row => row.footnote !== null)).toEqual([]);
      expect(checkOf(asFiled, 'prior-year')).toMatchObject({
        status: 'INFO',
        details: [
          `"לקוחות" prints a prior-year figure of ${exact(amount)} that the settings override, with no remark.`,
        ],
      });

      // an override the rest of the column contradicts fails the check, and is not called rounding
      await saveSettings(YEAR, {
        ...completed,
        priorOverrides: { customers: { amount: printedThen.exact + 5000, remark } },
      });
      const contradicted = await statementsOf(YEAR);
      const check = checkOf(contradicted, 'prior-year');
      expect(check.status).toBe('FAIL');
      expect(check.details).toEqual(
        expect.arrayContaining([
          expect.stringMatching(
            /^"סה"כ נכסים שוטפים" in 2024: .* they differ by 5,000, which is more than rounding explains\.$/,
          ),
          expect.stringMatching(
            /^In 2024 the debit side items of the balance sheet print .* which differ by 5,000, more than rounding explains\.$/,
          ),
        ]),
      );
      expect(
        checkOf(contradicted, 'shown-sums').details.filter(detail => detail.includes('5,000')),
      ).toEqual([]);
    } finally {
      await saveSettings(YEAR, completed);
    }
    expect((await statementsOf(YEAR)).footnotes).toEqual([]);
  });

  it('keeps the final copy of a year when its settings change, and tells the draft apart', async () => {
    // every check passes now that 2024 is finalized: no reason is needed
    const { data, errors } = await finalize(YEAR);
    expect(errors).toBeUndefined();
    const final = data!.finalizeFinancialStatements;
    expect(final).toMatchObject({ status: 'FINAL', priorSource: 'FINALIZED', finalizeReason: null });
    expect(await statementsOf(YEAR)).toMatchObject({ status: 'DRAFT', differsFromFinal: false });
    expect(await auditStep12(YEAR)).toMatchObject({ status: 'COMPLETED' });

    const relabeled: StatementsSettings = {
      ...completed,
      statements: {
        ...completed.statements,
        balanceSheet: completed.statements.balanceSheet.map(row =>
          row.key === 'cash' ? { ...row, label: 'מזומנים בבנקים' } : row,
        ),
      },
    };
    await saveSettings(YEAR, relabeled);

    const stored = await finalOf(YEAR);
    expect(stored).toEqual(final);
    expect(rowOf(stored!.balanceSheet.rows, 'cash').label).toBe('מזומנים ושווי מזומנים');
    const draft = await statementsOf(YEAR);
    expect(draft).toMatchObject({
      status: 'DRAFT',
      finalizedAt: final.finalizedAt,
      differsFromFinal: true,
    });
    expect(rowOf(draft.balanceSheet.rows, 'cash').label).toBe('מזומנים בבנקים');
  });

  it('replaces the final copy when the year is finalized again, keeps the replaced one, and records it', async () => {
    const before = await storedRow(YEAR);
    const first = await auditStep12(YEAR);
    const firstFinal = (await finalOf(YEAR))!;
    expect(rowOf(firstFinal.balanceSheet.rows, 'cash').label).not.toBe('מזומנים בבנקים');
    expect(await replacedFinalsOf(YEAR)).toEqual([]);
    const { data, errors } = await finalize(YEAR, 'The cash line was renamed');
    expect(errors).toBeUndefined();
    const replaced = data!.finalizeFinancialStatements;
    expect(rowOf(replaced.balanceSheet.rows, 'cash').label).toBe('מזומנים בבנקים');
    expect(await finalOf(YEAR)).toEqual(replaced);
    expect(await statementsOf(YEAR)).toMatchObject({ differsFromFinal: false });

    const after = await storedRow(YEAR);
    expect(after!.finalized_at!.getTime()).toBeGreaterThanOrEqual(before!.finalized_at!.getTime());
    expect(after).toMatchObject({ finalize_reason: 'The cash line was renamed' });

    // the copy that was replaced is kept as it was stored, with who finalized it and when
    const kept = await replacedFinalsOf(YEAR);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({
      ownerId: OWNER_ID,
      year: YEAR,
      finalizedAt: before!.finalized_at,
      finalizedBy: USER_ID,
      finalizeReason: null,
      replacedBy: USER_ID,
    });
    expect(kept[0]!.replacedAt.getTime()).toBeGreaterThanOrEqual(before!.finalized_at!.getTime());
    expect(kept[0]!.model.balanceSheet.rows.map(row => [row.label, row.current?.text])).toEqual(
      firstFinal.balanceSheet.rows.map(row => [row.label, row.current?.text]),
    );
    expect(kept[0]!.model.checks).toEqual(firstFinal.checks);
    // other years have none
    expect(await replacedFinalsOf(2024)).toEqual([]);
    // the step stays done, since when it first was
    expect(await auditStep12(YEAR)).toEqual(first);
    expect(await auditLogOf(YEAR)).toEqual([
      {
        action: 'FINANCIAL_STATEMENTS_FINALIZED',
        user_id: USER_ID,
        details: { year: YEAR, failedChecks: [] },
      },
      {
        action: 'FINANCIAL_STATEMENTS_FINAL_REPLACED',
        user_id: USER_ID,
        details: {
          year: YEAR,
          failedChecks: [],
          reason: 'The cash line was renamed',
          replaced: {
            finalizedAt: before!.finalized_at!.toISOString(),
            finalizedBy: USER_ID,
            reason: null,
          },
        },
      },
    ]);
  });

  it('refuses a year that has not ended until a reason is given, and records that it had not', async () => {
    // a year far ahead, with the settings of the last one
    const year = 2099;
    await saveSettings(year, completed);
    for (const reason of [null, '  ']) {
      const { data, errors } = await finalize(year, reason);
      expect(data ?? null).toBeNull();
      expect(errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
      expect(errors?.[0]?.message).toBe(
        'The year 2099 has not ended: its financial statements are as of 2099-12-31. Finalize them after that day, or give a reason to finalize them now.',
      );
    }
    expect(await storedRow(year)).toMatchObject({ finalized: false, finalized_at: null });
    expect(await auditStep12(year)).toBeUndefined();

    const { data, errors } = await finalize(year, 'A rehearsal of the year end');
    expect(errors).toBeUndefined();
    expect(data?.finalizeFinancialStatements).toMatchObject({
      status: 'FINAL',
      year,
      finalizeReason: 'A rehearsal of the year end',
    });
    expect(await auditLogOf(year)).toMatchObject([
      {
        action: 'FINANCIAL_STATEMENTS_FINALIZED',
        details: { year, beforePeriodEnd: true, reason: 'A rehearsal of the year end' },
      },
    ]);
  });

  it('is closed to a user of another business', async () => {
    const before = await storedRow(YEAR);
    const refused = await finalize(YEAR, 'Not mine to finalize', outsiderYoga);
    expect(refused.data ?? null).toBeNull();
    expect(refused.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    expect(await storedRow(YEAR)).toEqual(before);

    const read = await readStatements(YEAR, outsiderYoga, OWNER_ID, 'FINAL');
    expect(read.data?.financialStatements ?? null).toBeNull();
    expect(read.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
  });

  it('shows an AI agent what finalizing would store, and waits for a confirmation', async () => {
    const year = FIRST_YEAR;
    const preview = await finalize(year, null, agentYoga, AGENT_HEADERS);
    expect(preview.errors).toHaveLength(1);
    expect(preview.errors?.[0]?.extensions?.code).toBe('AGENT_CONFIRMATION_REQUIRED');
    expect(preview.errors?.[0]?.message).toContain('Mutation.finalizeFinancialStatements');
    // the preview: the final copy the mutation would return
    expect(preview.data?.finalizeFinancialStatements).toMatchObject({ status: 'FINAL', year });
    expect(preview.extensions?.transaction).toEqual({ mode: 'dryRun', committed: false });
    expect(preview.extensions?.confirmation).toMatchObject({
      header: 'x-agent-confirm',
      fields: ['Mutation.finalizeFinancialStatements'],
    });
    // nothing was stored
    expect(await storedRow(year)).toMatchObject({ finalized: false, finalized_at: null });
    expect(await auditStep12(year)).toBeUndefined();
    expect(await auditLogOf(year)).toEqual([]);

    const confirmed = await finalize(year, null, agentYoga, {
      ...AGENT_HEADERS,
      'x-agent-confirm': preview.extensions!.confirmation!.token,
    });
    expect(confirmed.errors).toBeUndefined();
    expect(confirmed.data?.finalizeFinancialStatements).toMatchObject({ status: 'FINAL', year });
    expect(await storedRow(year)).toMatchObject({ finalized: true, finalized_by: USER_ID });
    expect(await auditStep12(year)).toMatchObject({ status: 'COMPLETED' });
  });
});
