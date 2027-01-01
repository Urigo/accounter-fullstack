import pg from 'pg';
import { expect, test, type Page } from '@playwright/test';
import { GLOBEX, STATEMENT_ACCOUNTS } from './data.js';
import { e2eDatabase } from './env.js';
import {
  chargeRow,
  chargesUrl,
  errorToasts,
  graphqlOperation,
  groupFilter,
  HEADER_OPERATIONS,
  recordErrorToasts,
  settle,
  trackChargesList,
  trackOperationCalls,
  trackOperations,
} from './helpers.js';

/**
 * The business page (`/businesses/:id`) against the real server and database.
 *
 * Each tab that loads data of its own fetches it before it opens: when the pointer heads for its
 * trigger or rests on it, or, for the tab named in the URL, alongside the page query. The click
 * that opens it then sends nothing. Lookup lists (the business's years, all businesses, tags) are
 * kept for a few minutes, and a tab opened again shortly after reads what it already has. These
 * tests count the requests that leave the page to keep it that way.
 */

/** The tabs a plain business shows that load data of their own, each with the query it reads. */
const PREFETCHED_TABS = [
  { label: 'Charges', query: 'FilteredChargesQuery' },
  { label: 'Transactions', query: 'TransactionsSectionQuery' },
  { label: 'Documents', query: 'RecentBusinessDocsQuery' },
  { label: 'Ledger', query: 'LedgerSectionQuery' },
  { label: 'Balance', query: 'BusinessExtendedInfoQuery' },
  { label: 'Charts', query: 'ChartsSectionLedgerQuery' },
] as const;

let businessId: string;

test.beforeAll(async () => {
  // The seed gives each counterparty a random id; the page is reached by it.
  const client = new pg.Client({ ...e2eDatabase, ssl: false });
  await client.connect();
  try {
    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM accounter_schema.financial_entities WHERE name = $1 AND type = 'business'`,
      [GLOBEX.counterparty],
    );
    expect(rows).toHaveLength(1);
    businessId = rows[0].id;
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

function businessUrl(tab?: string): string {
  return `/businesses/${businessId}${tab ? `?tab=${tab}` : ''}`;
}

function tabTrigger(page: Page, label: string) {
  return page.getByRole('tab', { name: label, exact: true });
}

/** Opens the page on its first tab and waits for every request the load sends. */
async function openBusinessPage(page: Page): Promise<string[]> {
  const operations = trackOperations(page);
  trackChargesList(page);
  await page.goto(businessUrl());
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Contact');
  await settle(page);
  return operations;
}

test('a tab the pointer rested on opens without a request', async ({ page }) => {
  const operations = await openBusinessPage(page);

  for (const { label, query } of PREFETCHED_TABS) {
    const trigger = tabTrigger(page, label);

    await trigger.hover();
    // The prefetch may load the tab's code before its query, and `settle` sees only GraphQL
    // traffic, so wait for the query itself to leave. It may also have left already: on its way to
    // the tab before this one, the pointer can seem to be heading here.
    await expect
      .poll(() => operations, {
        message: `resting on ${label} should fetch the tab's data before it opens`,
      })
      .toContain(query);
    await settle(page);

    const beforeClick = operations.length;
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-selected', 'true');
    await settle(page);
    expect(operations.slice(beforeClick), `opening ${label} after the prefetch`).toEqual([]);
  }
});

test('a quick sweep across the tabs fetches nothing', async ({ page }) => {
  const operations = await openBusinessPage(page);
  const before = operations.length;

  // Moving across the strip without resting on a tab, away from it: no tab is aimed at.
  const strip = page.getByRole('tablist');
  const box = (await strip.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 2, y);
  await page.mouse.move(box.x + box.width - 2, y, { steps: 4 });
  await page.mouse.move(box.x + box.width - 2, box.y + box.height + 300, { steps: 2 });
  await settle(page);

  expect(operations.slice(before)).toEqual([]);
});

test('landing on a tab fetches its data once, with the page', async ({ page }) => {
  const operations = trackOperations(page);
  trackChargesList(page);
  await page.goto(businessUrl('ledger'));
  await expect(tabTrigger(page, 'Ledger')).toHaveAttribute('aria-selected', 'true');
  await settle(page);

  const count = (name: string) => operations.filter(operation => operation === name).length;
  expect(count('BusinessQuery'), 'the page query').toBe(1);
  expect(count('LedgerSectionQuery'), "the tab's own query").toBe(1);
  expect(count('UseBusinessYearRangeQuery'), "the business's years").toBe(1);
});

test('a tab opened again shortly after sends nothing', async ({ page }) => {
  const operations = await openBusinessPage(page);

  for (const label of ['Ledger', 'Balance', 'Transactions'] as const) {
    await tabTrigger(page, label).click();
    await expect(tabTrigger(page, label)).toHaveAttribute('aria-selected', 'true');
    await settle(page);
  }

  // Back to each tab within the window in which its data counts as fresh: Relay's store holds the
  // tab's query and its lists. Never straight to a neighbour: on that short way the pointer can
  // seem to be heading one tab further, and the page would load a tab that was not opened yet.
  const before = operations.length;
  for (const label of ['Ledger', 'Contact', 'Balance', 'Transactions'] as const) {
    await tabTrigger(page, label).click();
    await expect(tabTrigger(page, label)).toHaveAttribute('aria-selected', 'true');
  }
  await settle(page);
  expect(operations.slice(before)).toEqual([]);
});

// ── Loading order ──────────────────────────────────────────────────────────────

/** One GraphQL request the page sent: its operation, and when it left and was answered. */
type TimedRequest = { name: string; sentAt: number; doneAt: number | null };

/** Records every GraphQL request from now on, the header's included, with its timing. */
function trackTimeline(page: Page): TimedRequest[] {
  const timeline: TimedRequest[] = [];
  const open = new Map<unknown, TimedRequest>();
  page.on('request', request => {
    const name = graphqlOperation(request)?.operationName;
    if (name) {
      const entry = { name, sentAt: Date.now(), doneAt: null };
      timeline.push(entry);
      open.set(request, entry);
    }
  });
  const done = (request: unknown) => {
    const entry = open.get(request);
    if (entry) {
      entry.doneAt = Date.now();
    }
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return timeline;
}

/** The JavaScript files the page has loaded from now on. */
function trackScripts(page: Page): string[] {
  const scripts: string[] = [];
  page.on('response', response => {
    if (response.request().resourceType() === 'script') {
      scripts.push(new URL(response.url()).pathname);
    }
  });
  return scripts;
}

test('a cold load sends each of its requests once', async ({ page }) => {
  const operations = await openBusinessPage(page);

  const count = (name: string) => operations.filter(operation => operation === name).length;
  expect(count('BusinessQuery'), 'the page query').toBe(1);
  expect(count('SignedInUserProviderQuery'), 'the user context').toBe(1);
  // The Contact tab reads the page query; its country picker reads the (cached) country list.
  // Anything more is a request the load did not send before.
  expect(operations.toSorted(), 'what a load on the Contact tab sends').toEqual([
    'BusinessQuery',
    'SignedInUserProviderQuery',
    'UseGetCountriesQuery',
  ]);
});

test("the header's reads wait for the page's own", async ({ page }) => {
  // Locally the page's requests are answered before the header's code has even loaded. Holding
  // them back is what shows whether the header waits for them or only happens to come later.
  await page.route('**/graphql**', async route => {
    const name = graphqlOperation(route.request())?.operationName;
    if (name === 'BusinessQuery' || name === 'LedgerSectionQuery') {
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
    await route.continue();
  });
  const timeline = trackTimeline(page);
  trackChargesList(page);
  await page.goto(businessUrl('ledger'));
  await expect(tabTrigger(page, 'Ledger')).toHaveAttribute('aria-selected', 'true');
  await expect
    .poll(() => timeline.some(entry => HEADER_OPERATIONS.has(entry.name)), {
      message: 'the header should read its counts once the page has loaded',
    })
    .toBe(true);
  await settle(page);

  const own = timeline.filter(entry => !HEADER_OPERATIONS.has(entry.name));
  const header = timeline.filter(entry => HEADER_OPERATIONS.has(entry.name));
  const pageDone = Math.max(...own.map(entry => entry.doneAt ?? Infinity));
  const headerFirst = Math.min(...header.map(entry => entry.sentAt));
  expect(
    headerFirst,
    `a header read (${header.map(entry => entry.name).join(', ')}) left before the page's ` +
      `requests (${own.map(entry => entry.name).join(', ')}) were answered`,
  ).toBeGreaterThanOrEqual(pageDone);
  // The header is on every page, so one more read here is one more request on each of them. A new
  // count belongs in a query it already sends.
  expect(header.map(entry => entry.name).toSorted(), 'what the header reads').toEqual([
    'AttentionBadgeQuery',
    'SyncStatusQuery',
    'UseDocumentsToIssueQuery',
    'UseOpenIssuesCountQuery',
  ]);
});

test("the landing tab's data leaves while the page query is still out", async ({ page }) => {
  // Hold the page query back, so a tab that waits for it would visibly leave after it.
  await page.route('**/graphql**', async route => {
    if (graphqlOperation(route.request())?.operationName === 'BusinessQuery') {
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
    await route.continue();
  });
  const timeline = trackTimeline(page);
  trackChargesList(page);
  await page.goto(businessUrl('ledger'));
  await expect(tabTrigger(page, 'Ledger')).toHaveAttribute('aria-selected', 'true');
  await settle(page);

  const pageQuery = timeline.find(entry => entry.name === 'BusinessQuery')!;
  const tabQuery = timeline.find(entry => entry.name === 'LedgerSectionQuery')!;
  expect(pageQuery.doneAt).not.toBeNull();
  expect(tabQuery.sentAt, 'the Ledger query should not wait for the page query').toBeLessThan(
    pageQuery.doneAt!,
  );
});

test('a repeat visit starts the landing tab without waiting for the user context', async ({
  page,
}) => {
  // A first visit leaves the user context in the browser for the next one.
  await openBusinessPage(page);
  // Hold the user context back, so a tab that waits for it would visibly leave after it.
  await page.route('**/graphql**', async route => {
    if (graphqlOperation(route.request())?.operationName === 'SignedInUserProviderQuery') {
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
    await route.continue();
  });
  const timeline = trackTimeline(page);
  trackChargesList(page);
  await page.goto(businessUrl('ledger'));
  await expect(tabTrigger(page, 'Ledger')).toHaveAttribute('aria-selected', 'true');
  await settle(page);

  const userContext = timeline.find(entry => entry.name === 'SignedInUserProviderQuery')!;
  const tabQuery = timeline.find(entry => entry.name === 'LedgerSectionQuery')!;
  expect(userContext.doneAt).not.toBeNull();
  expect(tabQuery.sentAt, 'the Ledger query should not wait for the user context').toBeLessThan(
    userContext.doneAt!,
  );
});

for (const [tab, label, lookups] of [
  ['contact', 'Contact', ['UseGetCountriesQuery']],
  ['config', 'Config', ['UseGetTagsQuery', 'UseGetTaxCategoriesQuery']],
] as const) {
  test(`the ${label} tab's lookup lists leave while the page query is still out`, async ({
    page,
  }) => {
    await page.route('**/graphql**', async route => {
      if (graphqlOperation(route.request())?.operationName === 'BusinessQuery') {
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
      await route.continue();
    });
    const timeline = trackTimeline(page);
    trackChargesList(page);
    await page.goto(businessUrl(tab));
    await expect(tabTrigger(page, label)).toHaveAttribute('aria-selected', 'true');
    await settle(page);

    const pageQuery = timeline.find(entry => entry.name === 'BusinessQuery')!;
    expect(pageQuery.doneAt).not.toBeNull();
    for (const name of lookups) {
      const lookup = timeline.filter(entry => entry.name === name);
      expect(lookup, `${name} should be read once`).toHaveLength(1);
      expect(lookup[0].sentAt, `${name} should not wait for the page to render`).toBeLessThan(
        pageQuery.doneAt!,
      );
    }
  });
}

test('the page code for a tab loads with the tab, not with the page', async ({ page }) => {
  const scripts = trackScripts(page);
  await openBusinessPage(page);
  const chargesCode = () => scripts.filter(path => /\/charges-section-[^/]*\.js$/.test(path));
  expect(chargesCode(), "the Charges tab's code on a load on Contact").toEqual([]);

  await tabTrigger(page, 'Charges').hover();
  await expect
    .poll(chargesCode, { message: "resting on Charges should load the tab's code" })
    .toHaveLength(1);
});

test('the Transactions tab reads its rows once, without the list of all businesses', async ({
  page,
}) => {
  const operations = await openBusinessPage(page);
  const before = operations.length;
  await tabTrigger(page, 'Transactions').click();
  await expect(page.getByRole('tabpanel').locator('table tbody tr').first()).toBeVisible();
  await settle(page);

  // Every seeded transaction has its counterparty, so no row needs the picker's list.
  expect(operations.slice(before)).toEqual(['TransactionsSectionQuery']);
});

test('the Documents tab asks for one page of documents', async ({ page }) => {
  const calls = trackOperationCalls(page, 'RecentBusinessDocs');
  await openBusinessPage(page);
  await tabTrigger(page, 'Documents').click();
  await expect(tabTrigger(page, 'Documents')).toHaveAttribute('aria-selected', 'true');
  await settle(page);

  expect(calls).toHaveLength(1);
  expect(calls[0].variables.limit, 'documents asked for at once').toBe(50);
});

test('lookup lists stay cached across a visit to All Charges', async ({ page }) => {
  const operations = trackOperations(page);
  trackChargesList(page);
  await page.goto(businessUrl('ledger'));
  await expect(tabTrigger(page, 'Ledger')).toHaveAttribute('aria-selected', 'true');
  await settle(page);

  // To All Charges and back, inside the app: the user context and the business's years are
  // lookups, kept for a few minutes, so neither is read again.
  // A history entry the router follows, as a link click would, without reloading the document.
  await page.evaluate(
    path => {
      window.history.pushState(null, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    },
    chargesUrl(groupFilter(GLOBEX)),
  );
  await expect(chargeRow(page, GLOBEX.descriptions[0])).toBeVisible();
  await settle(page);
  await page.goBack();
  await expect(tabTrigger(page, 'Ledger')).toHaveAttribute('aria-selected', 'true');
  await settle(page);

  const count = (name: string) => operations.filter(operation => operation === name).length;
  expect(count('SignedInUserProviderQuery'), 'the user context').toBe(1);
  expect(count('UseBusinessYearRangeQuery'), "the business's years").toBe(1);
});

test('leads from the balance to the full-screen ledger, and back by the name', async ({ page }) => {
  const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });

  await page.goto(businessUrl('balance'));
  await expect(breadcrumb).toHaveText(`Businesses${GLOBEX.counterparty}Balance`);

  const fullScreen = page.getByRole('link', { name: 'Open full-screen ledger' });
  await fullScreen.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Open full-screen ledger');
  await fullScreen.click();

  await expect(page).toHaveURL(new RegExp(`/businesses/${businessId}/ledger`));
  await expect(breadcrumb).toHaveText(`Businesses${GLOBEX.counterparty}Ledger`);

  await breadcrumb.getByRole('link', { name: GLOBEX.counterparty }).click();
  await expect(breadcrumb).toHaveText(`Businesses${GLOBEX.counterparty}Contact`);
});

// A tax category's full-screen ledger is the same table, and the seed has records for one.
test('a full-screen ledger row opens from its first column', async ({ page }) => {
  await page.goto(`/tax-categories/${STATEMENT_ACCOUNTS.bank.id}/ledger`);

  const expand = page.getByRole('button', { name: 'Expand info' });
  await expect(expand).toBeInViewport();
  const details = page.getByRole('columnheader', { name: 'Counter Account' });
  await expand.click();
  await expect(details).toBeAttached();
  await page.getByRole('button', { name: 'Collapse info' }).click();
  await expect(details).toHaveCount(0);

  await page.getByRole('cell', { name: STATEMENT_ACCOUNTS.bank.name }).click();
  await expect(details).toBeAttached();
});
