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
/** A later year, with a ledger record on an account that has no sort code; the seeded books start after it. */
const LEDGER_YEAR = 2023;
/** A year whose only charge is the one the step 4 test generates. */
const CHARGES_YEAR = 2019;
const generatedCharge = `Revaluation charge for ${CHARGES_YEAR}-12-31`;
const unsorted = `unsorted ${run}`;
const sortCode = { key: 100_000 + (Date.now() % 800_000), name: `expenses ${run}` };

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

/** The charge the step 4 test generates, with all that hangs on it. */
async function removeGeneratedCharge(): Promise<void> {
  const generated = `SELECT id FROM accounter_schema.charges WHERE user_description = $1`;
  for (const table of ['year_end_financial_charges', 'charge_tags', 'ledger_records']) {
    await inDatabase(`DELETE FROM accounter_schema.${table} WHERE charge_id IN (${generated})`, [
      generatedCharge,
    ]);
  }
  await inDatabase(`DELETE FROM accounter_schema.charges WHERE user_description = $1`, [
    generatedCharge,
  ]);
}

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
  await inDatabase(
    `WITH charge AS (
       SELECT id, owner_id FROM accounter_schema.charges WHERE user_description = $1 LIMIT 1
     ), code AS (
       INSERT INTO accounter_schema.sort_codes (key, name, default_irs_code, owner_id)
       SELECT $2::int, $3, 3511, owner_id FROM charge
     ), account AS (
       INSERT INTO accounter_schema.financial_entities (type, owner_id, name)
       SELECT 'tax_category', owner_id, $4 FROM charge RETURNING id, owner_id
     ), category AS (
       INSERT INTO accounter_schema.tax_categories (id, owner_id) SELECT id, owner_id FROM account
     )
     INSERT INTO accounter_schema.ledger_records
       (owner_id, charge_id, debit_entity1, debit_local_amount1, currency, invoice_date, value_date, description)
     SELECT charge.owner_id, charge.id, account.id, 250, 'ILS', $5::date, $5::date, $4
     FROM charge, account`,
    [TAGGABLE.descriptions[0], sortCode.key, sortCode.name, unsorted, `${LEDGER_YEAR}-05-01`],
  );
  // The year was locked with 200 on that account (kept as credit minus debit); the books say 250.
  await inDatabase(
    `WITH unexplained AS (
       DELETE FROM accounter_schema.annual_audit_step_status WHERE year = $1::int + 1 AND step_id = '3'
     )
     INSERT INTO accounter_schema.ledger_year_end_balances (owner_id, year, balances, ledger_lock)
     SELECT owner_id, $1::int, jsonb_build_object(id::text, -200), make_date($1::int, 12, 31)
     FROM accounter_schema.financial_entities WHERE name = $2
     ON CONFLICT (owner_id, year) DO UPDATE SET balances = EXCLUDED.balances`,
    [LEDGER_YEAR, unsorted],
  );
  await removeGeneratedCharge();
  // Every generated year-end charge carries this tag.
  await inDatabase(
    `INSERT INTO accounter_schema.tags (name, owner_id)
     SELECT 'financial', owner_id
     FROM (SELECT owner_id FROM accounter_schema.charges WHERE user_description = $1 LIMIT 1) c
     WHERE NOT EXISTS (
       SELECT FROM accounter_schema.tags t WHERE t.name = 'financial' AND t.owner_id = c.owner_id
     )`,
    [TAGGABLE.descriptions[0]],
  );
});

test.afterAll(async () => {
  await removeGeneratedCharge();
  await inDatabase(`DELETE FROM accounter_schema.tags WHERE name = $1`, ['financial']);
  // The other tests' charges have no ledger.
  await inDatabase(`DELETE FROM accounter_schema.ledger_records WHERE description = $1`, [
    unsorted,
  ]);
  await inDatabase(`DELETE FROM accounter_schema.ledger_year_end_balances WHERE year = $1`, [
    LEDGER_YEAR,
  ]);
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
  // The year has no charges and no ledger, so steps 1, 2 and 5a are complete once checked, and step
  // 7 follows the first two.
  const before = 4;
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
    const approval = card.locator('div.rounded-xl').filter({ hasText: /^Accountant Approval/ });
    await approval.getByRole('combobox').click();
    await page.getByRole('option', { name: /^Completed$/i }).click();
    await approval.getByRole('textbox').fill(notes);
    await approval.getByRole('button', { name: 'Save Approval' }).click();
    await expect(card).toContainText(`Notes: ${notes}`);
    await expect(card).toContainText('Completed');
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

test('a sort code set in step 5a takes the account off its list', async ({ page }) => {
  await page.goto(`/workflows/annual-audit/${LEDGER_YEAR}`);
  const codes = step(page, '5a. Validate Tax Categories & Business Codes');
  const account = codes.getByRole('listitem').filter({ hasText: unsorted });
  await expect(account).toContainText('250.00');
  await expect(codes).toContainText('1 without a sort code');
  await expect(codes).toContainText('Pending');

  await account.getByRole('button', { name: 'Set sort code' }).click();
  await page.getByRole('option', { name: sortCode.name }).click();
  await expect(account).toHaveCount(0);
  await expect(codes).toContainText('0 without a sort code');
  await expect(codes).toContainText('Completed');

  // The year before has a check of its own, with nothing in its ledger.
  await page.goto(`/workflows/annual-audit/${LEDGER_YEAR - 1}`);
  await expect(codes).toContainText('0 without a sort code');
});

test('step 3 is approved once each opening balance difference is explained', async ({ page }) => {
  await page.goto(`/workflows/annual-audit/${LEDGER_YEAR + 1}`);
  const opening = step(page, '3. Verify Opening Balance');
  await opening.getByRole('button').first().click();
  const difference = main(page)
    .getByTestId('opening-balance-difference')
    .filter({ hasText: unsorted });
  await expect(difference).toContainText('Needs an explanation');
  await expect(difference).toContainText('50.00');
  // Later steps have an approval form on the page as well.
  const approval = main(page)
    .locator('div.rounded-xl')
    .filter({ hasText: /^Accountant Approval/ })
    .first();
  await expect(approval).toContainText('1 difference has no explanation');
  await approval.getByRole('combobox').click();
  await expect(page.getByRole('option', { name: /^Completed$/i })).toBeDisabled();
  await page.keyboard.press('Escape');

  await difference.getByRole('textbox').fill('Posted after the lock');
  await difference.getByRole('button', { name: 'Save explanation' }).click();
  await expect(difference).toContainText('Explained');
  await expect(approval).not.toContainText('no explanation');

  await approval.getByRole('combobox').click();
  await page.getByRole('option', { name: /^Completed$/i }).click();
  await approval.getByRole('button', { name: 'Save Approval' }).click();
  await expect(opening).toContainText('Completed');

  await page.reload();
  await expect(opening).toContainText('Completed');
});

test('step 4 checks the ledger of a charge as soon as it is generated', async ({ page }) => {
  await page.goto(`/workflows/annual-audit/${CHARGES_YEAR}`);
  const charges = step(page, '4. Generate Financial Charges');
  await charges.getByRole('button').first().click();
  const row = charges.locator('div.rounded-lg').filter({ hasText: /^Revaluation Charge/ });
  await expect(row).toContainText('Missing');

  await row.getByRole('button', { name: 'Generate', exact: true }).click();
  // Nothing to revalue: its empty ledger is what a fresh generation gives.
  await expect(row).toContainText('Up to date');
  await expect(row.getByRole('link', { name: 'View' })).toBeVisible();
  // The other required charge is still missing.
  await expect(charges).toContainText('In Progress');

  await page.reload();
  await charges.getByRole('button').first().click();
  await expect(row).toContainText('Up to date');
});
