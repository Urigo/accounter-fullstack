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
 * The page asks for sums, not for transactions: one small query, started by the route, and one more
 * for what is behind them. A period's transactions are read when it opens, or when the pointer
 * rests on it, and the year before when it is asked for. These tests count the operations that
 * leave the page to keep it that way.
 */

/** What the page sent through urql before it moved to Relay. None may come back. */
const URQL_PAGE_OPERATIONS = [
  'BalanceReportScreen',
  'BalanceReportExtendedTransactions',
  'UseGetAdminBusinessesQuery',
  'UseGetFinancialEntitiesQuery',
  'UseGetFinancialAccountsQuery',
];

const month = TAGGABLE.firstDate.slice(0, 7);
const from = `${month}-01`;
/** The month on the chart's axis, such as "Oct '25". */
const monthLabel = `${new Date(`${from}T00:00:00Z`).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} '${month.slice(2, 4)}`;
/** The line over an open period's transactions. */
const TRANSACTIONS_HINT = 'Largest first. A row opens its charge.';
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
  test('loads its figures with one query, and no transactions', async ({ page }) => {
    const operations = await openReport(page);
    expect(sent(operations, 'BalanceReportQuery')).toBe(1);
    expect(sent(operations, 'BalanceReportDetailsRangeQuery')).toBe(1);
    expect(sent(operations, 'BalanceReportYearBeforeQuery')).toBe(0);
    expect(sent(operations, 'BalanceReportDetailsPeriodQuery')).toBe(0);
    expect(sent(operations, 'FilterOptionsQuery')).toBe(0);
    expect(operations.filter(name => URQL_PAGE_OPERATIONS.includes(name))).toEqual([]);
  });

  test('a period opens under its row, once fetched, and from its link', async ({ page }) => {
    const operations = await openReport(page);
    await periodRow(page).click();
    await expect(page.getByText(TRANSACTIONS_HINT)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`open=${month}`));
    await settle(page);
    // The pointer resting on the row and the click share one request, and the sums stay.
    expect(sent(operations, 'BalanceReportDetailsPeriodQuery')).toBe(1);
    expect(sent(operations, 'BalanceReportQuery')).toBe(1);

    await page.reload();
    await expect(page.getByText(TRANSACTIONS_HINT)).toBeVisible();
    await periodRow(page).click();
    await expect(page.getByText(TRANSACTIONS_HINT)).toBeHidden();
  });

  test('a transaction opens its charge under its row', async ({ page }) => {
    await openReport(page, `&open=${month}`);
    const transaction = page.locator('tr[data-charge-id]').first();
    await transaction.locator('td').nth(3).click();
    await expect(transaction.getByRole('button', { expanded: true })).toBeVisible();
    // The charge's own sections, as on All Charges, without leaving the report.
    await expect(page.getByRole('button', { name: /^Transactions/ }).first()).toBeVisible();
    await expect(page).toHaveURL(/\/reports\/balance/);
  });

  test('a counterparty of the breakdown narrows the report, and its chip widens it', async ({
    page,
  }) => {
    const operations = await openReport(page);
    const narrow = page.getByRole('button', { name: /^Show only / }).first();
    const name = (await narrow.textContent())!;
    await narrow.click();
    await expect(page).toHaveURL(/counterparties=/);
    const chips = page.getByRole('list', { name: 'Filters' });
    await expect(chips.getByText(`Only ${name}`)).toBeVisible();
    await settle(page);
    expect(sent(operations, 'BalanceReportQuery')).toBe(2);

    await chips.getByRole('button', { name: `Remove the filter: Only ${name}` }).click();
    await expect(chips).toBeHidden();
    await expect(page).not.toHaveURL(/counterparties=/);
  });

  test('the year before is read when it is asked for', async ({ page }) => {
    const operations = await openReport(page);
    const compare = page.getByRole('button', { name: 'Compare with the year before' });
    await compare.click();
    await expect(page).toHaveURL(/compare=year-before/);
    await expect(page.getByText('The year before', { exact: true })).toBeVisible();
    await settle(page);
    expect(sent(operations, 'BalanceReportYearBeforeQuery')).toBe(1);
    // What was counted did not change.
    expect(sent(operations, 'BalanceReportQuery')).toBe(1);
    await compare.click();
    await expect(page.getByText('The year before', { exact: true })).toBeHidden();
  });

  test('the bank balance of every day is read when it is asked for', async ({ page }) => {
    const operations = await openReport(page);
    const everyDay = page.getByRole('button', { name: 'Every day' });
    expect(sent(operations, 'BalanceReportDailyQuery')).toBe(0);
    await everyDay.click();
    await expect(page).toHaveURL(/balances=daily/);
    await expect(everyDay).toHaveAttribute('aria-pressed', 'true');
    await settle(page);
    // The pointer nearing the button and the click share one request, and the sums stay.
    expect(sent(operations, 'BalanceReportDailyQuery')).toBe(1);
    expect(sent(operations, 'BalanceReportQuery')).toBe(1);

    await page.getByRole('button', { name: 'End of each period' }).click();
    await expect(page).not.toHaveURL(/balances=/);
  });

  test('the page scrolls back to its top after the chart brought a period into view', async ({
    page,
  }) => {
    // The four tiles in one row and the whole chart are in view; the periods are below the fold.
    await page.setViewportSize({ width: 1300, height: 1000 });
    await openReport(page);
    const title = page.getByRole('heading', { name: 'Balance Report' });
    const top = (await title.boundingBox())?.y;

    // The chart takes a click anywhere above a period. The seed has no exchange rates, so its bars
    // have no height to aim at.
    const label = page.getByText(monthLabel, { exact: true }).first();
    await expect(label).toBeInViewport();
    const box = await label.boundingBox();
    await page.mouse.click(box!.x + box!.width / 2, box!.y - 60);
    await expect(page.getByText(TRANSACTIONS_HINT)).toBeInViewport();
    await expect.poll(async () => (await title.boundingBox())?.y).toBeLessThan(0);

    await page.mouse.wheel(0, -10_000);
    await expect.poll(async () => (await title.boundingBox())?.y).toBe(top);
  });

  test.describe('on a touch screen', () => {
    test.use({ hasTouch: true });

    test('a tap on the chart opens the period under it', async ({ page }) => {
      await page.setViewportSize({ width: 1300, height: 1000 });
      await openReport(page);
      const box = await page.getByText(monthLabel, { exact: true }).first().boundingBox();
      await page.touchscreen.tap(box!.x + box!.width / 2, box!.y - 60);
      await expect(page).toHaveURL(new RegExp(`open=${month}`));
    });
  });

  test('the filters read their lists when they open', async ({ page }) => {
    const operations = await openReport(page);
    await page.getByRole('button', { name: 'More filters' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await settle(page);
    expect(sent(operations, 'FilterOptionsQuery')).toBe(1);
    expect(operations.filter(name => URQL_PAGE_OPERATIONS.includes(name))).toEqual([]);
  });

  test('a view is saved, opened from another report, deleted and put back', async ({ page }) => {
    const operations = await openReport(page, '&ownTransfers=show&compare=year-before');
    await settle(page);
    expect(sent(operations, 'SavedViewsQuery')).toBe(0);

    const menu = page.getByRole('button', { name: 'Views', exact: true });
    await menu.click();
    await page.getByRole('button', { name: 'Save this view' }).click();
    await page.getByLabel('Name').fill('With transfers');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('The view "With transfers" was saved')).toBeVisible();

    // From another report: the business and the filters are the view's, the dates stay.
    await page.goto(`/reports/balance?from=${from}&to=${month}-28`);
    await menu.click();
    const view = page.getByRole('button', { name: 'With transfers', exact: true });
    await expect(view).toHaveAttribute('aria-pressed', 'false');
    await view.click();
    await expect(page).toHaveURL(
      new RegExp(
        `business=${ownerId}&from=${from}&to=${month}-28&ownTransfers=show&compare=year-before$`,
      ),
    );

    await menu.click();
    await expect(view).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Delete the view With transfers' }).click();
    await expect(view).toBeHidden();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('The view "With transfers" was saved')).toBeVisible();
    // The menu may still be open with the view about to appear: a click then closes it, so look again
    await expect(async () => {
      if (!(await view.isVisible())) {
        await menu.click();
      }
      await expect(view).toBeVisible({ timeout: 1000 });
    }).toPass();
  });

  test('every filter can be reached on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await openReport(page);
    for (const name of ['More filters', 'Views']) {
      const button = page.getByRole('button', { name, exact: true });
      await button.scrollIntoViewIfNeeded();
      // Not 1: the row scrolls by whole pixels, so a fraction of one can stay outside. That changes
      // every year, because one of the row's buttons is named after last year.
      await expect(button).toBeInViewport({ ratio: 0.95 });
    }
  });

  test('links to the removed chart screens open the report on their dates', async ({ page }) => {
    const filter = encodeURIComponent(
      encodeURIComponent(
        JSON.stringify({ fromDate: '2025-01-01', toDate: '2025-06-30', currency: 'USD' }),
      ),
    );
    await page.goto(`/charts/monthly-income-expense?MonthlyIncomeExpenseChartFilters=${filter}`);
    await expect(page).toHaveURL('/reports/balance?from=2025-01-01&to=2025-06-30');
    await expect(page.getByRole('heading', { name: 'Balance Report' })).toBeVisible();

    await page.goto('/charts');
    await expect(page).toHaveURL('/reports/balance');
    await expect(page.getByRole('heading', { name: 'Balance Report' })).toBeVisible();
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
