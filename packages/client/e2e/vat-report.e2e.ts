import pg from 'pg';
import { expect, test, type Page } from '@playwright/test';
import { TAGGABLE } from './data.js';
import { e2eDatabase } from './env.js';
import {
  chargeRow,
  errorToasts,
  recordErrorToasts,
  settle,
  trackChargesList,
  trackOperations,
} from './helpers.js';

/**
 * The VAT monthly report (`/reports/vat-monthly`) against the real server and database.
 *
 * The page reads through Relay alone: one query for the report, whose parts read it through
 * fragments, and every edit its rows make goes through a Relay mutation whose answer updates the
 * store. These tests count the operations that leave the page to keep it that way.
 *
 * The seed has no VAT documents, so the month's income and expenses are empty and its charges are
 * listed by the report's charge tables; merging across tables is not covered here.
 */

const [CHARGE] = TAGGABLE.descriptions as [string];

/** The urql operations the page sent before it moved to Relay. None may come back. */
const URQL_PAGE_OPERATIONS = [
  'VatMonthlyReport',
  'GeneratePCN',
  'UseGetAdminBusinessesQuery',
  'FetchMultipleCharges',
  'UpdateChargeAccountantApproval',
  'UpdateCharge',
  'BatchUpdateChargesTags',
  'BatchUpdateChargesAccountantApproval',
  'MergeCharges',
];

let reportUrl: string;
let legacyReportUrl: string;

/** The lists the page fetches only when their section is opened. */
const LAZY_LIST_OPERATIONS = ['BusinessTripsTableQuery', 'MiscTableGroupQuery'];

test.beforeAll(async () => {
  // The report is the admin business's: the owner of the seeded charges.
  const client = new pg.Client({ ...e2eDatabase, ssl: false });
  await client.connect();
  try {
    const { rows } = await client.query<{ owner_id: string }>(
      'SELECT owner_id FROM accounter_schema.charges WHERE user_description = $1',
      [CHARGE],
    );
    expect(rows).toHaveLength(1);
    const ownerId = rows[0].owner_id;
    const month = TAGGABLE.firstDate.slice(0, 7);
    reportUrl = `/reports/vat-monthly/${month}?business=${ownerId}`;
    legacyReportUrl = `/reports/vat-monthly?vatMonthlyReportFilters=${encodeURIComponent(
      encodeURIComponent(
        JSON.stringify({ financialEntityId: ownerId, monthDate: TAGGABLE.firstDate }),
      ),
    )}`;
  } finally {
    await client.end();
  }
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(recordErrorToasts);
});

test.afterEach(async ({ page }) => {
  expect(await errorToasts(page)).toEqual([]);
});

/** Opens the report and waits for every request the load sends. */
async function openReport(page: Page): Promise<string[]> {
  // Also starts the request count `settle` waits on; the report sends no All Charges list.
  trackChargesList(page);
  const operations = trackOperations(page);
  await page.goto(reportUrl);
  await expect(page.getByRole('button', { name: 'Generate PCN874 file' })).toBeVisible();
  await settle(page);
  return operations;
}

/**
 * Opens the three groups of other charges, each fetched as it opens, until the seeded charge shows:
 * it has no VAT document, so it is in one of them unless it is in "To fix before filing".
 */
async function openOtherCharges(page: Page): Promise<void> {
  for (const group of ['to do', 'half done', 'done']) {
    await page.getByRole('button', { name: new RegExp(`^Other charges: ${group}\\b`) }).click();
  }
  await expect(chargeRow(page, CHARGE)).toBeVisible();
  await settle(page);
}

/** The row's status segment for `status`: all three are shown, and one click sets one. */
const statusSegment = (page: Page, status: string) =>
  chargeRow(page, CHARGE).getByRole('radio', { name: status, exact: true });

test.describe('VAT monthly report', () => {
  // The edit changes its charge and the database is seeded once per run, so a retry would start
  // from the changed data.
  test.describe.configure({ retries: 0 });

  test('loads with one report query, nothing through urql and no closed list', async ({ page }) => {
    const operations = await openReport(page);

    expect(operations.filter(name => name === 'VatMonthlyReportQuery')).toHaveLength(1);
    expect(operations.filter(name => URQL_PAGE_OPERATIONS.includes(name))).toEqual([]);
    expect(operations.filter(name => LAZY_LIST_OPERATIONS.includes(name))).toEqual([]);

    // Each group of other charges is read when it opens, and only then.
    await openOtherCharges(page);
    expect(operations.filter(name => name === 'MiscTableGroupQuery')).toHaveLength(3);
    expect(operations.filter(name => name === 'VatMonthlyReportQuery')).toHaveLength(1);
  });

  test('an old link opens the same month at its new address', async ({ page }) => {
    await page.goto(legacyReportUrl);
    await expect(page).toHaveURL(
      new RegExp(`/reports/vat-monthly/${TAGGABLE.firstDate.slice(0, 7)}(\\?|$)`),
    );
    await expect(page.getByRole('button', { name: 'Generate PCN874 file' })).toBeVisible();
  });

  test('an accountant status edit goes through Relay and shows without a refetch', async ({
    page,
  }) => {
    const operations = await openReport(page);
    await openOtherCharges(page);
    // Whichever status the charge has now, set another.
    const current = await chargeRow(page, CHARGE)
      .getByRole('radio', { checked: true })
      .getAttribute('aria-label');
    const next = current === 'Approved' ? 'Pending' : 'Approved';
    const before = operations.length;

    await statusSegment(page, next).click();
    await expect(statusSegment(page, next)).toHaveAttribute('aria-checked', 'true');
    await settle(page);

    // The pointer resting on the row prefetches its details; that request is not the edit's.
    const ofTheEdit = operations.slice(before).filter(name => name !== 'ChargeExpansionQuery');
    // The new status goes into the store: neither the row nor the report is read again. (In the
    // seed the charge is in "To fix before filing"; an edit in a group of other charges also
    // re-reads the open groups and their counts, see misc-table.test.tsx.)
    expect(ofTheEdit).toEqual(['UseUpdateChargeAccountantApprovalMutation']);
  });

  test('reads the previous month only when asked to', async ({ page }) => {
    const operations = await openReport(page);
    expect(operations).not.toContain('MonthComparisonPreviousQuery');
    await expect(page.getByText('No payment or refund found yet')).toBeVisible();

    await page.getByRole('button', { name: 'Show the previous month' }).click();
    await expect(page.getByText("Previous month's total VAT")).toBeVisible();
    await expect(page.getByText(/^Change: /)).toBeVisible();
    await settle(page);
    expect(operations.filter(name => name === 'MonthComparisonPreviousQuery')).toHaveLength(1);
  });
});
