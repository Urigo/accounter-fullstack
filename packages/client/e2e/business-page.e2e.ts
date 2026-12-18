import pg from 'pg';
import { expect, test, type Page } from '@playwright/test';
import { GLOBEX } from './data.js';
import { e2eDatabase } from './env.js';
import {
  errorToasts,
  recordErrorToasts,
  settle,
  trackChargesList,
  trackOperations,
} from './helpers.js';

/**
 * The business page (`/businesses/:id`) against the real server and database.
 *
 * Each tab that loads data of its own fetches it before it opens: when the pointer rests on its
 * trigger, or, for the tab named in the URL, alongside the page query. The click that opens it
 * then sends nothing. Lookup lists (the business's years, all businesses, tags) are kept for a few
 * minutes, and a tab opened again shortly after reads what it already has. These tests count the
 * requests that leave the page to keep it that way.
 */

/** The tabs a plain business shows that load data of their own. */
const PREFETCHED_TABS = ['Charges', 'Transactions', 'Documents', 'Ledger', 'Balance'] as const;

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

  for (const label of PREFETCHED_TABS) {
    const trigger = tabTrigger(page, label);

    const beforeHover = operations.length;
    await trigger.hover();
    // The prefetch may load the tab's code before its query, and `settle` sees only GraphQL
    // traffic, so wait for the query itself to leave.
    await expect
      .poll(() => operations.length, {
        message: `resting on ${label} should fetch the tab's data before it opens`,
      })
      .toBeGreaterThan(beforeHover);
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
  expect(count('BusinessYearRange'), "the business's years").toBe(1);
});

test('a tab opened again shortly after sends nothing', async ({ page }) => {
  const operations = await openBusinessPage(page);

  for (const label of ['Ledger', 'Balance', 'Transactions'] as const) {
    await tabTrigger(page, label).click();
    await expect(tabTrigger(page, label)).toHaveAttribute('aria-selected', 'true');
    await settle(page);
  }

  // Back to each tab within the window in which its data counts as fresh: Relay's store holds the
  // tab's query, the lookup cache its lists.
  const before = operations.length;
  for (const label of ['Contact', 'Ledger', 'Balance', 'Transactions'] as const) {
    await tabTrigger(page, label).click();
    await expect(tabTrigger(page, label)).toHaveAttribute('aria-selected', 'true');
  }
  await settle(page);
  expect(operations.slice(before)).toEqual([]);
});
