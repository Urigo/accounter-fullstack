import { expect, test, type Page } from '@playwright/test';
import { TRIP, WORKER } from './data.js';
import { errorToasts, graphqlOperation, isRelayRequest, recordErrorToasts } from './helpers.js';

/**
 * What an employee paid on a trip abroad, through the screens of the bookkeeper: the types are set
 * up, the expense is entered and approved, and it is measured against the ceilings on the page of
 * its trip and in the traveller's report.
 */

const TRAVELLER = `${WORKER.firstName} ${WORKER.lastName}`;
const main = (page: Page) => page.getByRole('main').last();

test.beforeEach(async ({ page }) => {
  await page.addInitScript(recordErrorToasts);
});

test.afterEach(async ({ page }) => {
  expect(await errorToasts(page)).toEqual([]);
});

/** Opens the list of choices that says `prompt` while nothing is chosen, and takes one. */
async function choose(page: Page, prompt: string, option: string): Promise<void> {
  await page.getByRole('button').filter({ hasText: prompt }).click();
  await page.getByRole('option', { name: option }).click();
}

test('a hotel bill of a trip: entered, approved, and measured against its ceiling', async ({
  page,
}) => {
  const throughUrql: Array<string | undefined> = [];
  page.on('request', request => {
    const operation = graphqlOperation(request);
    if (operation && new URL(page.url()).pathname.startsWith('/expenses')) {
      if (!isRelayRequest(request)) {
        throughUrql.push(operation.operationName);
      }
    }
  });

  await page.goto('/expenses');
  await main(page).getByRole('link', { name: 'Set up employee expenses' }).click();
  await main(page).getByRole('button', { name: 'Set up', exact: true }).click();
  await expect(main(page).getByText('Per diem', { exact: true })).toBeVisible();
  // the workers of the payroll are there without being added
  await expect(main(page).getByText(TRAVELLER, { exact: true })).toBeVisible();

  await page.goto('/expenses');
  await main(page).getByRole('button', { name: 'Add an expense' }).click();
  await choose(page, 'Choose the employee', TRAVELLER);
  await page.getByRole('button', { name: 'Continue' }).click();

  const form = page.getByRole('dialog', { name: 'Add an expense' });
  await form.getByRole('tab', { name: 'Business trip abroad' }).click();
  // the only trip of this traveller is chosen by itself
  await expect(form.getByRole('button', { name: TRIP.name })).toBeVisible();
  await choose(page, 'Choose what this was', 'Hotel');
  await form.getByLabel('Date').fill(TRIP.departure);
  await form.getByLabel('Nights on this bill').fill('4');
  await form.getByRole('textbox', { name: 'Amount paid' }).fill('9000');
  await form.getByLabel('Merchant').fill('Example Hotel');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);

  const row = main(page).getByRole('row').filter({ hasText: 'Example Hotel' });
  await expect(row).toContainText('Waiting for approval');
  await row.getByRole('checkbox').click();
  await main(page).getByRole('button', { name: 'Approve (1)' }).click();
  // what was decided leaves the list of what waits
  await expect(row).toHaveCount(0);
  expect(throughUrql).toEqual([]);

  await page.goto('/business-trips');
  await main(page).getByRole('button', { name: TRIP.name }).click();
  await main(page).getByRole('button', { name: 'Accommodations', exact: true }).click();
  const booked = main(page).getByRole('row').filter({ hasText: '9,000.00' });
  await expect(booked).toContainText(`${TRAVELLER} (4)`);

  // four nights at up to 355 dollars, 25% more in Germany, are 1,775 of the 2,500 dollars paid
  await main(page).getByRole('button', { name: 'Attendees', exact: true }).click();
  await main(page).getByRole('link', { name: 'Report of this traveller' }).click();
  await expect(page).toHaveURL(/\/travellers\//);
  const report = main(page);
  await expect(report.getByText('Yes, 25% higher')).toBeVisible();
  const lodging = report.getByRole('row', { name: /^Hotel 4 nights/ });
  for (const figure of ['2,500.00', '1,775.00', '725.00']) {
    await expect(lodging).toContainText(figure);
  }
});
