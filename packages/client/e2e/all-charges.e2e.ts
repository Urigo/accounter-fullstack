import { expect, test, type Page, type Request } from '@playwright/test';
import { ACME, DISCUSSED, EDITABLE, GLOBEX, MERGEABLE, TAGGABLE, WINDOW_SIZE } from './data.js';
import {
  chargeRow,
  chargesCount,
  chargesUrl,
  errorToasts,
  expectCharges,
  firstWindows,
  groupFilter,
  isChargesList,
  isOperation,
  paginationOf,
  recordErrorToasts,
  requestDone,
  scrollToEnd,
  settle,
  shownCharges,
  startHoldingProxy,
  trackChargesList,
  trackOperationCalls,
  trackOperations,
  urlFilter,
} from './helpers.js';

/**
 * The All Charges screen (`/charges`) against the real server and database.
 *
 * The screen reads through Relay: the list is a cursor connection that loads a window at a time as
 * it is scrolled. Each test checks the rows on screen and the requests the page sent for the list:
 * a cold load takes over the route loader's request, a new filter fetches its first window, the
 * end of the list coming into view fetches the next one, and nothing is asked for twice.
 */

const ACME_FILTER = groupFilter(ACME);
const GLOBEX_FILTER = groupFilter(GLOBEX);

// A failed operation surfaces as an error toast, even when the rows under test look right. Every
// error toast shown during the test is recorded, so one that has already closed (the app's close
// after 5 s) still fails it; checking the screen at the end would miss those, and a retrying
// `toHaveCount(0)` would pass by waiting the last one out.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(recordErrorToasts);
});

test.afterEach(async ({ page }) => {
  expect(await errorToasts(page)).toEqual([]);
});

/** Opens the filters dialog; its trigger is labelled "Filters (N active)" for screen readers. */
async function openFilters(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Filters \(\d+ active\)/ }).click();
  await expect(page.getByRole('heading', { name: 'Filter Charges' })).toBeVisible();
}

/** Applies a new free-text search through the filters dialog, keeping the rest of the filter. */
async function searchThroughDialog(page: Page, text: string): Promise<void> {
  await openFilters(page);
  const dialog = page.getByRole('dialog');
  await dialog.locator('#charges-free-text').fill(text);
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
}

/** The dots that pulse in a row while its deferred ledger check has not arrived. */
function pendingChecks(page: Page, description: string) {
  return chargeRow(page, description).locator('.animate-pulse');
}

test('a cold load with a filter in the URL sends one request, the route loader’s', async ({
  page,
}) => {
  const calls = trackChargesList(page);

  await page.goto(chargesUrl(ACME_FILTER));

  await expectCharges(page, firstWindows(ACME, 1));
  await expect(chargesCount(page)).toHaveText(`Showing ${WINDOW_SIZE} of 150 charges`);
  // The list loads on scroll, so there is no pager.
  await expect(paginationOf(page)).toBeHidden();
  await settle(page);
  expect(calls).toEqual([{ after: 0, first: WINDOW_SIZE, filters: ACME_FILTER }]);
});

test('a cold load with no filter sends nothing and asks for one', async ({ page }) => {
  const calls = trackChargesList(page);

  await page.goto(chargesUrl());

  await expect(page.getByText('Please apply filters')).toBeVisible();
  await settle(page);
  expect(calls).toEqual([]);
});

test('scrolling to the end loads the next window, until the list is whole', async ({ page }) => {
  const calls = trackChargesList(page);
  await page.goto(chargesUrl(ACME_FILTER));
  await expectCharges(page, firstWindows(ACME, 1));

  for (let windows = 2; windows <= 5; windows++) {
    await scrollToEnd(page);
    await expectCharges(page, firstWindows(ACME, windows));
  }
  await expect(chargesCount(page)).toHaveText('Showing 150 of 150 charges');
  await expect(page.getByRole('button', { name: 'Load more charges' })).toBeHidden();

  await settle(page);
  // Each window once, each from where the one before it ended.
  expect(calls.map(call => call.after)).toEqual([0, 30, 60, 90, 120]);
  expect(calls.every(call => call.first === WINDOW_SIZE)).toBe(true);
});

test('a list that fits in one window has nothing more to load', async ({ page }) => {
  const calls = trackChargesList(page);
  await page.goto(chargesUrl(GLOBEX_FILTER));

  await expectCharges(page, GLOBEX.descriptions);
  await expect(chargesCount(page)).toHaveText('Showing 30 of 30 charges');
  await scrollToEnd(page);
  await settle(page);
  expect(calls).toHaveLength(1);
});

/**
 * The slow fields of a row (its ledger check, its suggestions) are deferred: the rows show from the
 * response's first part and fill in when the rest arrives. The proxy holds the rest back, which
 * makes the order deterministic.
 */
test('rows show before their deferred fields, which fill in when they arrive', async ({ page }) => {
  const proxy = await startHoldingProxy();
  try {
    let heldRequest: Request | undefined;
    await page.route('**/graphql**', async route => {
      if (!heldRequest && isChargesList(route.request())) {
        heldRequest = route.request();
        const target = new URL(route.request().url());
        await route.continue({ url: `${proxy.url}${target.pathname}${target.search}` });
        return;
      }
      await route.continue();
    });
    const calls = trackChargesList(page);
    const [first] = GLOBEX.descriptions as [string];

    await page.goto(chargesUrl(GLOBEX_FILTER));
    await proxy.firstPartSent;
    await expectCharges(page, GLOBEX.descriptions);
    await expect(pendingChecks(page, first)).not.toHaveCount(0);

    const done = requestDone(page, heldRequest!);
    proxy.release();
    await done;
    await expect(pendingChecks(page, first)).toHaveCount(0);
    await settle(page);
    expect(calls).toHaveLength(1);
  } finally {
    await proxy.close();
  }
});

test('filter A → B → A', async ({ page }) => {
  const calls = trackChargesList(page);
  await page.goto(chargesUrl(ACME_FILTER));
  await expectCharges(page, firstWindows(ACME, 1));
  await scrollToEnd(page);
  await expectCharges(page, firstWindows(ACME, 2));

  await searchThroughDialog(page, GLOBEX.search);
  await expectCharges(page, GLOBEX.descriptions);
  expect(urlFilter(page)).toMatchObject({ freeText: GLOBEX.search });

  // A filter the screen showed a moment ago comes back as it was left, with no request.
  await searchThroughDialog(page, ACME.search);
  await expectCharges(page, firstWindows(ACME, 2));
  expect(urlFilter(page)).toMatchObject({ freeText: ACME.search });

  await settle(page);
  expect(calls.map(call => [call.filters.freeText, call.after])).toEqual([
    [ACME.search, 0],
    [ACME.search, 30],
    [GLOBEX.search, 0],
  ]);
});

test('a filter shown a while ago comes back at once, then loads all its rows again', async ({
  page,
}) => {
  // The screen decides by the clock whether rows it already has are old enough to load again.
  await page.clock.install();
  const calls = trackChargesList(page);
  await page.goto(chargesUrl(ACME_FILTER));
  await expectCharges(page, firstWindows(ACME, 1));
  await scrollToEnd(page);
  await expectCharges(page, firstWindows(ACME, 2));
  await searchThroughDialog(page, GLOBEX.search);
  await expectCharges(page, GLOBEX.descriptions);

  await page.clock.fastForward('01:00');
  await searchThroughDialog(page, ACME.search);
  await expectCharges(page, firstWindows(ACME, 2));

  await settle(page);
  // One request for both windows, not one that would cut the list back to its first.
  expect(calls.map(call => [call.filters.freeText, call.after, call.first])).toEqual([
    [ACME.search, 0, WINDOW_SIZE],
    [ACME.search, 30, WINDOW_SIZE],
    [GLOBEX.search, 0, WINDOW_SIZE],
    [ACME.search, 0, 2 * WINDOW_SIZE],
  ]);
  await expectCharges(page, firstWindows(ACME, 2));
});

test('clearing the filter shows every charge, newest first', async ({ page }) => {
  const calls = trackChargesList(page);
  await page.goto(chargesUrl(GLOBEX_FILTER));
  await expectCharges(page, GLOBEX.descriptions);

  await openFilters(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Clear all', exact: true }).last().click();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();

  // Only the sort order is left, so nothing narrows the list: a full first window, newest first.
  // The mergeable and editable charges are the newest, but their tests may already have changed
  // them, so the assertion is on the other groups.
  // The previous filter's rows stay on screen until the new ones are in, and they too are one
  // full window. The total is what tells the two apart.
  await expect(chargesCount(page)).not.toHaveText('Showing 30 of 30 charges');
  await expect.poll(async () => (await shownCharges(page)).length).toBe(WINDOW_SIZE);
  const shown = await shownCharges(page);
  const globex = shown.filter(name => name.startsWith('Globex'));
  expect(globex.length).toBeGreaterThan(20);
  expect(globex).toEqual([...GLOBEX.descriptions].reverse().slice(0, globex.length));
  expect(urlFilter(page)).toEqual({ sortBy: { asc: false, field: 'DATE' } });

  await settle(page);
  expect(calls).toEqual([
    { after: 0, first: WINDOW_SIZE, filters: GLOBEX_FILTER },
    { after: 0, first: WINDOW_SIZE, filters: { sortBy: { asc: false, field: 'DATE' } } },
  ]);
});

test('browser back and forward', async ({ page }) => {
  const calls = trackChargesList(page);
  await page.goto(chargesUrl(ACME_FILTER));
  await expectCharges(page, firstWindows(ACME, 1));
  await searchThroughDialog(page, GLOBEX.search);
  await expectCharges(page, GLOBEX.descriptions);

  await page.goBack();
  await expectCharges(page, firstWindows(ACME, 1));
  expect(urlFilter(page)).toEqual(ACME_FILTER);

  await page.goForward();
  await expectCharges(page, GLOBEX.descriptions);
  expect(urlFilter(page)).toMatchObject({ freeText: GLOBEX.search });

  await settle(page);
  // Each move shows what the screen fetched a moment ago, with no request.
  expect(calls.map(call => [call.filters.freeText, call.after])).toEqual([
    [ACME.search, 0],
    [GLOBEX.search, 0],
  ]);
});

test('a page number left in an old link is ignored', async ({ page }) => {
  const calls = trackChargesList(page);
  await page.goto(chargesUrl(ACME_FILTER, 7));

  await expectCharges(page, firstWindows(ACME, 1));
  await settle(page);
  expect(calls).toEqual([{ after: 0, first: WINDOW_SIZE, filters: ACME_FILTER }]);
});

test('a list that fails to load says so, and loads on a second try', async ({ page }) => {
  let fail = true;
  await page.route('**/graphql**', async route => {
    if (fail && isChargesList(route.request())) {
      await route.fulfill({ json: { errors: [{ message: 'The list is unavailable' }] } });
      return;
    }
    await route.continue();
  });
  const calls = trackChargesList(page);

  await page.goto(chargesUrl(GLOBEX_FILTER));
  const alert = page.getByRole('alert').filter({ hasText: 'The charges could not be loaded' });
  await expect(alert).toBeVisible();
  // The failure also raises the app's error toast, which this test expects.
  await expect.poll(() => errorToasts(page)).not.toEqual([]);
  await page.evaluate(() => window.__e2eErrorToasts?.splice(0));

  fail = false;
  await alert.getByRole('button', { name: 'Try again' }).click();

  await expectCharges(page, GLOBEX.descriptions);
  await settle(page);
  // The loader's request and the screen's own failed (one request when the screen was in time to
  // join the loader's), then the second try.
  expect(calls.length).toBeGreaterThanOrEqual(2);
  expect(calls.length).toBeLessThanOrEqual(3);
});

/**
 * The details under an expanded row. They are read through Relay too: one request for the charge
 * (`ChargeExpansionQuery`), each section deferred, kept in the store once fetched.
 */
test.describe('expanding a row', () => {
  const [first, second] = GLOBEX.descriptions as [string, string];

  /** The row under a charge's row, which holds its details while it is expanded. */
  function detailsOf(page: Page, description: string) {
    return page
      .locator('table tbody > tr')
      .filter({ hasText: description })
      .locator('xpath=following-sibling::tr[1]');
  }

  /** The row's chevron that opens and closes its details. */
  function expandButton(page: Page, description: string) {
    return chargeRow(page, description)
      .first()
      .getByRole('button', { name: /^(Expand|Collapse) info$/ });
  }

  test('shows the details under the row, with one request', async ({ page }) => {
    trackChargesList(page);
    const calls = trackOperationCalls(page, 'ChargeExpansion');
    await page.goto(chargesUrl(GLOBEX_FILTER));
    await expectCharges(page, GLOBEX.descriptions);

    await expandButton(page, first).click();

    const details = detailsOf(page, first);
    await expect(details.getByRole('button', { name: 'Transactions' })).toBeVisible();
    // The section's own table, which arrives with a deferred part.
    await expect(details.getByText('Reference#')).toBeVisible();
    await expect(details).not.toContainText(second);
    await settle(page);
    expect(calls.map(call => call.name)).toEqual(['ChargeExpansionQuery']);
    await expectCharges(page, GLOBEX.descriptions);
  });

  test('shows them as they were when opened again a moment later, with no request', async ({
    page,
  }) => {
    trackChargesList(page);
    const calls = trackOperationCalls(page, 'ChargeExpansion');
    await page.goto(chargesUrl(GLOBEX_FILTER));
    await expectCharges(page, GLOBEX.descriptions);
    await expandButton(page, first).click();
    await expect(detailsOf(page, first).getByText('Reference#')).toBeVisible();

    await expandButton(page, first).click();
    await expect(page.getByText('Reference#')).toBeHidden();
    await expandButton(page, first).click();
    await expect(detailsOf(page, first).getByText('Reference#')).toBeVisible();

    await settle(page);
    expect(calls.map(call => call.name)).toEqual(['ChargeExpansionQuery']);
  });

  test('shows them at once when opened again later, and brings them up to date', async ({
    page,
  }) => {
    // The row decides by the clock whether the details it already has are old enough to load again.
    await page.clock.install();
    trackChargesList(page);
    const calls = trackOperationCalls(page, 'ChargeExpansion');
    await page.goto(chargesUrl(GLOBEX_FILTER));
    await expectCharges(page, GLOBEX.descriptions);
    await expandButton(page, first).click();
    await expect(detailsOf(page, first).getByText('Reference#')).toBeVisible();
    await settle(page);

    await expandButton(page, first).click();
    await expect(page.getByText('Reference#')).toBeHidden();
    await page.clock.fastForward('01:00');

    // Held back, so that what shows now can only have come from what the page already had.
    let release!: () => void;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    await page.route('**/graphql**', async route => {
      if (isOperation(route.request(), 'ChargeExpansionQuery')) {
        await held;
      }
      await route.continue();
    });
    await expandButton(page, first).click();
    await expect(detailsOf(page, first).getByText('Reference#')).toBeVisible();
    release();

    await settle(page);
    expect(calls.map(call => call.name)).toEqual(['ChargeExpansionQuery', 'ChargeExpansionQuery']);
  });

  test('shows the details before their deferred sections, which fill in as they arrive', async ({
    page,
  }) => {
    const proxy = await startHoldingProxy();
    try {
      await page.route('**/graphql**', async route => {
        if (isOperation(route.request(), 'ChargeExpansionQuery')) {
          const target = new URL(route.request().url());
          await route.continue({ url: `${proxy.url}${target.pathname}${target.search}` });
          return;
        }
        await route.continue();
      });
      trackChargesList(page);
      await page.goto(chargesUrl(GLOBEX_FILTER));
      await expectCharges(page, GLOBEX.descriptions);

      await expandButton(page, first).click();
      await proxy.firstPartSent;

      // The first part says the charge has transactions, so the section is there; its table is
      // one of the deferred parts.
      const details = detailsOf(page, first);
      await expect(details.getByRole('button', { name: 'Transactions' })).toBeVisible();
      await expect(details.getByText('Reference#')).toBeHidden();

      proxy.release();
      await expect(details.getByText('Reference#')).toBeVisible();
    } finally {
      await proxy.close();
    }
  });

  test('with every row expanded, one request brings the details of a whole window', async ({
    page,
  }) => {
    trackChargesList(page);
    const calls = trackOperationCalls(page, 'ChargeExpansion');
    await page.goto(chargesUrl(ACME_FILTER));
    await expectCharges(page, firstWindows(ACME, 1));

    await page.getByRole('button', { name: 'Expand all' }).click();

    await expect(page.getByText('Reference#')).toHaveCount(WINDOW_SIZE);
    await settle(page);
    expect(calls.map(call => call.name)).toEqual(['ChargeExpansionBatchQuery']);
    expect(calls[0]!.variables.ids).toHaveLength(WINDOW_SIZE);

    // The rows of the next window are expanded as they load, with one more request for just them.
    await scrollToEnd(page);
    await expectCharges(page, firstWindows(ACME, 2));
    await expect(page.getByText('Reference#')).toHaveCount(2 * WINDOW_SIZE);
    await settle(page);
    expect(calls.map(call => call.name)).toEqual([
      'ChargeExpansionBatchQuery',
      'ChargeExpansionBatchQuery',
    ]);
    const [firstIds, secondIds] = calls.map(call => call.variables.ids as string[]);
    expect(secondIds).toHaveLength(WINDOW_SIZE);
    expect(secondIds!.filter(id => firstIds!.includes(id))).toEqual([]);
  });
});

/**
 * A charge's details are fetched when the pointer heads for its row, so that they are in the store
 * by the time the row is opened.
 */
test.describe('approaching a row', () => {
  // The first row: with the default viewport, the bar at the bottom of the screen covers the target.
  const target = GLOBEX.descriptions[0]!;

  /** A point in the row of a charge, `fraction` of the way across it. */
  async function pointIn(page: Page, description: string, fraction: number) {
    const box = (await chargeRow(page, description).first().boundingBox())!;
    return { x: box.x + box.width * fraction, y: box.y + box.height / 2 };
  }

  test('fetches its details, and opening it then shows them with no further request', async ({
    page,
  }) => {
    trackChargesList(page);
    const calls = trackOperationCalls(page, 'ChargeExpansion');
    await page.goto(chargesUrl(GLOBEX_FILTER));
    await expectCharges(page, GLOBEX.descriptions);
    await settle(page);

    // Into the row, then along it, at the pace of a hand: about 25 px every 40 ms.
    for (const fraction of [0.5, 0.52, 0.54, 0.56, 0.58, 0.6, 0.62, 0.64]) {
      const point = await pointIn(page, target, fraction);
      await page.mouse.move(point.x, point.y);
      await page.waitForTimeout(40);
    }
    await settle(page);
    expect(calls.map(call => call.name)).toEqual(['ChargeExpansionQuery']);

    await chargeRow(page, target).first().getByRole('button', { name: 'Expand info' }).click();

    await expect(page.getByText('Reference#')).toBeVisible();
    await settle(page);
    expect(calls).toHaveLength(1);
    // The page's own count of how the prefetch is doing agrees.
    const stats = await page.evaluate(() =>
      (window as unknown as { accounterPrefetchStats?: () => unknown }).accounterPrefetchStats?.(),
    );
    expect(stats).toMatchObject({
      prefetched: 1,
      opened: 1,
      openedAfterPrefetch: 1,
      hitRate: 1,
    });
  });

  test('fetches nothing for the rows a fast sweep passes over', async ({ page }) => {
    trackChargesList(page);
    const calls = trackOperationCalls(page, 'ChargeExpansion');
    await page.goto(chargesUrl(GLOBEX_FILTER));
    await expectCharges(page, GLOBEX.descriptions);
    await settle(page);

    // From the heading above the table to the footer below it, across every row in view.
    const heading = (await page.getByRole('heading', { name: 'All Charges' }).boundingBox())!;
    const footer = (await page.locator('footer').boundingBox())!;
    const column = (await pointIn(page, target, 0.5)).x;
    await page.mouse.move(column, heading.y);
    await page.waitForTimeout(300);
    await page.mouse.move(column, footer.y + footer.height / 2, { steps: 8 });

    await settle(page);
    expect(calls).toEqual([]);
  });

  test('fetches the details when the keyboard reaches the row', async ({ page }) => {
    trackChargesList(page);
    const calls = trackOperationCalls(page, 'ChargeExpansion');
    await page.goto(chargesUrl(GLOBEX_FILTER));
    await expectCharges(page, GLOBEX.descriptions);
    await settle(page);

    await chargeRow(page, target).first().getByRole('button', { name: 'Expand info' }).focus();

    await settle(page);
    expect(calls.map(call => call.name)).toEqual(['ChargeExpansionQuery']);
  });
});

test.describe(() => {
  // The merge can't be undone and the database is seeded once per run (a retry gets the same web
  // servers), so a retry would find one charge and fail for that instead of the real reason.
  test.describe.configure({ retries: 0 });

  test('the list refreshes after merging two charges', async ({ page }) => {
    const calls = trackChargesList(page);
    await page.goto(chargesUrl(groupFilter(MERGEABLE)));
    await expectCharges(page, MERGEABLE.descriptions);
    await settle(page);
    const before = calls.length;

    for (const checkbox of await page.getByRole('checkbox', { name: 'Select row' }).all()) {
      await checkbox.check();
    }
    // The merge button is a tooltip trigger inside the dialog trigger; click the outermost.
    await page.locator('[data-slot="dialog-trigger"]:has(svg.lucide-merge)').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Merge Charges' })).toBeVisible();
    // Keep the first charge, and its description.
    await dialog.getByRole('checkbox').first().click();
    await dialog.getByRole('button', { name: 'Accept' }).click();
    await expect(dialog).toBeHidden();

    await expectCharges(page, [MERGEABLE.descriptions[0]!]);
    await expect(chargesCount(page)).toHaveText('Showing 1 of 1 charges');
    await settle(page);
    // One request for the list, however many charges were merged.
    expect(calls.length).toBe(before + 1);
  });
});

/**
 * Edits made in a row. The cells save through the shared mutation hooks. Where the mutation hands
 * back what the row shows (the accountant status, the tags), that goes into the store and the row
 * follows it; after any other edit the row reads its charge again, by id. Each test checks the row
 * and the operations the page sent for the edit: the list itself is never asked for again.
 */
test.describe('edits in a row', () => {
  // These change their charges and the database is seeded once per run, so a retry would start
  // from the changed data.
  test.describe.configure({ retries: 0 });

  // No date range: the empty charge has no transaction, so it has no date for one to match. In
  // date order it comes last.
  const EDITABLE_FILTER = { freeText: EDITABLE.search, sortBy: { asc: true, field: 'DATE' } };
  const [FIRST, SECOND] = EDITABLE.descriptions as [string, string];
  const [EMPTY] = EDITABLE.empty as [string];

  /**
   * The operations an edit itself sent. The pointer rests on the row while it is edited, which
   * fetches the row's details ahead of its being opened (see "approaching a row"); that request is
   * not the edit's.
   */
  const ofTheEdit = (names: string[]): string[] =>
    names.filter(name => name !== 'ChargeExpansionQuery');

  /** The row's status segment for `status`: all three are shown, and one click sets one. */
  const statusSegment = (page: Page, description: string, status: string) =>
    chargeRow(page, description).getByRole('radio', { name: status, exact: true });

  async function setAccountantStatus(page: Page, description: string, status: string) {
    const segment = statusSegment(page, description, status);
    await segment.click();
    await expect(segment).toHaveAttribute('aria-checked', 'true');
  }

  test('setting the accountant status sends the mutation and nothing else', async ({ page }) => {
    const calls = trackChargesList(page);
    const operations = trackOperations(page);
    await page.goto(chargesUrl(EDITABLE_FILTER));
    await expectCharges(page, [FIRST, SECOND, EMPTY]);
    await settle(page);
    const before = operations.length;

    await setAccountantStatus(page, FIRST, 'Approved');

    await settle(page);
    // The new status goes into the store: the row is not read again, nor is the list.
    expect(ofTheEdit(operations.slice(before))).toEqual([
      'UseUpdateChargeAccountantApprovalMutation',
    ]);
    expect(calls).toHaveLength(1);
    await expectCharges(page, [FIRST, SECOND, EMPTY]);
    await expect(statusSegment(page, FIRST, 'Approved')).toHaveAttribute('aria-checked', 'true');
  });

  /**
   * The list's deferred part can take seconds, and it was computed before the edit. A status set
   * while it is still arriving must not go back when the rest lands, and the edit must not make
   * the page ask for the list again. The proxy holds the deferred part back until the edit is
   * done, which makes the order deterministic.
   */
  test('an edit made while the list is still arriving stays when the rest lands', async ({
    page,
  }) => {
    const proxy = await startHoldingProxy();
    try {
      let heldRequest: Request | undefined;
      await page.route('**/graphql**', async route => {
        if (!heldRequest && isChargesList(route.request())) {
          heldRequest = route.request();
          const target = new URL(route.request().url());
          await route.continue({ url: `${proxy.url}${target.pathname}${target.search}` });
          return;
        }
        await route.continue();
      });
      const calls = trackChargesList(page);
      await page.goto(chargesUrl(EDITABLE_FILTER));
      await proxy.firstPartSent;
      await expect(chargeRow(page, SECOND)).toBeVisible();

      await setAccountantStatus(page, SECOND, 'Approved');

      const done = requestDone(page, heldRequest!);
      proxy.release();
      await done;
      await settle(page);
      await expect(statusSegment(page, SECOND, 'Approved')).toHaveAttribute('aria-checked', 'true');
      expect(calls).toHaveLength(1);
    } finally {
      await proxy.close();
    }
  });

  /**
   * Accepting the tags a row suggests saves them, and the saved charge is written into the store.
   * A write that left out what marks the charge as a Charge once made the open details of every
   * charge of its type read as "not a charge", and show an error.
   */
  test('accepting the suggested tags updates the row and keeps its open details', async ({
    page,
  }) => {
    const [TAGGED] = TAGGABLE.descriptions as [string];
    const calls = trackChargesList(page);
    const operations = trackOperations(page);
    await page.goto(
      chargesUrl({ freeText: TAGGABLE.search, sortBy: { asc: true, field: 'DATE' } }),
    );
    await expectCharges(page, [TAGGED]);
    const row = chargeRow(page, TAGGED).first();
    await row.getByRole('button', { name: 'Expand info' }).click();
    await expect(page.getByText('Reference#')).toBeVisible();
    // The suggestion arrives with the row's deferred part.
    // The status segment "Approved" carries a check mark too.
    const accept = row.locator('button:not([role="radio"]):has(svg.lucide-check)');
    await expect(accept).toBeVisible();
    await settle(page);
    const before = operations.length;

    await accept.click();

    // The row shows the tag as its own: nothing is left to accept.
    await expect(accept).toBeHidden();
    await expect(row).toContainText(TAGGABLE.suggestedTag!);
    await settle(page);
    // The save offers to tag similar charges too; that dialog is not what this test is about.
    const dialog = page.getByRole('dialog');
    if (await dialog.isVisible()) {
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }

    await expect(page.getByText('Reference#')).toBeVisible();
    await expect(page.getByText('Error fetching extended information')).toBeHidden();
    // The saved charge goes into the store: neither the row nor the list is read again.
    const sent = ofTheEdit(operations.slice(before)).filter(
      name => name !== 'SimilarChargesFollowUpDialogQuery',
    );
    expect(sent).toEqual(['UseUpdateChargeMutation']);
    expect(calls).toHaveLength(1);
  });

  test('a deleted charge stays out of the list when another row is edited', async ({ page }) => {
    const calls = trackChargesList(page);
    const operations = trackOperations(page);
    await page.goto(chargesUrl(EDITABLE_FILTER));
    await expectCharges(page, [FIRST, SECOND, EMPTY]);
    await settle(page);
    const before = operations.length;

    await chargeRow(page, EMPTY).getByRole('button', { name: 'Charge actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete Charge' }).click();
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expectCharges(page, [FIRST, SECOND]);
    await expect(chargesCount(page)).toHaveText('Showing 2 of 2 charges');

    // An edit to another row changes the store, and the list is read from it again. What it reads
    // must no longer hold the deleted charge.
    await setAccountantStatus(page, SECOND, 'Pending');

    await settle(page);
    await expectCharges(page, [FIRST, SECOND]);
    expect(ofTheEdit(operations.slice(before))).toEqual([
      // The confirmation counts the charge's discussions before it asks.
      'DeleteChargeButtonQuery',
      'UseDeleteChargeMutation',
      'UseUpdateChargeAccountantApprovalMutation',
    ]);
    expect(calls).toHaveLength(1);
  });
});

/**
 * The discussion counter in a row's "more info" cell. Its data is a deferred part of its own, read
 * with the rows; the seed holds one charge with an open issue (on its invoice), one with only a
 * note and a resolved issue, and one with no discussion.
 */
test.describe('discussion counters on the list', () => {
  const [OPEN_ISSUE, QUIET, NONE] = DISCUSSED.descriptions as [string, string, string];
  const DISCUSSED_FILTER = groupFilter(DISCUSSED);

  const counterOf = (page: Page, description: string) =>
    chargeRow(page, description).first().locator('[data-discussion-counter]');

  test('shows how many issues are open, an outlined mark for notes only, and nothing otherwise', async ({
    page,
  }) => {
    trackChargesList(page);
    await page.goto(chargesUrl(DISCUSSED_FILTER));
    await expectCharges(page, DISCUSSED.descriptions);

    // Counted across the charge and its invoice: one open issue, two discussions in all.
    const open = counterOf(page, OPEN_ISSUE);
    await expect(open).toHaveAttribute('data-discussion-counter', 'open');
    await expect(open).toHaveText('1');
    await expect(open).toHaveAccessibleName('Discussions: 1 open issue, 2 discussions in all');

    // A note and a resolved issue: the mark, with no number.
    const quiet = counterOf(page, QUIET);
    await expect(quiet).toHaveAttribute('data-discussion-counter', 'quiet');
    await expect(quiet).toHaveText('');
    await expect(quiet).toHaveAccessibleName('Discussions: 2 discussions, none open');

    await expect(counterOf(page, NONE)).toHaveCount(0);
  });

  test('arrives with its own deferred part, after the rows', async ({ page }) => {
    const proxy = await startHoldingProxy();
    try {
      let heldRequest: Request | undefined;
      await page.route('**/graphql**', async route => {
        if (!heldRequest && isChargesList(route.request())) {
          heldRequest = route.request();
          const target = new URL(route.request().url());
          await route.continue({ url: `${proxy.url}${target.pathname}${target.search}` });
          return;
        }
        await route.continue();
      });
      trackChargesList(page);

      await page.goto(chargesUrl(DISCUSSED_FILTER));
      await proxy.firstPartSent;
      await expectCharges(page, DISCUSSED.descriptions);
      await expect(counterOf(page, OPEN_ISSUE)).toHaveCount(0);

      const done = requestDone(page, heldRequest!);
      proxy.release();
      await done;
      await expect(counterOf(page, OPEN_ISSUE)).toHaveCount(1);
      await expect(counterOf(page, QUIET)).toHaveCount(1);
    } finally {
      await proxy.close();
    }
  });
});

/**
 * The "N open" badge in the header, beside "N to fix", and the page it leads to. The seed holds
 * one open issue (on the invoice of the first discussed charge) and nothing that writes one, so
 * the badge reads 1 wherever the app is opened.
 */
test.describe('open issues in the header', () => {
  const badge = (page: Page) => page.locator('[data-slot="open-issues-badge"]');

  test('counts the open issues, and leads to them on the Discussions page', async ({ page }) => {
    await page.goto(chargesUrl(groupFilter(DISCUSSED)));

    await expect(badge(page)).toHaveAccessibleName('1 open issue');
    await expect(badge(page)).toHaveAttribute('href', '/charges/discussions');

    await badge(page).click();
    await expect(page).toHaveURL(/\/charges\/discussions$/);

    // The page shows the number always, and the discussion behind it, linked to its charge.
    await expect(page.getByRole('tab', { name: 'Open issues (1)' })).toHaveAttribute(
      'data-state',
      'active',
    );
    const results = page.locator('[data-discussion-result]');
    await expect(results).toHaveCount(1);
    await expect(results.first()).toContainText('Is this the invoice for this payment?');
    await expect(results.first().getByRole('link', { name: /^Open charge: / })).toHaveAttribute(
      'href',
      /^\/charges\/[0-9a-f-]{36}$/,
    );
  });

  test('"All" lists every discussion, and the search narrows them to the text', async ({
    page,
  }) => {
    await page.goto('/charges/discussions?tab=all');

    const results = page.locator('[data-discussion-result]');
    await expect(results).toHaveCount(DISCUSSED.discussions!.length);

    await page.getByLabel('Search discussions').fill('supplier by phone');
    await expect(results).toHaveCount(1);
    await expect(results.first()).toContainText('Agreed with the supplier by phone.');
  });
});
