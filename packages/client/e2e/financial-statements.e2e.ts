import { expect, test, type Page } from '@playwright/test';
import { STATEMENTS } from './data.js';
import { errorToasts, recordErrorToasts, trackUrqlOperations } from './helpers.js';

/**
 * The financial statements of a year, from the database to the page.
 *
 * - The settings, from the annual audit to a saved draft: the year starts from the standard
 *   layout, the rows whose name a template heading carries are linked by the server, and what the
 *   person links and types is still there after a reload.
 * - The document: once a year has settings, its statements are computed from the seeded ledger
 *   and shown as they print, with the prior year beside the current one, and their checks.
 *
 * Each test starts the settings of a year of its own (`STATEMENTS.year`,
 * `STATEMENTS.documentYear`), which can be done once: they are not retried.
 */
test.describe.configure({ retries: 0 });

const { year, documentYear, figures, balanceSheet, profitAndLoss } = STATEMENTS;
const NOTE_TEXT = '{{company}} עוסקת בפיתוח תוכנה מאז 2019.';

/** Runs `save` and waits for the mutation it sends to be answered without an error. */
async function saves(page: Page, mutation: string, save: () => Promise<void>): Promise<void> {
  const answer = page.waitForResponse(
    response => response.request().postDataJSON()?.operationName === mutation,
  );
  await save();
  const { errors } = (await (await answer).json()) as { errors?: unknown };
  expect(errors, mutation).toBeUndefined();
}

test('financial statements settings: started from annual audit step 12, linked, saved and kept', async ({
  page,
}) => {
  await page.addInitScript(recordErrorToasts);

  // Step 12 of the annual audit leads to the year's statements.
  await page.goto(`/workflows/annual-audit/${year}`);
  await page.getByRole('link', { name: 'Generate Reports' }).click();
  await expect(page).toHaveURL(new RegExp(`/reports/financial-statements\\?year=${year}$`));
  // From here on everything is the statements screen's, which reads and saves through Relay.
  const sent = trackUrqlOperations(page);
  await expect(page.getByRole('heading', { name: `Financial statements ${year}` })).toBeVisible();
  const templates = page.getByTestId('statement-templates');
  await expect(templates).toContainText(balanceSheet.name);
  await expect(templates).toContainText(profitAndLoss.name);

  // No year has settings yet, so this one starts from the standard layout.
  await expect(page.getByTestId('no-settings')).toContainText('standard layout');
  await saves(page, 'UseInitializeFinancialStatementsSettingsMutation', () =>
    page.getByTestId('start-settings').click(),
  );
  // A year with settings opens on its document; the editor is a tab away.
  await expect(page.getByTestId('statements-document')).toBeVisible();
  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(page.getByTestId('settings-editor')).toBeVisible();
  await expect(page.getByTestId('all-saved')).toBeVisible();

  // The server linked the rows a template heading is named after, and left the others to us.
  const customers = page.locator('[data-row-key="customers"]');
  await expect(customers.getByTestId('links-customers')).toContainText('נכסים שוטפים > לקוחות');
  await expect(customers.locator('[data-flag]')).toHaveCount(0);
  const cash = page.locator('[data-row-key="cash"]');
  await expect(cash.locator('[data-flag="unlinked"]')).toBeVisible();

  // Link the cash row to the banks heading, found by searching the template.
  await cash.getByRole('button', { name: /^Link template rows to/ }).click();
  await page.getByPlaceholder('Search headings and accounts').fill('בנקים');
  await page.getByRole('option', { name: 'נכסים שוטפים > בנקים', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(cash.getByTestId('links-cash')).toContainText('נכסים שוטפים > בנקים');
  await expect(cash.locator('[data-flag]')).toHaveCount(0);
  await expect(page.getByTestId('unsaved')).toBeVisible();

  // Type the text of the first note.
  await page.getByRole('tab', { name: 'Notes' }).click();
  await page.getByTestId('note-text-general-0').fill(NOTE_TEXT);

  await saves(page, 'UseSaveFinancialStatementsSettingsMutation', () =>
    page.getByTestId('save-settings').click(),
  );
  await expect(page.getByTestId('all-saved')).toBeVisible();

  // Both are read back from the server.
  await page.reload();
  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(page.getByTestId('settings-editor')).toBeVisible();
  await expect(page.getByTestId('links-cash')).toContainText('נכסים שוטפים > בנקים');
  await expect(page.locator('[data-row-key="cash"] [data-flag]')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Notes' }).click();
  await expect(page.getByTestId('note-text-general-0')).toHaveValue(NOTE_TEXT);
  await expect(page.getByTestId('all-saved')).toBeVisible();

  expect(await errorToasts(page)).toEqual([]);
  expect(sent.urql).toEqual([]);
});

test('financial statements document: computed from the ledger, checked, and printed alone', async ({
  page,
}) => {
  await page.addInitScript(recordErrorToasts);
  const sent = trackUrqlOperations(page);

  await page.goto(`/reports/financial-statements?year=${documentYear}`);
  await expect(
    page.getByRole('heading', { name: `Financial statements ${documentYear}` }),
  ).toBeVisible();
  // A year with no settings has no document and no tabs yet.
  await expect(page.getByTestId('no-settings')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await saves(page, 'UseInitializeFinancialStatementsSettingsMutation', () =>
    page.getByTestId('start-settings').click(),
  );

  // The document is the first tab, in Hebrew and right to left, a draft until it is finalized.
  const document = page.getByTestId('statements-document');
  await expect(document).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Document' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const cover = document.getByTestId('section-cover');
  await expect(cover).toHaveAttribute('dir', 'rtl');
  await expect(cover).toContainText('דוחות כספיים');
  await expect(cover.getByTestId('draft-mark')).toHaveText('טיוטה');

  // The customers row was linked to the template heading of its name when the settings started:
  // its figures are the seeded ledger's, the prior year beside the current one.
  const balance = document.getByTestId('balance-sheet');
  await expect(balance.locator('[data-heading="year"]')).toHaveText([
    `31 בדצמבר ${documentYear}`,
    `31 בדצמבר ${year}`,
  ]);
  const customers = balance.locator('[data-line-key="customers"]');
  await expect(customers).toContainText('לקוחות');
  await expect(customers.locator('[data-column="current"]')).toHaveText(figures.customers.current);
  await expect(customers.locator('[data-column="prior"]')).toHaveText(figures.customers.prior);
  const revenues = document.getByTestId('profit-and-loss').locator('[data-line-key="revenues"]');
  await expect(revenues.locator('[data-column="current"]')).toHaveText(figures.revenues.current);
  await expect(revenues.locator('[data-column="prior"]')).toHaveText(figures.revenues.prior);

  // The checks of the same read, in their tab.
  await page.getByRole('tab', { name: /^Checks/ }).click();
  await expect(page.getByTestId('checks-summary')).toBeVisible();
  await expect(page.getByTestId('check-links')).toBeVisible();
  await expect(page.getByTestId('check-balance-sheet-equal')).toBeVisible();
  await expect(document).toHaveCount(0);

  // On paper the document is alone: no header, sidebar, controls or tabs around it.
  await page.getByRole('tab', { name: 'Document' }).click();
  await expect(document).toBeVisible();
  const chrome = [
    page.getByRole('heading', { name: `Financial statements ${documentYear}` }),
    page.getByTestId('report-controls'),
    page.getByRole('tablist'),
    page.getByTestId('print'),
    page.getByRole('navigation').first(),
  ];
  for (const part of chrome) {
    await expect(part).toBeVisible();
  }
  await page.emulateMedia({ media: 'print' });
  await expect(cover).toBeVisible();
  await expect(balance).toBeVisible();
  await expect(customers.locator('[data-column="current"]')).toHaveText(figures.customers.current);
  for (const part of chrome) {
    await expect(part).toBeHidden();
  }
  await page.emulateMedia({ media: 'screen' });

  expect(await errorToasts(page)).toEqual([]);
  expect(sent.urql).toEqual([]);
});
