import { expect, test, type Page } from '@playwright/test';
import { MEMBERS, UPLOADABLE } from './data.js';
import { SERVER_URL, SESSION_CLIENT_URL } from './env.js';
import { chargeRow, chargesUrl, groupFilter, onBlocked, signInByEmail } from './helpers.js';

/**
 * An invoice, from the disk of whoever uploads it to the screen of whoever may see it. The file and
 * the picture of it come from another address than the page, and a browser asks for them by itself:
 * with the cookie of the person, or not at all.
 */

// Signed in as people are. Under dev auth each address has a token of its own.
test.use({ baseURL: SESSION_CLIENT_URL });

/** A picture of one pixel. */
const INVOICE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** Waits until the picture is there, and not only its place on the page. */
async function expectPicture(page: Page, name?: string): Promise<void> {
  const picture = name ? page.getByRole('img', { name, exact: true }) : page.locator('img');
  await expect(picture).toHaveJSProperty('naturalWidth', 1);
}

test('an invoice that somebody uploads opens for them, and only once they are signed in', async ({
  page,
  browser,
}) => {
  const blocked: string[] = [];
  onBlocked(page, message => blocked.push(message));
  await page.goto(chargesUrl(groupFilter(UPLOADABLE)));
  await signInByEmail(page, MEMBERS.files);

  const row = chargeRow(page, UPLOADABLE.descriptions[0]!);
  await row.getByRole('button', { name: 'Charge actions' }).click();
  await page.getByRole('menuitem', { name: 'Upload Documents' }).click();
  const upload = page.getByRole('dialog', { name: 'Upload Documents' });
  await upload
    .getByLabel('Files', { exact: true })
    .setInputFiles({ name: 'Invoice 17.png', mimeType: 'image/png', buffer: INVOICE });
  // No model reads files here, so it has to be one that is only stored.
  await upload.getByLabel('Is sensitive').check();
  await upload.getByRole('button', { name: 'Upload' }).click();
  await expect(upload).toHaveCount(0);

  await row.getByRole('button', { name: 'Expand info' }).click();
  const actions = page.getByRole('button', { name: 'Document actions' });
  await actions.click();
  const secondPage = page.waitForResponse(/\/files\/[\da-f-]+\/pages\/2$/);
  await page.getByRole('menuitem', { name: 'View Image' }).click();
  await expectPicture(page, 'Document scan');
  expect((await secondPage).status()).toBe(404);
  await page.keyboard.press('Escape');

  await actions.click();
  const opened = page.waitForEvent('popup');
  await page.getByRole('menuitem', { name: 'Open File' }).click();
  const file = await opened;
  await expectPicture(file);
  const address = file.url();
  expect(address).toMatch(new RegExp(`^${SERVER_URL}/files/[\\da-f-]{36}$`));
  const answer = await page.request.get(address);
  expect(await answer.body()).toEqual(INVOICE);
  expect(answer.headers()['content-disposition']).toContain("filename*=UTF-8''Invoice%2017.png");

  const signedOut = await browser.newContext({ baseURL: SESSION_CLIENT_URL });
  const visitor = await signedOut.newPage();
  await visitor.goto(address);
  await expect(visitor).toHaveURL(/\/login\?/);
  await signInByEmail(visitor, MEMBERS.files);
  await expect(visitor).toHaveURL(address);
  await expectPicture(visitor);
  await signedOut.close();

  expect(blocked).toEqual([]);
});
