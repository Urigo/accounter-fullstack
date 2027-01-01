import pg from 'pg';
import { expect, test, type Page, type Request } from '@playwright/test';
import { TAGGABLE } from './data.js';
import { e2eDatabase } from './env.js';
import {
  errorToasts,
  graphqlOperation,
  recordErrorToasts,
  settle,
  trackChargesList,
  trackOperationCalls,
  trackUrqlOperations,
} from './helpers.js';

/**
 * Issue Monthly Documents, on clients of its own: what is left to bill for the last month, what
 * was billed, and the task in the header. Nothing is ever really issued: the request is answered
 * here, and the documents it would have made are written to the database.
 */

const run = Date.now().toString(36);
const OPEN = `Open client ${run}`;
const BILLED = `Billed client ${run}`;
const YEARLY = `Yearly client ${run}`;
const BLOCKED = `Blocked client ${run}`;
const ALL = [OPEN, BILLED, YEARLY, BLOCKED];

const now = new Date();
const iso = (date: Date) => date.toISOString().slice(0, 10);
/** The day the last month's documents are dated. */
const DATED = iso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1)));
const LAST_MONTH = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1));
const MONTH_NAME = LAST_MONTH.toLocaleDateString('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

let ownerId: string;
const clientIds = new Map<string, string>();

async function withDatabase<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ ...e2eDatabase, ssl: false });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** What issuing leaves behind: a charge with the document, and its Green Invoice side. */
async function addIssued(client: pg.Client, name: string): Promise<void> {
  const { rows: charges } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.charges (owner_id, user_description) VALUES ($1, $2) RETURNING id`,
    [ownerId, `Billing of ${name}`],
  );
  const { rows: documents } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.documents
       (owner_id, charge_id, type, serial_number, date, total_amount, currency_code, creditor_id,
        debtor_id, description)
     VALUES ($1, $2, 'PROFORMA', $3, $4, 1000, 'USD', $1, $5, $6) RETURNING id`,
    [
      ownerId,
      charges[0].id,
      `E2E-${clientIds.get(name)!.slice(0, 8)}`,
      DATED,
      clientIds.get(name),
      `GraphQL Hive Pro Plan - ${MONTH_NAME}`,
    ],
  );
  await client.query(
    `INSERT INTO accounter_schema.documents_issued (id, owner_id, external_id, status)
     VALUES ($1, $2, gen_random_uuid(), 'OPEN')`,
    [documents[0].id, ownerId],
  );
}

test.beforeAll(() =>
  withDatabase(async client => {
    const { rows } = await client.query<{ id: string }>(
      'SELECT owner_id AS id FROM accounter_schema.charges WHERE user_description = $1 LIMIT 1',
      [TAGGABLE.descriptions[0]],
    );
    ownerId = rows[0].id;
    for (const name of ALL) {
      const { rows: entities } = await client.query<{ id: string }>(
        `INSERT INTO accounter_schema.financial_entities (name, type, owner_id)
         VALUES ($1, 'business', $2) RETURNING id`,
        [name, ownerId],
      );
      const { id } = entities[0];
      clientIds.set(name, id);
      await client.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)', [
        id,
        ownerId,
      ]);
      await client.query(
        `INSERT INTO accounter_schema.clients (business_id, owner_id, integrations)
         VALUES ($1, $2, $3)`,
        [
          id,
          ownerId,
          JSON.stringify(
            name === BLOCKED ? {} : { greenInvoiceId: '0f0b1f0e-8d0c-4a58-9d0b-3b1f9a4f2c11' },
          ),
        ],
      );
      const yearly = name === YEARLY;
      await client.query(
        `INSERT INTO accounter_schema.clients_contracts
           (client_id, owner_id, start_date, end_date, amount, currency, billing_cycle, product,
            plan, is_active, purchase_orders, remarks)
         VALUES ($1, $2, $3, $4, 1000, 'USD', $5, 'hive', 'pro', TRUE, '{}', NULL)`,
        [id, ownerId, yearly ? DATED : '2024-01-01', '2099-12-31', yearly ? 'annual' : 'monthly'],
      );
    }
    await addIssued(client, BILLED);
  }),
);

test.afterAll(() =>
  withDatabase(async client => {
    const ids = [[...clientIds.values()]];
    const documents = `SELECT id FROM accounter_schema.documents WHERE debtor_id = ANY($1::uuid[])`;
    await client.query(
      `DELETE FROM accounter_schema.documents_issued WHERE id IN (${documents})`,
      ids,
    );
    await client.query(
      'DELETE FROM accounter_schema.documents WHERE debtor_id = ANY($1::uuid[])',
      ids,
    );
    await client.query('DELETE FROM accounter_schema.charges WHERE user_description = ANY($1)', [
      ALL.map(name => `Billing of ${name}`),
    ]);
    await client.query(
      'DELETE FROM accounter_schema.clients_contracts WHERE client_id = ANY($1::uuid[])',
      ids,
    );
    await client.query(
      'DELETE FROM accounter_schema.clients WHERE business_id = ANY($1::uuid[])',
      ids,
    );
    await client.query('DELETE FROM accounter_schema.businesses WHERE id = ANY($1::uuid[])', ids);
    await client.query(
      'DELETE FROM accounter_schema.financial_entities WHERE id = ANY($1::uuid[])',
      ids,
    );
  }),
);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(recordErrorToasts);
});
test.afterEach(async ({ page }) => {
  expect(await errorToasts(page)).toEqual([]);
});

const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const rowOf = (page: Page, where: string, client: string) =>
  section(page, where).locator('[data-billing]', { hasText: client });

test('says what is left to bill and what was billed, in one request, none through urql', async ({
  page,
}) => {
  // Also starts the request count `settle` waits on.
  trackChargesList(page);
  const sent = trackUrqlOperations(page);
  const reads = trackOperationCalls(page, 'IssueDocumentsQuery');
  await page.goto('/documents/issue-documents');

  await expect(rowOf(page, 'To issue', OPEN).getByRole('checkbox')).toBeChecked();
  await expect(rowOf(page, 'To issue', OPEN)).toContainText(
    `GraphQL Hive Pro Plan - ${MONTH_NAME}`,
  );
  // A yearly bill is for a person to add.
  await expect(rowOf(page, 'To issue', YEARLY)).toContainText('Yearly contract');
  await expect(rowOf(page, 'To issue', YEARLY).getByRole('checkbox')).not.toBeChecked();
  // One that cannot be billed says why, and does not stop the others.
  await expect(rowOf(page, 'To issue', BLOCKED)).toContainText('no Green Invoice id');
  await expect(rowOf(page, 'To issue', BLOCKED).getByRole('checkbox')).toBeDisabled();

  await expect(rowOf(page, 'Issued', BILLED)).toContainText('E2E-');
  await expect(rowOf(page, 'To issue', BILLED)).toHaveCount(0);

  await settle(page);
  expect(reads).toHaveLength(1);
  expect(sent.urql).toEqual([]);
});

test('another month is one click away, and in the address', async ({ page }) => {
  await page.goto('/documents/issue-documents');
  await expect(rowOf(page, 'Issued', BILLED)).toBeVisible();
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(page).toHaveURL(/month=20\d\d-\d\d$/);
  await expect(rowOf(page, 'To issue', BILLED)).toBeVisible();
  await page.reload();
  await expect(rowOf(page, 'To issue', BILLED)).toBeVisible();
});

test('a list that could not be read says so, whatever the header read, and tries again', async ({
  page,
}) => {
  const reads = (request: Request, operationName: string) =>
    graphqlOperation(request)?.operationName === operationName;
  let fail = true;
  await page.route('**/graphql', async (route, request) => {
    if (fail && reads(request, 'IssueDocumentsQuery')) {
      await route.fulfill({ json: { errors: [{ message: 'The list is unavailable' }] } });
      return;
    }
    await route.fallback();
  });
  // The header's task reads the same month's billing, with fewer fields.
  const task = page.waitForResponse(response =>
    reads(response.request(), 'UseClientDocumentsDueQuery'),
  );
  await page.goto('/documents/issue-documents');
  await task;
  await expect(page.locator('[data-slot="next-deadline"]')).toBeVisible();

  const alert = page.getByRole('alert').filter({ hasText: "Couldn't prepare the documents" });
  await expect(alert).toBeVisible();
  // The failure also raises the app's error toast, which this test expects.
  await expect.poll(() => errorToasts(page)).not.toEqual([]);
  await page.evaluate(() => window.__e2eErrorToasts?.splice(0));

  fail = false;
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(rowOf(page, 'Issued', BILLED)).toBeVisible();
});

test('issues what was chosen, as it was edited, and the header’s task counts down', async ({
  page,
}) => {
  let sentDocuments: { description: string; client: { id: string } }[] = [];
  await page.route('**/graphql', async route => {
    const body = route.request().postDataJSON() as {
      operationName?: string;
      variables?: { generateDocumentsInfo?: typeof sentDocuments };
    } | null;
    if (body?.operationName === 'UsePreviewDocumentMutation') {
      // Green Invoice draws it
      await route.fulfill({ json: { data: { previewDocument: 'JVBERi0xLjQK' } } });
      return;
    }
    if (body?.operationName === 'RecentDocsOfSameTypeQuery') {
      // The edit dialog's list reads the originals from Green Invoice
      await route.fulfill({ json: { data: { recentIssuedDocumentsByType: [] } } });
      return;
    }
    if (body?.operationName === 'IssueDocumentClientQuery') {
      // So is the name Green Invoice has for the client
      const response = await route.fetch();
      const { data } = (await response.json()) as { data: unknown };
      await route.fulfill({ response, json: { data } });
      return;
    }
    if (!body?.variables?.generateDocumentsInfo) {
      await route.fallback();
      return;
    }
    sentDocuments = body.variables.generateDocumentsInfo;
    await withDatabase(client => addIssued(client, OPEN));
    await route.fulfill({
      json: {
        data: {
          issueGreenInvoiceDocuments: {
            __typename: 'GenerateDocumentsResult',
            success: true,
            errors: [],
          },
        },
      },
    });
  });

  await page.goto('/documents/issue-documents');
  const open = rowOf(page, 'To issue', OPEN);
  await expect(open).toBeVisible();

  const task = async (): Promise<number> => {
    await page.locator('[data-slot="next-deadline"]').click();
    const text = await page
      .getByRole('menuitem', { name: /Client documents .* to issue/ })
      .innerText();
    await page.keyboard.press('Escape');
    return Number(/: (\d+) to issue/.exec(text)![1]);
  };
  const before = await task();

  // Only this client, whatever else the database holds.
  const all = section(page, 'To issue').getByRole('checkbox', { name: 'Select all' });
  await all.click();
  if (await all.isChecked()) {
    await all.click();
  }
  await expect(page.getByRole('button', { name: /^Issue \d+ document/ })).toHaveCount(0);
  await open.getByRole('checkbox').click();

  await open.getByRole('button', { name: 'Edit document' }).click();
  const dialog = page.getByRole('dialog');
  const description = dialog.locator('textarea#description');
  await description.fill('Edited by hand');
  await dialog.getByRole('button', { name: 'Accept Changes' }).click();
  await expect(open).toContainText('Edited by hand');
  await expect(open.getByText('Edited', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Issue 1 document' }).click();
  await expect(page.getByRole('dialog')).toContainText('$1,000, dated');
  await page.getByRole('dialog').getByRole('button', { name: 'Issue', exact: true }).click();

  await expect(rowOf(page, 'Issued', OPEN)).toBeVisible();
  await expect(rowOf(page, 'To issue', OPEN)).toHaveCount(0);
  expect(sentDocuments).toHaveLength(1);
  expect(sentDocuments[0].description).toBe('Edited by hand');
  expect(sentDocuments[0].client.id).toBe(clientIds.get(OPEN));
  await expect.poll(task).toBe(before - 1);
});
