import pg from 'pg';
import { expect, test, type Page } from '@playwright/test';
import { TAGGABLE } from './data.js';
import { e2eDatabase } from './env.js';
import {
  errorToasts,
  recordErrorToasts,
  settle,
  trackChargesList,
  trackOperations,
} from './helpers.js';

/**
 * The balance report (`/reports/balance`) against the real server and database.
 *
 * The page asks for sums, not for transactions: one small query, started by the route. A period's
 * transactions are read when it opens, or when the pointer rests on it. These tests count the
 * operations that leave the page to keep it that way.
 */

/** What the page sent through urql before it moved to Relay. None may come back. */
const URQL_PAGE_OPERATIONS = [
  'BalanceReportScreen',
  'BalanceReportExtendedTransactions',
  'AllAdminBusinesses',
  'AllFinancialEntities',
  'AllFinancialAccounts',
];

const month = TAGGABLE.firstDate.slice(0, 7);
const from = `${month}-01`;
/** The month on the chart's axis, such as "Oct '25". */
const monthLabel = `${new Date(`${from}T00:00:00Z`).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} '${month.slice(2, 4)}`;
let ownerId: string;

test.beforeAll(async () => {
  const client = new pg.Client({ ...e2eDatabase, ssl: false });
  await client.connect();
  try {
    const { rows } = await client.query<{ owner_id: string }>(
      'SELECT owner_id FROM accounter_schema.charges WHERE user_description = $1',
      [TAGGABLE.descriptions[0]],
    );
    expect(rows).toHaveLength(1);
    ownerId = rows[0].owner_id;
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

const sent = (operations: string[], name: string): number =>
  operations.filter(operation => operation === name).length;
const periodRow = (page: Page) => page.locator(`#balance-period-${month}`);

async function openReport(page: Page, search = ''): Promise<string[]> {
  // Also starts the request count `settle` waits on; the report sends no All Charges list.
  trackChargesList(page);
  const operations = trackOperations(page);
  await page.goto(`/reports/balance?business=${ownerId}&from=${from}${search}`);
  await expect(periodRow(page)).toBeVisible();
  await settle(page);
  return operations;
}

test.describe('Balance report', () => {
  test('loads with one query and no transactions', async ({ page }) => {
    const operations = await openReport(page);
    expect(sent(operations, 'BalanceReportQuery')).toBe(1);
    expect(sent(operations, 'PeriodPanelQuery')).toBe(0);
    expect(sent(operations, 'BalanceReportFiltersQuery')).toBe(0);
    expect(operations.filter(name => URQL_PAGE_OPERATIONS.includes(name))).toEqual([]);
  });

  test('a period opens under its row, once fetched, and from its link', async ({ page }) => {
    const operations = await openReport(page);
    await periodRow(page).click();
    await expect(page.getByText('Largest first. Each row links to its charge.')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`open=${month}`));
    await settle(page);
    // The pointer resting on the row and the click share one request, and the sums stay.
    expect(sent(operations, 'PeriodPanelQuery')).toBe(1);
    expect(sent(operations, 'BalanceReportQuery')).toBe(1);

    await page.reload();
    await expect(page.getByText('Largest first. Each row links to its charge.')).toBeVisible();
    await periodRow(page).click();
    await expect(page.getByText('Largest first. Each row links to its charge.')).toBeHidden();
  });

  test('the page scrolls back to its top after the chart brought a period into view', async ({
    page,
  }) => {
    // The whole chart is in view, and the periods are below the fold.
    await page.setViewportSize({ width: 1200, height: 920 });
    await openReport(page);
    const title = page.getByRole('heading', { name: 'Balance Report' });
    const top = (await title.boundingBox())?.y;

    // The chart takes a click anywhere above a period. The seed has no exchange rates, so its bars
    // have no height to aim at.
    const label = page.getByText(monthLabel, { exact: true });
    await expect(label).toBeInViewport();
    const box = await label.boundingBox();
    await page.mouse.click(box!.x + box!.width / 2, box!.y - 60);
    await expect(page.getByText('Largest first. Each row links to its charge.')).toBeInViewport();
    await expect.poll(async () => (await title.boundingBox())?.y).toBeLessThan(0);

    await page.mouse.wheel(0, -10_000);
    await expect.poll(async () => (await title.boundingBox())?.y).toBe(top);
  });

  test.describe('on a touch screen', () => {
    test.use({ hasTouch: true });

    test('a tap on the chart opens the period under it', async ({ page }) => {
      await page.setViewportSize({ width: 1200, height: 920 });
      await openReport(page);
      const box = await page.getByText(monthLabel, { exact: true }).boundingBox();
      await page.touchscreen.tap(box!.x + box!.width / 2, box!.y - 60);
      await expect(page).toHaveURL(new RegExp(`open=${month}`));
    });
  });

  test('the filters read their lists when they open', async ({ page }) => {
    const operations = await openReport(page);
    await page.getByRole('button', { name: 'More filters' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await settle(page);
    expect(sent(operations, 'BalanceReportFiltersQuery')).toBe(1);
    expect(operations.filter(name => URQL_PAGE_OPERATIONS.includes(name))).toEqual([]);
  });

  test('an old link opens the same report at its new address', async ({ page }) => {
    const filter = {
      ownerId,
      fromDate: from,
      toDate: `${month}-28`,
      period: 'Quarterly',
      filterFinancialAccounts: false,
    };
    await page.goto(
      `/reports/balance?balanceReportFilters=${encodeURIComponent(
        encodeURIComponent(JSON.stringify(filter)),
      )}`,
    );
    await expect(page).toHaveURL(
      new RegExp(`from=${from}&to=${month}-28&period=quarterly&ownTransfers=show$`),
    );
    await expect(page.getByText('Counting transfers between own accounts')).toBeVisible();
  });
});
