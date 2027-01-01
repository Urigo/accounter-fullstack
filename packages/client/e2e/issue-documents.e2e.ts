import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { expect, test, type Locator, type Page, type Request } from '@playwright/test';
import { encryptCredential } from '../../server/src/modules/provider-credentials/helpers/encryption.js';
import { TAGGABLE } from './data.js';
import { CREDENTIALS_ENCRYPTION_KEY, e2eDatabase } from './env.js';
import { GreenInvoice, type GreenInvoiceDocument } from './green-invoice/stand-in.js';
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
 * was billed, and the task in the header. Then issuing, in the ways that could send a client the
 * same document twice. Green Invoice is a stand-in, which says what was really sent.
 */

const run = Date.now().toString(36);
const OPEN = `Open client ${run}`;
const BILLED = `Billed client ${run}`;
const YEARLY = `Yearly client ${run}`;
const BLOCKED = `Blocked client ${run}`;
const DOUBLE_CLICKED = `Double clicked client ${run}`;
const IN_TWO_TABS = `Two tabs client ${run}`;
const RELOADED = `Reloaded client ${run}`;
const UNCONFIRMED = `Unconfirmed client ${run}`;
const BY_HAND = `Billed by hand client ${run}`;
const EMAILED = `Emailed client ${run}`;
const NOT_EMAILED = `Not emailed client ${run}`;
/** The clients that were billed before the tests, here as well as in Green Invoice. */
const ALREADY_BILLED = [BILLED, EMAILED, NOT_EMAILED];
const ALL = [
  OPEN,
  YEARLY,
  BLOCKED,
  DOUBLE_CLICKED,
  IN_TWO_TABS,
  RELOADED,
  UNCONFIRMED,
  BY_HAND,
  ...ALREADY_BILLED,
];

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
/** By the client's name: its id here, and in Green Invoice. */
const clientIds = new Map<string, string>();
const greenInvoiceIds = new Map(ALL.map((name): [string, string] => [name, randomUUID()]));
/** By the client's name, for those that were billed before. */
const chargeIds = new Map<string, string>();

const greenInvoice = new GreenInvoice();
const issuedTo = (name: string) => greenInvoice.issuedTo(greenInvoiceIds.get(name)!);
/** Who a document for the client is emailed to: our own copy, and the address the stand-in has. */
const recipientsOf = (name: string) => [
  'ap@the-guild.dev',
  `${greenInvoiceIds.get(name)}@client.test`,
];

async function withDatabase<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ ...e2eDatabase, ssl: false });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** The last month's bill of a client, as a person makes it on the site of Green Invoice. */
const billByHand = (name: string): GreenInvoiceDocument =>
  greenInvoice.issue({
    client: { id: greenInvoiceIds.get(name)! },
    type: 300,
    date: DATED,
    currency: 'USD',
    description: `GraphQL Hive Pro Plan - ${MONTH_NAME}`,
    income: [{ price: 1000, quantity: 1, description: 'GraphQL Hive Pro Plan' }],
  });

/** A bill that is in Green Invoice and here, on a charge. */
async function addBilled(client: pg.Client, name: string): Promise<void> {
  const { id, number, description } = billByHand(name);
  const { rows: charges } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.charges (owner_id, user_description) VALUES ($1, $2) RETURNING id`,
    [ownerId, `Billing of ${name}`],
  );
  chargeIds.set(name, charges[0].id);
  const { rows: documents } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.documents
       (owner_id, charge_id, type, serial_number, date, total_amount, currency_code, creditor_id,
        debtor_id, description)
     VALUES ($1, $2, 'PROFORMA', $3, $4, 1000, 'USD', $1, $5, $6) RETURNING id`,
    [ownerId, charges[0].id, number, DATED, clientIds.get(name), description],
  );
  await client.query(
    `INSERT INTO accounter_schema.documents_issued (id, owner_id, external_id, status)
     VALUES ($1, $2, $3, 'OPEN')`,
    [documents[0].id, ownerId, id],
  );
}

test.beforeAll(async () => {
  await greenInvoice.start();
  await withDatabase(async client => {
    const { rows } = await client.query<{ id: string }>(
      'SELECT owner_id AS id FROM accounter_schema.charges WHERE user_description = $1 LIMIT 1',
      [TAGGABLE.descriptions[0]],
    );
    ownerId = rows[0].id;
    await client.query(
      `INSERT INTO accounter_schema.provider_credentials (owner_id, provider, payload)
       VALUES ($1, 'green_invoice', $2)
       ON CONFLICT (owner_id, provider) DO UPDATE SET payload = EXCLUDED.payload`,
      [
        ownerId,
        encryptCredential(JSON.stringify({ id: 'e2e', secret: 'e2e' }), CREDENTIALS_ENCRYPTION_KEY),
      ],
    );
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
          JSON.stringify(name === BLOCKED ? {} : { greenInvoiceId: greenInvoiceIds.get(name) }),
        ],
      );
      const yearly = name === YEARLY;
      // One that began earlier, and was not billed then, asks for a second look
      const beganEarlier = name === OPEN || name === BILLED;
      await client.query(
        `INSERT INTO accounter_schema.clients_contracts
           (client_id, owner_id, start_date, end_date, amount, currency, billing_cycle, product,
            plan, is_active, purchase_orders, remarks)
         VALUES ($1, $2, $3, $4, 1000, 'USD', $5, 'hive', 'pro', TRUE, '{}', NULL)`,
        [
          id,
          ownerId,
          yearly ? DATED : beganEarlier ? '2024-01-01' : iso(LAST_MONTH),
          '2099-12-31',
          yearly ? 'annual' : 'monthly',
        ],
      );
    }
    for (const name of ALREADY_BILLED) {
      await addBilled(client, name);
    }
  });
});

test.afterAll(async () => {
  await greenInvoice.stop();
  await withDatabase(async client => {
    const ids = [...clientIds.values()];
    const { rows: documents } = await client.query<{ id: string; charge_id: string }>(
      'SELECT id, charge_id FROM accounter_schema.documents WHERE debtor_id = ANY($1::uuid[])',
      [ids],
    );
    const deletions: [table: string, column: string, values: string[]][] = [
      ['document_issue_attempts', 'owner_id', [ownerId]],
      ['documents_issued', 'id', documents.map(({ id }) => id)],
      ['documents', 'id', documents.map(({ id }) => id)],
      ['charges', 'id', documents.map(({ charge_id }) => charge_id)],
      ['clients_contracts', 'client_id', ids],
      ['clients', 'business_id', ids],
      ['businesses', 'id', ids],
      ['financial_entities', 'id', ids],
      ['provider_credentials', 'owner_id', [ownerId]],
    ];
    for (const [table, column, values] of deletions) {
      await client.query(
        `DELETE FROM accounter_schema.${table} WHERE ${column} = ANY($1::uuid[])`,
        [values],
      );
    }
  });
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(recordErrorToasts);
});
test.afterEach(async ({ page }) => {
  greenInvoice.isDown = false;
  greenInvoice.onIssued = null;
  expect(await errorToasts(page)).toEqual([]);
});

const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const rowOf = (page: Page, where: string, client: string) =>
  section(page, where).locator('[data-billing]', { hasText: client });

/** Chooses the document of this client alone, whatever else there is to issue. */
async function choose(page: Page, client: string): Promise<Locator> {
  const row = rowOf(page, 'To issue', client);
  await expect(row).toBeVisible();
  const all = section(page, 'To issue').getByRole('checkbox', { name: 'Select all', exact: true });
  await all.click();
  if (await all.isChecked()) {
    await all.click();
  }
  await expect(page.getByRole('button', { name: /^Review \d+ document/ })).toHaveCount(0);
  await row.getByRole('checkbox').click();
  return row;
}

const reviewButton = (page: Page) => page.getByRole('button', { name: 'Review 1 document' });
/** The button that sends the document, in the dialog that says what it is and who gets it. */
const sendButton = (page: Page) =>
  page.getByRole('dialog').getByRole('button', { name: 'Issue and email 1 document' });

async function openReview(page: Page, client: string): Promise<Locator> {
  await page.goto('/documents/issue-documents');
  await choose(page, client);
  await reviewButton(page).click();
  return page.getByRole('dialog');
}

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

  await expect(rowOf(page, 'Issued', BILLED)).toContainText(issuedTo(BILLED)[0].number);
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
  await page.goto('/documents/issue-documents');
  await expect(rowOf(page, 'To issue', OPEN)).toBeVisible();

  const task = async (): Promise<number> => {
    await page.locator('[data-slot="next-deadline"]').click();
    const text = await page
      .getByRole('menuitem', { name: /Client documents .* to issue/ })
      .innerText();
    await page.keyboard.press('Escape');
    return Number(/: (\d+) to issue/.exec(text)![1]);
  };
  const before = await task();

  const row = await choose(page, OPEN);
  await row.getByRole('button', { name: 'Edit document' }).click();
  const editor = page.getByRole('dialog');
  await editor.locator('textarea#description').fill('Edited by hand');
  await editor.getByRole('button', { name: 'Accept Changes' }).click();
  await expect(row).toContainText('Edited by hand');
  await expect(row.getByText('Edited', { exact: true })).toBeVisible();

  await reviewButton(page).click();
  const review = page.getByRole('dialog');
  await expect(review).toContainText('Edited by hand');
  await expect(review).toContainText('$1,000');
  await expect(review).toContainText(recipientsOf(OPEN).join(', '));
  await expect(review).toContainText('The contract was not billed for the month before');
  await expect(sendButton(page)).toBeDisabled();
  await review.getByRole('checkbox', { name: 'I looked at the warning' }).click();
  await sendButton(page).click();

  await expect(rowOf(page, 'Issued', OPEN)).toBeVisible();
  await expect(rowOf(page, 'To issue', OPEN)).toHaveCount(0);
  expect(issuedTo(OPEN)).toEqual([
    expect.objectContaining({
      description: 'Edited by hand',
      client: expect.objectContaining({ emails: recipientsOf(OPEN) }),
    }),
  ]);
  await expect.poll(task).toBe(before - 1);
});

test.describe('a client gets one document', () => {
  test('when the buttons are clicked again and again', async ({ page }) => {
    const requests = trackOperationCalls(page, 'UseIssueMonthlyDocumentsMutation');
    await page.goto('/documents/issue-documents');
    await choose(page, DOUBLE_CLICKED);

    // The second click is on whatever of the dialog is then under the pointer
    await reviewButton(page).dblclick();
    await expect(sendButton(page)).toBeEnabled();
    expect(issuedTo(DOUBLE_CLICKED)).toHaveLength(0);
    await sendButton(page).click({ clickCount: 5 });
    await page.keyboard.press('Enter');

    await expect(rowOf(page, 'Issued', DOUBLE_CLICKED)).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(issuedTo(DOUBLE_CLICKED)).toHaveLength(1);
  });

  test('when it is sent from two tabs at the same moment', async ({ page, context }) => {
    const tabs = [page, await context.newPage()];
    for (const tab of tabs) {
      await openReview(tab, IN_TWO_TABS);
      await expect(sendButton(tab)).toBeEnabled();
    }
    await Promise.all(tabs.map(tab => sendButton(tab).click()));

    for (const tab of tabs) {
      // Either way it is over: it was issued, or is said to be in the hands of the other tab
      await expect(sendButton(tab)).toHaveCount(0);
      await tab.reload();
      await expect(rowOf(tab, 'Issued', IN_TWO_TABS)).toBeVisible();
    }
    expect(issuedTo(IN_TWO_TABS)).toHaveLength(1);
  });

  test('when the page is reloaded before the answer comes', async ({ page }) => {
    const { promise: answered, resolve: answer } = Promise.withResolvers<void>();
    greenInvoice.onIssued = () => answered;
    await openReview(page, RELOADED);
    await sendButton(page).click();
    await expect.poll(() => issuedTo(RELOADED)).toHaveLength(1);

    await page.reload();
    const row = rowOf(page, 'To issue', RELOADED);
    await expect(row).toContainText('Sent to Green Invoice, and not confirmed yet');
    await expect(row.getByRole('checkbox')).toBeDisabled();

    answer();
    await expect(async () => {
      await page.reload();
      await expect(rowOf(page, 'Issued', RELOADED)).toBeVisible({ timeout: 2000 });
    }).toPass();
    expect(issuedTo(RELOADED)).toHaveLength(1);
  });

  test('when Green Invoice issued it and the answer was lost', async ({ page }) => {
    greenInvoice.onIssued = () => {
      greenInvoice.isDown = true;
    };
    const review = await openReview(page, UNCONFIRMED);
    await sendButton(page).click();

    // The server looks for it for a few seconds before it gives up
    await expect(review).toContainText("It isn't known yet whether the document was issued", {
      timeout: 20_000,
    });
    await page.keyboard.press('Escape');
    const row = rowOf(page, 'To issue', UNCONFIRMED);
    await expect(row).toContainText('Sent to Green Invoice, and not confirmed yet');
    await expect(row.getByRole('checkbox')).toBeDisabled();

    greenInvoice.isDown = false;
    await page.getByRole('button', { name: 'Look in Green Invoice' }).click();
    await expect(rowOf(page, 'Issued', UNCONFIRMED)).toBeVisible();
    expect(issuedTo(UNCONFIRMED)).toHaveLength(1);
  });

  test('when it was billed on the site of Green Invoice, which has to answer first', async ({
    page,
  }) => {
    const { number } = billByHand(BY_HAND);
    greenInvoice.isDown = true;
    const review = await openReview(page, BY_HAND);
    await expect(review).toContainText("Couldn't check the documents, so they can't be issued");
    await expect(sendButton(page)).toBeDisabled();

    greenInvoice.isDown = false;
    await review.getByRole('button', { name: 'Try again' }).click();
    await expect(review).toContainText(
      `The contract was already billed for this period: ${number}`,
    );
    await expect(review).toContainText(
      'Green Invoice has documents of this client that are not here',
    );
    await expect(sendButton(page)).toHaveCount(0);
    expect(issuedTo(BY_HAND)).toHaveLength(1);
  });
});

for (const [client, isEmailed] of [
  [EMAILED, true],
  [NOT_EMAILED, false],
] as const) {
  test(`a document of a charge is ${isEmailed ? 'emailed when that is ticked' : 'not emailed by itself'}`, async ({
    page,
  }) => {
    await page.goto(`/documents/issue-document?chargeId=${chargeIds.get(client)}`);
    const editor = page.getByRole('dialog', { name: 'Issue New Document' });
    // Made from a bill it is a receipt as well, which would need a payment
    await editor.getByRole('combobox').filter({ hasText: 'Invoice / Receipt' }).click();
    await page.getByRole('option', { name: 'Tax Invoice' }).click();
    await editor.getByRole('button', { name: 'Preview' }).click();
    await editor.getByRole('button', { name: 'Issue Document' }).click();

    const review = page.getByRole('dialog', { name: 'Issue Document', exact: true });
    const send = review.getByRole('button', { name: 'Issue without emailing' });
    await expect(send).toBeEnabled();
    await expect(review).not.toContainText('@client.test');
    if (isEmailed) {
      await review.getByRole('checkbox', { name: 'Email it to the client' }).click();
      await expect(review).toContainText(recipientsOf(client).join(', '));
      await review.getByRole('button', { name: 'Issue and email' }).click();
    } else {
      await send.click();
    }

    await expect(review).toHaveCount(0);
    const [bill, ...issued] = issuedTo(client);
    expect(issued.map(({ client: { emails } }) => emails)).toEqual([
      isEmailed ? recipientsOf(client) : [],
    ]);
    // The bill it is made from is settled by it
    expect(bill.isClosed).toBe(true);
  });
}
