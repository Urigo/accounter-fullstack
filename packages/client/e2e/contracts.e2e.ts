import pg from 'pg';
import { expect, test, type Page } from '@playwright/test';
import { TAGGABLE } from './data.js';
import { e2eDatabase } from './env.js';
import {
  errorToasts,
  recordErrorToasts,
  settle,
  trackChargesList,
  trackOperationCalls,
  trackUrqlOperations,
} from './helpers.js';

/**
 * The contracts page, on clients of its own: what needs attention, the filters, and that a saved
 * contract shows at once, with no reload. Issuing stops before a document would really be issued.
 */

const run = Date.now().toString(36);
const ENDED = `Ended client ${run}`;
const ENDING = `Ending client ${run}`;
const FRESH = `Fresh client ${run}`;
const FORGOTTEN = `Forgotten client ${run}`;

const dayFromNow = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

async function withDatabase<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ ...e2eDatabase, ssl: false });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

test.beforeAll(() =>
  withDatabase(async client => {
    const { rows } = await client.query<{ id: string }>(
      'SELECT owner_id AS id FROM accounter_schema.charges WHERE user_description = $1 LIMIT 1',
      [TAGGABLE.descriptions[0]],
    );
    const ownerId = rows[0].id;
    const addClient = async (name: string, greenInvoiceId: string | null): Promise<string> => {
      const { rows: entities } = await client.query<{ id: string }>(
        `INSERT INTO accounter_schema.financial_entities (name, type, owner_id)
         VALUES ($1, 'business', $2) RETURNING id`,
        [name, ownerId],
      );
      const { id } = entities[0];
      await client.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)', [
        id,
        ownerId,
      ]);
      await client.query(
        `INSERT INTO accounter_schema.clients (business_id, owner_id, integrations)
         VALUES ($1, $2, $3)`,
        [id, ownerId, JSON.stringify(greenInvoiceId ? { greenInvoiceId } : {})],
      );
      return id;
    };
    const addContract = (clientId: string, from: number, to: number) =>
      client.query(
        `INSERT INTO accounter_schema.clients_contracts
           (client_id, owner_id, start_date, end_date, amount, currency, billing_cycle, product, plan,
            is_active, purchase_orders, remarks)
         VALUES ($1, $2, $3, $4, 1000, 'USD', 'monthly', 'hive', 'pro', TRUE, $5, 'Net 30')`,
        [clientId, ownerId, dayFromNow(from), dayFromNow(to), ['PO-OLD', 'PO-NEW']],
      );
    await addContract(await addClient(ENDED, null), -400, -36);
    await addContract(await addClient(ENDING, '0f0b1f0e-8d0c-4a58-9d0b-3b1f9a4f2c11'), -335, 29);
    await addClient(FRESH, null);
    await addContract(
      await addClient(FORGOTTEN, '5d1c7b62-3a0e-4d0c-9a51-6f5f0c7e2b90'),
      -400,
      -20,
    );
  }),
);

test.afterAll(() =>
  withDatabase(async client => {
    const names = [[ENDED, ENDING, FRESH, FORGOTTEN]];
    const ids = 'SELECT id FROM accounter_schema.financial_entities WHERE name = ANY($1::text[])';
    await client.query(
      `DELETE FROM accounter_schema.clients_contracts WHERE client_id IN (${ids})`,
      names,
    );
    await client.query(`DELETE FROM accounter_schema.clients WHERE business_id IN (${ids})`, names);
    await client.query(`DELETE FROM accounter_schema.businesses WHERE id IN (${ids})`, names);
    await client.query(
      'DELETE FROM accounter_schema.financial_entities WHERE name = ANY($1::text[])',
      names,
    );
  }),
);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(recordErrorToasts);
});
test.afterEach(async ({ page }) => {
  expect(await errorToasts(page)).toEqual([]);
});

const rowOf = (page: Page, client: string) =>
  page.locator('tr[data-contract]', { hasText: client });
const panel = (page: Page) => page.getByRole('dialog');
const act = async (page: Page, client: string, action: string): Promise<void> => {
  await rowOf(page, client)
    .getByRole('button', { name: `Actions for ${client}` })
    .click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
};

test('loads with one contracts request, none through urql, and says what needs attention', async ({
  page,
}) => {
  // Also starts the request count `settle` waits on.
  trackChargesList(page);
  const sent = trackUrqlOperations(page);
  const lists = trackOperationCalls(page, 'ContractsQuery');
  await page.goto('/businesses/contracts');
  await expect(rowOf(page, ENDED).getByText('Past its end')).toBeVisible();
  // The latest purchase order is the one documents print.
  await expect(rowOf(page, ENDED).getByText('PO-NEW')).toBeVisible();
  // It has no Green Invoice id, which would fail the drafts of everything selected with it.
  await expect(rowOf(page, ENDED).getByText("Can't be billed")).toBeVisible();
  await expect(rowOf(page, ENDED).getByRole('checkbox')).toBeDisabled();
  await expect(rowOf(page, ENDING).getByText('Renew soon')).toBeVisible();
  await expect(rowOf(page, ENDING).getByText(/a month, .*\$12,000/)).toBeVisible();
  await settle(page);
  expect(lists).toHaveLength(1);
  expect(sent.urql).toEqual([]);
});

test('the header says which contracts need attention, leads to each, and drops what was handled', async ({
  page,
}) => {
  const button = page.locator('[data-slot="contract-reminders"]');
  const line = page.getByRole('menuitem', { name: FORGOTTEN });
  const count = async () => Number.parseInt((await button.textContent()) ?? '', 10);

  await page.goto('/documents/issue-documents');
  await button.click();
  await expect(line).toContainText('Past its end');
  await expect(line).toContainText(/Ended \d+ days ago/);
  await line.click();
  await expect(page).toHaveURL(/\/businesses\/contracts\?view=attention&q=/);
  await expect(page.locator('tr[data-contract]')).toHaveCount(1);
  await expect(rowOf(page, FORGOTTEN)).toBeVisible();

  const before = await count();
  await act(page, FORGOTTEN, 'Mark as inactive');
  await expect(rowOf(page, FORGOTTEN)).toHaveCount(0);
  // With no reload, and without waiting for the page to be opened again
  await expect.poll(count).toBe(before - 1);
  await button.click();
  await expect(page.getByRole('menuitem', { name: ENDED })).toBeVisible();
  await expect(line).toHaveCount(0);

  await page.getByRole('menuitem', { name: 'Show them in Contracts' }).click();
  await expect(page).toHaveURL(/\/businesses\/contracts\?view=attention$/);
  await expect(rowOf(page, ENDED)).toBeVisible();
});

/**
 * What covers what in the header, or runs out of the screen, and how much shows of the name of the
 * business, which is cut short where there is no room for all of it.
 */
const readHeader = (page: Page) =>
  page.locator('nav:has([data-slot="business-scope"])').evaluate(nav => {
    const items = [...nav.querySelectorAll<HTMLElement>('h1, img, button, [data-slot]')]
      .filter(
        item =>
          item.getClientRects().length > 0 && !item.parentElement!.closest('button, [data-slot]'),
      )
      .map(item => {
        const { left, right } = item.getBoundingClientRect();
        return { name: item.dataset.slot ?? item.tagName, left, right };
      })
      .sort((a, b) => a.left - b.left);
    const scope = nav.querySelector<HTMLElement>('[data-slot="business-scope"]')!;
    const name = scope.querySelector<HTMLElement>('.truncate') ?? scope;
    return {
      covered: items.flatMap((item, index) => {
        const next = items[index + 1] ?? { name: 'the edge of the screen', left: innerWidth };
        return item.right > next.left + 0.5 ? [`${item.name} by ${next.name}`] : [];
      }),
      nameReadable: name.clientWidth >= Math.min(name.scrollWidth, 100),
    };
  });

for (const language of ['en', 'he']) {
  test(`nothing in the header covers anything else on any screen (${language})`, async ({
    page,
  }) => {
    await page.addInitScript(value => localStorage.setItem('accounter-lang', value), language);
    trackChargesList(page);
    await page.goto('/businesses/contracts');
    await expect(page.locator('[data-slot="contract-reminders"]')).toBeVisible();
    await settle(page);
    for (const width of [1024, 1280, 1440, 1536, 1728, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      expect
        .soft(await readHeader(page), `${width} pixels wide`)
        .toEqual({ covered: [], nameReadable: true });
    }
  });
}

test('keeps the filters in the address, and selects only what they show', async ({ page }) => {
  await page.goto('/businesses/contracts');
  await rowOf(page, ENDING).getByRole('checkbox').click();
  await expect(page.getByText('1 selected')).toBeVisible();

  await page.getByRole('searchbox', { name: 'Search contracts' }).fill(ENDED);
  await expect(rowOf(page, ENDED)).toBeVisible();
  await expect(rowOf(page, ENDING)).toHaveCount(0);
  // The hidden row can no longer be billed by mistake.
  await expect(page.getByRole('button', { name: 'Issue Documents' })).toHaveCount(0);

  await page.reload();
  await expect(rowOf(page, ENDED)).toBeVisible();
  await expect(rowOf(page, ENDING)).toHaveCount(0);
  await page.getByRole('button', { name: /^Inactive/ }).click();
  await expect(page.getByText('No contracts match')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/contracts\?view=inactive$/);
});

test('an edit shows at once, sends only what changed, and can empty the remark', async ({
  page,
}) => {
  const updates = trackOperationCalls(page, 'UseUpdateContractMutation');
  const lists = trackOperationCalls(page, 'ContractsQuery');
  await page.goto('/businesses/contracts');
  await act(page, ENDING, 'Edit');
  await panel(page).getByLabel('Payment Amount').fill('1500');
  await panel(page).getByLabel('Default Remark').fill('');
  await panel(page).getByRole('button', { name: 'Save' }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(rowOf(page, ENDING).getByText(/a month, .*\$18,000/)).toBeVisible();
  expect(updates.map(({ variables }) => variables['input'])).toEqual([
    { amount: { raw: 1500, currency: 'USD' }, clearFields: ['REMARKS'] },
  ]);
  expect(lists).toHaveLength(1);

  await page.reload();
  await expect(rowOf(page, ENDING).getByText(/a month, .*\$18,000/)).toBeVisible();
  await rowOf(page, ENDING)
    .getByRole('button', { name: `Details of ${ENDING}` })
    .click();
  await expect(page.getByText('All contracts of this client')).toBeVisible();
  await expect(page.getByText('Net 30')).toHaveCount(0);
});

test('a renewal starts the day after, retires the original and joins the list', async ({
  page,
}) => {
  await page.goto('/businesses/contracts');
  await act(page, ENDED, 'Renew');
  await expect(panel(page).getByLabel('Start Date')).toHaveValue(dayFromNow(-35));
  await panel(page).getByRole('button', { name: 'Create Contract' }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(rowOf(page, ENDED)).toHaveCount(1);
  await expect(rowOf(page, ENDED).getByText('Past its end')).toHaveCount(0);
  await page.getByRole('button', { name: /^Inactive/ }).click();
  await expect(rowOf(page, ENDED)).toHaveCount(1);
});

test('a new contract: refused with its dates reversed, then added and retired', async ({
  page,
}) => {
  await page.goto('/businesses/contracts');
  await page.getByRole('button', { name: 'New Contract' }).click();
  await panel(page).getByRole('button', { name: 'Client' }).click();
  await page.getByPlaceholder('Select client').fill(FRESH);
  await page.getByRole('option', { name: FRESH }).click();
  await panel(page).getByLabel('Start Date').fill(dayFromNow(0));
  await panel(page).getByLabel('End Date').fill(dayFromNow(-1));
  await panel(page).getByLabel('Payment Amount').fill('700');
  await panel(page).getByRole('button', { name: 'Create Contract' }).click();
  await expect(panel(page).getByText('The end date is before the start date')).toBeVisible();
  await panel(page).getByLabel('End Date').fill(dayFromNow(364));
  await panel(page).getByRole('button', { name: 'Create Contract' }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(rowOf(page, FRESH).getByText('$700')).toBeVisible();

  await act(page, FRESH, 'Mark as inactive');
  await expect(rowOf(page, FRESH)).toHaveCount(0);
  await page.getByRole('button', { name: /^Inactive/ }).click();
  await expect(rowOf(page, FRESH)).toHaveCount(1);
});
