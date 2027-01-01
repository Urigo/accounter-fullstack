import pg from 'pg';
import { expect, test, type Page } from '@playwright/test';
import { GLOBEX, TAGGABLE, TRIP, WORKER } from './data.js';
import { e2eDatabase } from './env.js';
import { graphqlOperation, isRelayRequest, onBlocked } from './helpers.js';

/**
 * Every screen opens: each address of the app, and every tab on it, in a production build against
 * the real server. A screen fails when it throws, shows the error page, gets a GraphQL error or needs
 * something the site's security headers block, and one that moved to Relay when it asks for something
 * through urql.
 *
 * It says nothing about what a screen shows; it is here for a change that touches all of them, such
 * as a shared hook or a dependency upgrade. A new address belongs in `SCREENS`.
 */

type Ids = {
  owner: string;
  business: string;
  taxCategory: string;
  charge: string;
  worker: string;
  trip: string;
};

const month = TAGGABLE.firstDate.slice(0, 7);
const year = month.slice(0, 4);

const SCREENS: Record<string, (ids: Ids) => string[]> = {
  'charges and documents': ({ charge }) => [
    '/charges',
    '/charges/missing-info',
    '/charges/ledger-validation',
    '/charges/discussions',
    '/charges/matching',
    '/charges/manual-automations',
    `/charges/${charge}`,
    '/documents',
    '/documents/issue-document',
    '/documents/issue-documents',
    '/documents/receipts-to-issue',
    '/accountant-approvals',
  ],
  'businesses and tax categories': ({ owner, business, taxCategory }) => [
    '/businesses',
    '/businesses/ledger',
    '/businesses/contracts',
    '/businesses/transfer-beneficiaries',
    `/businesses/${business}`,
    `/businesses/${business}/ledger`,
    `/businesses/${owner}`,
    `/businesses/${owner}/auth-management`,
    '/tax-categories',
    `/tax-categories/${taxCategory}`,
    `/tax-categories/${taxCategory}/ledger`,
    '/sort-codes',
    '/tags',
    '/classification',
  ],
  reports: () => [
    '/reports/trial-balance',
    '/reports/dynamic-report',
    `/reports/vat-monthly/${month}`,
    `/reports/profit-and-loss?year=${year}`,
    `/reports/tax?year=${year}`,
    `/reports/tax/document?year=${year}`,
    '/reports/depreciation',
    '/reports/annual-revenue',
    '/reports/shaam-6111',
    `/reports/1214?year=${year}`,
    `/reports/1322?year=${year}`,
    `/reports/1323?year=${year}`,
    `/reports/1344?year=${year}`,
    `/reports/901a?year=${year}`,
    `/reports/973?year=${year}`,
    `/reports/financial-statements?year=${year}`,
    '/reports/irs-codes',
    '/reports/yearly-ledger',
    `/reports/corporate-tax-ruling-compliance/${year}`,
    '/reports/balance',
    '/reports/cpi-calculator',
    '/reports/securities-semi-annual',
    '/reports/validate-reports',
  ],
  payroll: ({ worker }) => [
    '/salaries',
    '/workers',
    `/workers/${worker}`,
    '/payroll',
    '/payroll/audit',
    `/payroll/${month}`,
    '/pensions',
    '/me/payroll',
  ],
  'employee expenses and NetSuite': () => [
    '/expenses',
    '/expenses/settings',
    '/me/expenses',
    '/netsuite',
    '/netsuite/payments',
    '/netsuite/travel-report',
    '/netsuite/bank-feed',
    '/netsuite/settings',
  ],
  'annual audit': () => [
    '/workflows/annual-audit',
    `/workflows/annual-audit/${year}`,
    '/securities/year-end-prices',
    `/securities/year-end-prices?year=${year}`,
  ],
  'trips, securities and the rest': ({ trip, worker }) => [
    '/business-trips',
    `/business-trips/${trip}`,
    `/business-trips/${trip}/travellers/${worker}`,
    '/bank-deposits',
    '/securities',
    '/account',
    '/admin',
    '/admin/agent-feedback',
  ],
};

/** The groups whose screens read everything through Relay (`src/relay/README.md`): none may go back. */
const ON_RELAY: ReadonlySet<string> = new Set([
  'reports',
  'payroll',
  'annual audit',
  'employee expenses and NetSuite',
]);

/** What the server answers for setup the seeded business does not have; the screens say so. */
const NOT_SEEDED = [
  'No tax rate for year',
  'No mailing address',
  // One entry per index: its code and month follow.
  'Price index ',
  'NetSuite credentials not configured',
];

/** How many screens are open at once. */
const PAGES = 2;

let ids: Ids;

test.beforeAll(async () => {
  const client = new pg.Client({ ...e2eDatabase, ssl: false });
  await client.connect();
  try {
    const { rows } = await client.query<Ids>(
      `SELECT c.id AS charge, c.owner_id AS owner,
         (SELECT id FROM accounter_schema.financial_entities
          WHERE name = $2 AND type = 'business') AS business,
         (SELECT id FROM accounter_schema.financial_entities
          WHERE owner_id = c.owner_id AND type = 'tax_category' ORDER BY name LIMIT 1) AS "taxCategory",
         (SELECT business_id FROM accounter_schema.employees WHERE last_name = $3) AS worker,
         (SELECT id FROM accounter_schema.business_trips WHERE name = $4) AS trip
       FROM accounter_schema.charges c WHERE c.user_description = $1 LIMIT 1`,
      [TAGGABLE.descriptions[0], GLOBEX.counterparty, WORKER.lastName, TRIP.name],
    );
    ids = rows[0];
  } finally {
    await client.end();
  }
});

/** Collects what goes wrong on the page, and tells when it stopped asking the server for things. */
function watch(page: Page, onRelay: boolean) {
  const problems: string[] = [];
  let screen = '';
  let open = 0;
  let last = Date.now();
  const ended = (): void => {
    open = Math.max(0, open - 1);
    last = Date.now();
  };
  const add = (problem: string): void => {
    problems.push(`${screen}: ${problem}`);
  };
  page.on('pageerror', error => add(error.message));
  onBlocked(page, add);
  page.on('request', request => {
    const operation = graphqlOperation(request);
    if (operation) {
      open++;
      last = Date.now();
      if (onRelay && !isRelayRequest(request)) {
        add(`${operation.operationName} went out through urql`);
      }
    }
  });
  page.on('requestfailed', request => {
    if (graphqlOperation(request)) ended();
  });
  page.on('response', async response => {
    const operation = graphqlOperation(response.request());
    if (!operation) return;
    // Gone when the test already moved on to the next screen.
    const body = await response.text().catch(() => '');
    const error = body.match(/"errors":\[\{.*?"message":"([^"]*)/)?.[1];
    if (error && !NOT_SEEDED.some(message => error.startsWith(message))) {
      add(`${operation.operationName} answered with "${error}"`);
    }
    ended();
  });
  return {
    problems,
    async open(url: string): Promise<void> {
      screen = url;
      open = 0;
      await page.goto(url);
      await this.quiet();
    },
    async quiet(): Promise<void> {
      last = Date.now();
      await expect
        .poll(() => open === 0 && Date.now() - last > 300, { message: `${screen} keeps loading` })
        .toBe(true);
      // The words of `ErrorBoundary`, whatever went wrong.
      const title =
        /^(Unexpected Error|Page Not Found|Unauthorized|Forbidden|Server Error|Error \d+)/;
      if (await page.getByText(title).count()) {
        add('shows the error page');
      }
    },
  };
}

/** Opens the screens left in the queue, one after another, and clicks through the tabs of each. */
async function visit(page: Page, queue: string[], onRelay: boolean): Promise<string[]> {
  const app = watch(page, onRelay);
  for (let url = queue.shift(); url; url = queue.shift()) {
    await app.open(url);
    const tabs = page.getByRole('main').last().getByRole('tab');
    for (let i = 0; i < (await tabs.count()); i++) {
      if (await tabs.nth(i).isEnabled()) {
        await tabs.nth(i).click();
        await app.quiet();
      }
    }
  }
  return app.problems;
}

for (const [group, screens] of Object.entries(SCREENS)) {
  test(`every screen opens: ${group}`, async ({ context }) => {
    test.setTimeout(120_000);
    const queue = screens(ids);
    const problems = await Promise.all(
      Array.from({ length: PAGES }, async () =>
        visit(await context.newPage(), queue, ON_RELAY.has(group)),
      ),
    );
    expect(problems.flat()).toEqual([]);
  });
}
