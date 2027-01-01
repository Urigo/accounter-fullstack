import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { unzip } from '../../server/src/__tests__/helpers/unzip.js';
import { CHARGE_GROUPS, MEMBERS } from './data.js';
import { SESSION_CLIENT_URL } from './env.js';
import { onBlocked, signInByEmail } from './helpers.js';

/**
 * The backup of a business, from the button to the file on the owner's disk. They need it once a
 * quarter, so nobody else would notice for months that it is broken.
 */

// Signed in as people are: the file comes from another address than the page, with their cookie.
test.use({ baseURL: SESSION_CLIENT_URL });

test('an owner downloads the books of the business', async ({ page }) => {
  const blocked: string[] = [];
  onBlocked(page, message => blocked.push(message));
  await page.goto('/backup');
  await signInByEmail(page, MEMBERS.backup);
  await expect(page).toHaveURL('/backup');

  const begun = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  const download = await begun;
  const fileName = download.suggestedFilename();
  expect(fileName).toMatch(/^Accounter backup .+ \d{4}-\d{2}-\d{2}\.zip$/);
  await expect(page.getByText('The backup is complete')).toContainText(fileName);

  const files = unzip(await readFile(await download.path()));
  const charges = files['tables/charges.csv']!.toString();
  for (const { descriptions } of CHARGE_GROUPS) {
    expect(charges).toContain(`"${descriptions.at(-1)}"`);
  }
  expect(Object.keys(files)).toEqual(expect.arrayContaining(['contents.csv', 'README.txt']));
  expect(blocked).toEqual([]);
});
