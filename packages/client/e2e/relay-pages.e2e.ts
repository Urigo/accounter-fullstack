import pg from 'pg';
import { expect, test } from '@playwright/test';
import { DISCUSSED, GLOBEX, TAGGABLE } from './data.js';
import { e2eDatabase } from './env.js';
import { HEADER_OPERATIONS } from './header-operations.js';
import {
  chargeRow,
  chargesUrl,
  expectCharges,
  groupFilter,
  settle,
  trackChargesList,
  trackUrqlOperations,
} from './helpers.js';

/**
 * The pages that read the server through Relay send nothing through urql when they load: not for
 * themselves, not for the header around them, not for the lists their pickers offer. A query added
 * to one of them, or to the app's shell, belongs in Relay too (`src/relay/README.md`).
 *
 * Nor does what a charge opens into: its sections, and the dialogs of its actions menu.
 *
 * Nor does a save, on any page.
 */

type PageIds = { ownerId: string; businessId: string; taxCategoryId: string };
const month = TAGGABLE.firstDate.slice(0, 7);
const PAGES: readonly [name: string, url: (ids: PageIds) => string][] = [
  ['All Charges', () => '/charges'],
  ['The business page', ids => `/businesses/${ids.businessId}`],
  ['The tax category page', ids => `/tax-categories/${ids.taxCategoryId}`],
  ['The VAT report', ids => `/reports/vat-monthly/${month}?business=${ids.ownerId}`],
  ['The contracts page', () => '/businesses/contracts'],
  ['Issue Monthly Documents', () => '/documents/issue-documents'],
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

test('a charge’s details and dialogs load without a request through urql', async ({ page }) => {
  // On the charge with an invoice, and discussions on it and on its invoice.
  const [charge, another] = DISCUSSED.descriptions as [string, string];
  trackChargesList(page);
  const sent = trackUrqlOperations(page);
  await page.goto(chargesUrl(groupFilter(DISCUSSED)));
  await expectCharges(page, DISCUSSED.descriptions);
  const row = chargeRow(page, charge).first();

  /** Waits for the answer to a query, which `open` makes the page send. */
  const reads = async (query: string, open: () => Promise<void>): Promise<void> => {
    const answer = page.waitForResponse(
      response => response.request().postDataJSON()?.operationName === query,
    );
    await open();
    const { errors } = (await (await answer).json()) as { errors?: unknown };
    expect(errors, query).toBeUndefined();
  };
  const choose = async (action: string): Promise<void> => {
    await row.getByRole('button', { name: 'Charge actions' }).click();
    await page.getByRole('menuitem', { name: action, exact: true }).click();
  };
  const closeDialog = async (): Promise<void> => {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };

  await reads('ChargeDiscussionsSectionQuery', () =>
    row.getByRole('button', { name: 'Expand info' }).click(),
  );
  await expect(
    page.locator('[data-charge-discussions] [data-discussion-id]').first(),
  ).toBeVisible();
  // The other charge has no document, so matches are offered for it.
  await chargeRow(page, another).first().getByRole('button', { name: 'Expand info' }).click();
  await reads('ChargeMatchesQuery', () =>
    page.getByRole('button', { name: 'Charge Matches' }).click(),
  );

  await reads('StartChargeDiscussionDialogQuery', () => choose('Start Discussion'));
  await closeDialog();
  await reads('DepreciationQuery', () => choose('Depreciation'));
  await closeDialog();
  await reads('DeleteChargeButtonQuery', () => choose('Delete Charge'));
  await expect(page.getByRole('dialog')).toContainText('will be deleted with it');
  await closeDialog();

  await row.getByRole('checkbox', { name: 'Select row' }).check();
  await chargeRow(page, another).first().getByRole('checkbox', { name: 'Select row' }).check();
  await reads('UseFetchMultipleChargesQuery', () =>
    page.locator('[data-slot="dialog-trigger"]:has(svg.lucide-merge):enabled').click(),
  );
  await expect(page.getByRole('dialog').getByRole('checkbox').first()).toBeVisible();
  await closeDialog();

  expect(sent.urql).toEqual([]);
});

test('a save goes out without a request through urql', async ({ page }) => {
  const [charge] = TAGGABLE.descriptions as [string];
  trackChargesList(page);
  const sent = trackUrqlOperations(page);
  await page.goto(chargesUrl(groupFilter(TAGGABLE)));
  const row = chargeRow(page, charge).first();
  const option = (name: string) => row.getByRole('radio', { name, exact: true });
  // Whichever status the charge has now, set another.
  const status = (await option('Approved').isChecked()) ? 'Pending' : 'Approved';

  await option(status).click();

  await expect(option(status)).toBeChecked();
  await settle(page);
  expect(sent.all).toContain('UseUpdateChargeAccountantApprovalMutation');
  expect(sent.urql).toEqual([]);
});
