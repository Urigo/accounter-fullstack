import pg from 'pg';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { TAGGABLE } from './data.js';
import { e2eDatabase } from './env.js';
import {
  errorToasts,
  graphqlOperation,
  recordErrorToasts,
  trackUrqlOperations,
} from './helpers.js';

/**
 * The annual audit through its own forms: a step's status shows at once, in the step, in the count
 * of completed ones and in the steps that depend on it, with no second read of the page, and is
 * still there after a reload. Nothing goes out through urql, and no error is raised.
 */

/** Unique, so that a second run against the same database picks its own templates. */
const run = Date.now().toString(36);
const template = `audit ${run}`;
const unlocked = `unlocked ${run}`;
/** A year of its own: what other tests book does not change its counts. */
const YEAR = 2021;
const AUDIT = `/workflows/annual-audit/${YEAR}`;

async function inDatabase(sql: string, values: unknown[]): Promise<void> {
  const client = new pg.Client({ ...e2eDatabase, ssl: false });
  await client.connect();
  try {
    await client.query(sql, values);
  } finally {
    await client.end();
  }
}

const main = (page: Page) => page.getByRole('main').last();
/** The card of the step with this number and title. */
const step = (page: Page, title: string): Locator =>
  main(page)
    .locator('div.rounded-xl')
    .filter({ has: page.getByText(title, { exact: true }) })
    .last();
const completed = async (page: Page): Promise<number> =>
  Number(
    (
      await main(page)
        .getByText(/^\d+ of \d+$/)
        .innerText()
    ).split(' ')[0],
  );

let sent: ReturnType<typeof trackUrqlOperations>;
let operations: string[];

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  await inDatabase(
    `DELETE FROM accounter_schema.annual_audit_step_status WHERE year = ANY($1::int[])`,
    [[YEAR, YEAR - 1]],
  );
  await inDatabase(
    `INSERT INTO accounter_schema.dynamic_report_templates (name, owner_id, template)
     SELECT unnest($1::text[]), owner_id, '[]'
     FROM (SELECT owner_id FROM accounter_schema.charges WHERE user_description = $2 LIMIT 1) c`,
    [[template, unlocked], TAGGABLE.descriptions[0]],
  );
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(recordErrorToasts);
  sent = trackUrqlOperations(page);
  operations = [];
  page.on('request', request => {
    const operation = graphqlOperation(request)?.operationName;
    if (operation) operations.push(operation);
  });
  await page.goto(AUDIT);
  await expect(step(page, '10. Export Year-end Trial Balance')).toBeVisible();
});

test.afterEach(async ({ page }) => {
  expect(await errorToasts(page)).toEqual([]);
  expect(sent.urql).toEqual([]);
  expect(operations.filter(name => name === 'AnnualAuditQuery').length).toBeLessThanOrEqual(
    // Once for each time the page was loaded.
    operations.filter(name => name === 'SignedInUserProviderQuery').length,
  );
});

test('a step marked as done counts at once, and stays done until it is unmarked', async ({
  page,
}) => {
  const exported = step(page, '10. Export Year-end Trial Balance');
  // The year has no charges, so steps 1 and 2 are complete once checked, and step 7 follows them.
  const before = 3;
  await expect.poll(() => completed(page)).toBe(before);

  await exported.getByRole('button', { name: 'Mark as Done' }).click();
  await expect(exported).toContainText('Completed');
  await expect.poll(() => completed(page)).toBe(before + 1);

  await page.reload();
  await expect(exported).toContainText('Completed');
  await exported.getByRole('button', { name: 'Unmark' }).click();
  await expect(exported).toContainText('Pending');
  await expect.poll(() => completed(page)).toBe(before);
});

test('an approval of steps 1 and 2 completes step 7, notes included', async ({ page }) => {
  const revalidated = step(page, '7. Revalidate Pending Items');
  for (const [title, notes] of [
    ['1. Validate All Charges', 'Every charge was seen'],
    ['2. Check Pending Ledger Changes', 'Nothing to regenerate'],
  ] as const) {
    const card = step(page, title);
    await card.getByRole('button').first().click();
    const approval = main(page)
      .locator('div.rounded-xl')
      .filter({ hasText: /^Accountant Approval/ })
      .last();
    await approval.getByRole('combobox').click();
    await page.getByRole('option', { name: /^Completed$/i }).click();
    await approval.getByRole('textbox').fill(notes);
    await approval.getByRole('button', { name: 'Save Approval' }).click();
    await expect(card).toContainText(`Notes: ${notes}`);
    await expect(card).toContainText('Completed');
    // Closed again, so that the next approval on the page is the next step's.
    await card.getByRole('button').first().click();
  }
  await expect(revalidated).toContainText('Completed');

  await page.reload();
  await expect(step(page, '1. Validate All Charges')).toContainText('Every charge was seen');
  await expect(revalidated).toContainText('Completed');
});

test('a working template is picked in step 5 and locked in step 9', async ({ page }) => {
  await step(page, '5. Audit Main Process').getByRole('button').first().click();
  const working = main(page).getByTestId('slot-BALANCE_SHEET');
  await working.getByRole('combobox').click();
  await page.getByRole('option', { name: template }).click();
  await expect(working).toContainText(template);

  const final = step(page, '9. Save Final Dynamic Report Templates');
  await final.getByTestId('lock-working-templates').click();
  await expect(final.getByTestId('final-BALANCE_SHEET')).toContainText(`Locked: ${template}`);
  await expect(final).toContainText('In Progress');
  // Locked now, the other report's slot does not offer it any more.
  await main(page).getByTestId('slot-PROFIT_AND_LOSS').getByRole('combobox').click();
  await expect(page.getByRole('option', { name: unlocked })).toBeVisible();
  await expect(page.getByRole('option', { name: template })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // It is the baseline of the year after.
  await page.goto(`/workflows/annual-audit/${YEAR + 1}`);
  await step(page, '5. Audit Main Process').getByRole('button').first().click();
  await expect(main(page).getByTestId('slot-BALANCE_SHEET')).toContainText(template);
});

test('the lock dialog checks the ledger each time it opens', async ({ page }) => {
  const lock = step(page, '8. Lock Ledger').getByRole('button', { name: 'Lock Ledger' });
  for (const times of [1, 2]) {
    await lock.click();
    await expect(page.getByRole('dialog')).toContainText(
      /have their ledger|not ready to be locked/,
    );
    expect(operations.filter(name => name === 'Step08LedgerLockReadinessQuery')).toHaveLength(
      times,
    );
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});
