import pg from 'pg';
import { expect, test } from '@playwright/test';
import { GLOBEX, TAGGABLE } from './data.js';
import { e2eDatabase } from './env.js';
import { HEADER_OPERATIONS } from './header-operations.js';
import { settle, trackChargesList, trackUrqlOperations } from './helpers.js';

/**
 * The pages that read the server through Relay send nothing through urql when they load: not for
 * themselves, not for the header around them, not for the lists their pickers offer. A query added
 * to one of them, or to the app's shell, belongs in Relay too (`src/relay/README.md`).
 */

type PageIds = { ownerId: string; businessId: string; taxCategoryId: string };
const month = TAGGABLE.firstDate.slice(0, 7);
const PAGES: readonly [name: string, url: (ids: PageIds) => string][] = [
  ['All Charges', () => '/charges'],
  ['The business page', ids => `/businesses/${ids.businessId}`],
  ['The tax category page', ids => `/tax-categories/${ids.taxCategoryId}`],
  ['The VAT report', ids => `/reports/vat-monthly/${month}?business=${ids.ownerId}`],
  ['The balance report', ids => `/reports/balance?business=${ids.ownerId}&from=${month}-01`],
];

let ids: PageIds;

test.beforeAll(async () => {
  const client = new pg.Client({ ...e2eDatabase, ssl: false });
  await client.connect();
  const one = async (sql: string, value: string): Promise<string> => {
    const { rows } = await client.query<{ id: string }>(sql, [value]);
    expect(rows.length, sql).toBeGreaterThan(0);
    return rows[0].id;
  };
  try {
    const ownerId = await one(
      'SELECT owner_id AS id FROM accounter_schema.charges WHERE user_description = $1',
      TAGGABLE.descriptions[0],
    );
    ids = {
      ownerId,
      businessId: await one(
        `SELECT id FROM accounter_schema.financial_entities WHERE name = $1 AND type = 'business'`,
        GLOBEX.counterparty,
      ),
      taxCategoryId: await one(
        `SELECT id FROM accounter_schema.financial_entities
         WHERE owner_id = $1 AND type = 'tax_category' ORDER BY name LIMIT 1`,
        ownerId,
      ),
    };
  } finally {
    await client.end();
  }
});

for (const [name, url] of PAGES) {
  test(`${name} loads without a request through urql`, async ({ page }) => {
    // Also starts the request count `settle` waits on.
    trackChargesList(page);
    const sent = trackUrqlOperations(page);
    await page.goto(url(ids));
    // The header reads its counts once the page's own requests are answered.
    await expect
      .poll(() => sent.all.some(operation => HEADER_OPERATIONS.has(operation)), {
        message: 'the header should have read its counts',
      })
      .toBe(true);
    await settle(page);

    expect(sent.urql).toEqual([]);
  });
}
