import { expect, test, type Page } from '@playwright/test';
import { errorToasts, recordErrorToasts, trackUrqlOperations } from './helpers.js';

/**
 * Saves made through the app's own forms, on records these tests create: each is shown once it is
 * saved, is still there after a reload, raises no error, and goes out through Relay. Saves on
 * charges are in `all-charges.e2e.ts` and `vat-report.e2e.ts`, payroll's in `payroll.e2e.ts`.
 */

/** Unique, so that a second run against the same database finds its own records. */
const run = Date.now().toString(36);
const main = (page: Page) => page.getByRole('main').last();
const dialog = (page: Page) => page.getByRole('dialog');

/** Runs `save` and waits for the mutation it sends to be answered without an error. */
async function saves(page: Page, mutation: string, save: () => Promise<void>): Promise<void> {
  const answer = page.waitForResponse(
    response => response.request().postDataJSON()?.operationName === mutation,
  );
  await save();
  const { errors } = (await (await answer).json()) as { errors?: unknown };
  expect(errors, mutation).toBeUndefined();
}

let sent: ReturnType<typeof trackUrqlOperations>;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(recordErrorToasts);
  sent = trackUrqlOperations(page);
});

test.afterEach(async ({ page }) => {
  expect(await errorToasts(page)).toEqual([]);
  expect(sent.urql.filter(operation => operation.endsWith('Mutation'))).toEqual([]);
});

test('a tag: added, renamed and deleted', async ({ page }) => {
  const name = `tag ${run}`;
  await page.goto('/tags');
  await main(page).getByRole('button', { name: 'Create Tag' }).click();
  await dialog(page).getByRole('textbox', { name: 'Name' }).fill(name);
  await saves(page, 'UseAddTagMutation', () =>
    dialog(page).getByRole('button', { name: 'Create Tag' }).click(),
  );
  await expect(main(page).getByText(name, { exact: true })).toBeVisible();

  const choose = async (tag: string, action: string): Promise<void> => {
    await main(page)
      .locator('div, tr, li')
      .filter({ hasText: tag, has: page.getByRole('button', { name: 'Actions' }) })
      .last()
      .getByRole('button', { name: 'Actions' })
      .click();
    await page.getByRole('menuitem', { name: action }).click();
  };
  const renamed = `${name} renamed`;
  await choose(name, 'Edit');
  await dialog(page).getByRole('textbox', { name: 'Name' }).fill(renamed);
  await saves(page, 'UseUpdateTagMutation', () =>
    dialog(page)
      .getByRole('button', { name: /Save|Update/ })
      .click(),
  );
  await expect(main(page).getByText(renamed, { exact: true })).toBeVisible();
  await page.reload();
  await expect(main(page).getByText(renamed, { exact: true })).toBeVisible();

  await choose(renamed, 'Delete');
  await saves(page, 'UseDeleteTagMutation', () =>
    page
      .getByRole('alertdialog')
      .or(dialog(page))
      .getByRole('button', { name: /Delete/ })
      .click(),
  );
  await expect(main(page).getByText(renamed)).toHaveCount(0);
  await page.reload();
  await expect(main(page).getByRole('button', { name: 'Create Tag' })).toBeVisible();
  await expect(main(page).getByText(renamed)).toHaveCount(0);
});

test('a sort code: added', async ({ page }) => {
  const name = `sort code ${run}`;
  await page.goto('/sort-codes');
  await main(page).getByRole('button', { name: 'Add Sort Code' }).click();
  await dialog(page)
    .getByRole('textbox', { name: 'Key' })
    .fill(String(Date.now() % 1_000_000));
  await dialog(page).getByRole('textbox', { name: 'Name' }).fill(name);
  await saves(page, 'UseAddSortCodeMutation', () =>
    dialog(page).getByRole('button', { name: 'Add Sort Code' }).click(),
  );
  await expect(main(page).getByText(name)).toBeVisible();
  await page.reload();
  await expect(main(page).getByText(name)).toBeVisible();
});

test('a tax category: added', async ({ page }) => {
  const name = `tax category ${run}`;
  await page.goto('/tax-categories');
  await main(page).getByRole('button', { name: 'Add Tax Category' }).click();
  await dialog(page).getByRole('textbox', { name: 'Name' }).fill(name);
  await saves(page, 'UseInsertTaxCategoryMutation', () =>
    dialog(page).getByRole('button', { name: 'Add Tax Category' }).click(),
  );
  await expect(main(page).getByText(name)).toBeVisible();
  await page.reload();
  await expect(main(page).getByText(name)).toBeVisible();
});

test('a deposit: added, then renamed without losing its dates', async ({ page }) => {
  const name = `deposit ${run}`;
  await page.goto('/bank-deposits');
  await main(page).getByRole('button', { name: 'New Deposit' }).click();
  await dialog(page).getByRole('textbox').first().fill(name);
  await dialog(page).getByRole('combobox').click();
  await page.getByRole('option', { name: 'USD', exact: true }).click();
  await dialog(page).getByRole('textbox').nth(1).fill('2026-03-05');
  await saves(page, 'UseCreateDepositMutation', () =>
    dialog(page).getByRole('button', { name: 'Create Deposit' }).click(),
  );
  await expect(main(page).getByText(name)).toBeVisible();

  const edit = async (): Promise<void> => {
    await main(page).getByRole('button', { name: 'Edit deposit' }).first().click();
  };
  await edit();
  await dialog(page).getByRole('textbox').first().fill(`${name} renamed`);
  await saves(page, 'UseUpdateDepositMutation', () =>
    dialog(page)
      .getByRole('button', { name: /Save|Update/ })
      .click(),
  );
  await page.reload();
  await expect(main(page).getByText(`${name} renamed`)).toBeVisible();
  await edit();
  await expect(dialog(page).getByRole('textbox').nth(1)).toHaveValue('2026-03-05');
});

test('a business: added', async ({ page }) => {
  const name = `business ${run}`;
  await page.goto('/businesses');
  await main(page).getByRole('button', { name: 'New Business' }).click();
  await dialog(page).getByRole('textbox', { name: 'Business Name' }).fill(name);
  // It starts with the company's own country, Israel, where two more fields are required
  await dialog(page).getByRole('textbox', { name: 'Local Name' }).fill(name);
  // The ID number of a person: the server looks only a corporation's number up in a registry
  await dialog(page).getByRole('textbox', { name: 'Government ID' }).fill('000000018');
  await expect(
    dialog(page).getByText('No matching company, partnership or non-profit was found'),
  ).toBeVisible();
  await saves(page, 'UseInsertBusinessMutation', () =>
    dialog(page).getByRole('button', { name: 'Create Business' }).click(),
  );
  await page.goto('/businesses');
  await expect(main(page).getByText(name)).toBeVisible();
});

test('a report template: an unsaved branch outlives a comment, is saved, and the template is deleted', async ({
  page,
}) => {
  const name = `template ${run}`;
  const report = main(page);
  const addBranch = async (branch: string): Promise<void> => {
    await report.getByRole('button', { name: 'Add Branch', exact: true }).last().click();
    await dialog(page).getByRole('textbox').fill(branch);
    await dialog(page).getByRole('button', { name: 'Create' }).click();
    await expect(report.getByText(branch, { exact: true })).toBeVisible();
  };
  const choose = async (template: string, action: string): Promise<void> => {
    await report.getByRole('button', { name: template, exact: true }).click();
    await page.getByRole('menuitem', { name: action }).click();
  };

  await page.goto('/reports/dynamic-report');
  await report.getByRole('switch', { name: 'Edit Mode' }).click();
  await addBranch('First branch');
  await choose('No template', 'Save as a new template');
  await dialog(page).getByRole('textbox').fill(name);
  await saves(page, 'UseInsertDynamicReportTemplateMutation', () =>
    dialog(page).getByRole('button', { name: 'Save', exact: true }).click(),
  );
  await expect(report.getByText('First branch', { exact: true })).toBeVisible();

  // The answer to the comment, and the threads read again after it, must not start the draft over.
  await addBranch('Unsaved branch');
  await report
    .getByRole('button', { name: /^Add a comment on First branch/ })
    .first()
    .click();
  await page.locator('textarea').fill('Why this branch?');
  // Closing the panel keeps what was typed, and the row says that it was not sent
  await page.keyboard.press('Escape');
  await expect(
    report.getByRole('img', { name: 'A comment not sent yet', exact: true }),
  ).toBeVisible();
  await report
    .getByRole('button', { name: /^Add a comment on First branch/ })
    .first()
    .click();
  await expect(page.locator('textarea')).toHaveValue('Why this branch?');
  await saves(page, 'UseAddDynamicReportCommentMutation', () =>
    page.getByRole('button', { name: 'Send', exact: true }).click(),
  );
  await expect(page.getByRole('list', { name: 'Messages' })).toContainText('Why this branch?');
  await page.keyboard.press('Escape');
  await expect(report.getByText('Unsaved branch', { exact: true })).toBeVisible();

  await saves(page, 'UseUpdateDynamicReportTemplateMutation', () =>
    choose(name, 'Update this template'),
  );
  await page.reload();
  await expect(report.getByText('First branch', { exact: true })).toBeVisible();
  await expect(report.getByText('Unsaved branch', { exact: true })).toBeVisible();

  await choose(name, 'Select template');
  await dialog(page)
    .getByRole('row')
    .filter({ hasText: name })
    .locator('button:has(svg.lucide-trash-2)')
    .click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('Its discussion thread will be deleted with it.');
  await saves(page, 'UseDeleteDynamicReportTemplateMutation', () =>
    confirm.getByRole('button', { name: 'Delete' }).click(),
  );
  await expect(dialog(page).getByRole('row').filter({ hasText: name })).toHaveCount(0);
});

test('an annual audit step: its note is the saved one, on the page and after a reload', async ({
  page,
}) => {
  // The second step: the wrapper of its card holds the card, the form and its note
  const step = page
    .getByText('2. Check Pending Ledger Changes', { exact: true })
    .locator('xpath=ancestor::*[@data-slot="card" or contains(@class, "mb-4")][1]');
  const toggle = step.getByRole('button').first();
  const note = step.getByRole('textbox');
  const saveNote = async (text: string): Promise<void> => {
    await note.fill(text);
    await saves(page, 'UseSetAnnualAuditStepStatusMutation', () =>
      step.getByRole('button', { name: 'Save Approval' }).click(),
    );
    await expect(step.getByText(`Notes: ${text}`, { exact: true })).toBeVisible();
  };

  await page.goto('/workflows/annual-audit/2025');
  await toggle.click();
  await saveNote(`first note ${run}`);
  await saveNote(`second note ${run}`);
  await toggle.click();
  await expect(note).toBeHidden();
  await toggle.click();
  await expect(note).toHaveValue(`second note ${run}`);

  // What is typed and not saved outlives closing the step
  await note.fill(`third note ${run}`);
  await toggle.click();
  await toggle.click();
  await expect(note).toHaveValue(`third note ${run}`);
  await saveNote(`third note ${run}`);

  await page.reload();
  await expect(step.getByText(`Notes: third note ${run}`, { exact: true })).toBeVisible();
  await toggle.click();
  await expect(note).toHaveValue(`third note ${run}`);
});
